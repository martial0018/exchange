const { cert, getApps, initializeApp } = require('firebase-admin/app');
const { getMessaging } = require('firebase-admin/messaging');
const { getDb } = require('./db');

const APP_NAME = 'account-activity-push';
const MAX_TOKENS = 500;
const MAX_TITLE_LENGTH = 100;
const MAX_BODY_LENGTH = 500;
let firebaseApp;
let warnedMissingConfiguration = false;

function safeText(value, fallback, maxLength) {
    const text = String(value ?? fallback)
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLength);
    return text || fallback;
}

function buildAccountActivityMessage(tokens, eventId, title, body) {
    return {
        tokens,
        notification: { title, body },
        data: { eventId, title, body },
        android: {
            priority: 'high',
            ttl: 7 * 24 * 60 * 60 * 1000,
            notification: {
                channelId: 'account_activity_v2',
                tag: eventId,
                icon: 'ic_stat_binance',
                color: '#F0B90B',
                priority: 'max'
            }
        }
    };
}

function getFirebaseApp() {
    const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!serviceAccountJson) {
        if (!warnedMissingConfiguration) {
            console.warn('FCM delivery is disabled; configure FIREBASE_SERVICE_ACCOUNT_JSON.');
            warnedMissingConfiguration = true;
        }
        return null;
    }
    if (firebaseApp) return firebaseApp;

    let serviceAccount;
    try {
        serviceAccount = JSON.parse(serviceAccountJson);
    } catch (error) {
        console.error('FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON.');
        return null;
    }
    if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) {
        console.error('FIREBASE_SERVICE_ACCOUNT_JSON is missing required service-account fields.');
        return null;
    }

    firebaseApp = getApps().find((app) => app.name === APP_NAME)
        || initializeApp({
            credential: cert(serviceAccount),
            projectId: serviceAccount.project_id
        }, APP_NAME);
    return firebaseApp;
}

async function sendAccountActivityPushes(userId, activities) {
    const app = getFirebaseApp();
    if (!app) return { accepted: false, reason: 'firebase_configuration_error' };
    const db = getDb();
    await db`
        DELETE FROM account_push_events
        WHERE user_id = ${userId} AND created_at < NOW() - INTERVAL '30 days'
    `;
    const devices = await db`
        SELECT token
        FROM account_push_tokens
        WHERE user_id = ${userId}
        ORDER BY updated_at DESC
        LIMIT ${MAX_TOKENS}
    `;
    if (!devices.length) {
        console.warn('FCM delivery skipped; no registered Android device tokens.');
        return { accepted: false, reason: 'no_registered_device' };
    }

    const tokens = devices.map((device) => device.token);
    const messaging = getMessaging(app);
    let delivered = false;
    let skippedEvents = 0;
    const failureCodes = new Set();
    for (const activity of activities.slice(0, 10)) {
        const title = safeText(activity.title, 'Account activity', MAX_TITLE_LENGTH);
        const body = safeText(activity.body, title, MAX_BODY_LENGTH);
        const eventId = safeText(activity.eventId, 'account-activity', 128);
        const eventResult = await db.begin(async (sql) => {
            const [claimedEvent] = await sql`
                INSERT INTO account_push_events (user_id, event_id)
                VALUES (${userId}, ${eventId})
                ON CONFLICT (user_id, event_id) DO NOTHING
                RETURNING event_id
            `;
            if (!claimedEvent) return { alreadyAccepted: true, successCount: 0, failureCodes: [] };

            const response = await messaging.sendEachForMulticast(
                buildAccountActivityMessage(tokens, eventId, title, body)
            );

            const invalidTokens = [];
            const eventFailureCodes = new Set();
            response.responses.forEach((result, index) => {
                if (result.success) return;
                const code = result.error && result.error.code || 'unknown-error';
                eventFailureCodes.add(code);
                if (code === 'messaging/registration-token-not-registered'
                    || code === 'messaging/invalid-registration-token') {
                    invalidTokens.push(tokens[index]);
                }
            });
            for (const token of invalidTokens) {
                await sql`
                    DELETE FROM account_push_tokens
                    WHERE token = ${token} AND user_id = ${userId}
                `;
            }
            if (response.successCount === 0) {
                await sql`
                    DELETE FROM account_push_events
                    WHERE user_id = ${userId} AND event_id = ${eventId}
                `;
            }
            return {
                alreadyAccepted: false,
                successCount: response.successCount,
                failureCodes: [...eventFailureCodes]
            };
        });
        if (eventResult.alreadyAccepted) {
            skippedEvents += 1;
            continue;
        }
        if (eventResult.successCount > 0) {
            delivered = true;
            console.info(`FCM delivery accepted by Firebase for "${title}" on ${eventResult.successCount} device(s).`);
        }
        for (const code of eventResult.failureCodes) {
            failureCodes.add(code);
        }
        if (failureCodes.size) {
            console.error(`FCM delivery failed for ${failureCodes.size} error type(s): ${[...failureCodes].join(', ')}.`);
        }
    }
    if (activities.length > 10) {
        console.warn(`FCM push batch for user ${userId} was capped at 10 activities.`);
    }
    if (delivered) return { accepted: true, reason: 'accepted' };
    if (failureCodes.size) {
        return { accepted: false, reason: 'rejected', errorCodes: [...failureCodes] };
    }
    if (skippedEvents) return { accepted: true, reason: 'previously_accepted' };
    return {
        accepted: false,
        reason: 'no_activity'
    };
}

async function sendAccountActivityPushWithResult(userId, activity) {
    try {
        return await sendAccountActivityPushes(userId, [activity]);
    } catch (error) {
        console.error('Could not send account activity push notification.', error);
        const errorCode = typeof error.code === 'string'
            && /^[a-zA-Z0-9/_-]{1,100}$/.test(error.code)
            ? error.code
            : null;
        return { accepted: false, reason: 'send_error', errorCode };
    }
}

async function sendAccountActivityPush(userId, activity) {
    const result = await sendAccountActivityPushWithResult(userId, activity);
    return result.accepted;
}

async function sendAccountActivityPushBatch(userId, activities) {
    if (!Array.isArray(activities) || activities.length === 0) return false;
    try {
        const result = await sendAccountActivityPushes(userId, activities);
        return result.accepted;
    } catch (error) {
        console.error('Could not send account activity push notifications.', error);
        return false;
    }
}

module.exports = {
    buildAccountActivityMessage,
    sendAccountActivityPush,
    sendAccountActivityPushBatch,
    sendAccountActivityPushWithResult
};

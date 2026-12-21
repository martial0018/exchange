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
    if (!app) return false;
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
        return false;
    }

    const tokens = devices.map((device) => device.token);
    const messaging = getMessaging(app);
    let delivered = false;
    for (const activity of activities.slice(0, 10)) {
        const title = safeText(activity.title, 'Account activity', MAX_TITLE_LENGTH);
        const body = safeText(activity.body, title, MAX_BODY_LENGTH);
        const eventId = safeText(activity.eventId, 'account-activity', 128);
        const [claimedEvent] = await db`
            INSERT INTO account_push_events (user_id, event_id)
            VALUES (${userId}, ${eventId})
            ON CONFLICT (user_id, event_id) DO NOTHING
            RETURNING event_id
        `;
        if (!claimedEvent) continue;

        let response;
        try {
            response = await messaging.sendEachForMulticast({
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
            });
        } catch (error) {
            await db`
                DELETE FROM account_push_events
                WHERE user_id = ${userId} AND event_id = ${eventId}
            `;
            throw error;
        }
        if (response.successCount > 0) {
            delivered = true;
            console.info(`FCM delivery accepted by Firebase for "${title}" on ${response.successCount} device(s).`);
        } else {
            await db`
                DELETE FROM account_push_events
                WHERE user_id = ${userId} AND event_id = ${eventId}
            `;
        }

        const invalidTokens = [];
        const failureCodes = new Set();
        response.responses.forEach((result, index) => {
            if (result.success) return;
            const code = result.error && result.error.code || 'unknown-error';
            if (code === 'messaging/registration-token-not-registered'
                || code === 'messaging/invalid-registration-token') {
                invalidTokens.push(tokens[index]);
            } else {
                failureCodes.add(code);
            }
        });
        for (const token of invalidTokens) {
            await db`
                DELETE FROM account_push_tokens
                WHERE token = ${token} AND user_id = ${userId}
            `;
        }
        if (failureCodes.size) {
            console.error(`FCM delivery failed for ${failureCodes.size} error type(s): ${[...failureCodes].join(', ')}.`);
        }
    }
    if (activities.length > 10) {
        console.warn(`FCM push batch for user ${userId} was capped at 10 activities.`);
    }
    return delivered;
}

async function sendAccountActivityPush(userId, activity) {
    try {
        return await sendAccountActivityPushes(userId, [activity]);
    } catch (error) {
        console.error('Could not send account activity push notification.', error);
        return false;
    }
}

async function sendAccountActivityPushBatch(userId, activities) {
    if (!Array.isArray(activities) || activities.length === 0) return false;
    try {
        return await sendAccountActivityPushes(userId, activities);
    } catch (error) {
        console.error('Could not send account activity push notifications.', error);
        return false;
    }
}

module.exports = {
    sendAccountActivityPush,
    sendAccountActivityPushBatch
};

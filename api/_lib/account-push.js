const {
    getDb,
    handleError,
    methodNotAllowed,
    parseBody,
    requireSameOrigin,
    requireUser,
    sendJson
} = require('./http');
const { parseJsonArray } = require('./account-json');
const { sendAccountActivityPush, sendAccountActivityPushBatch } = require('./firebase-messaging');

const PROCESSING_PUSH_RECOVERY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_RECENT_USDT_CREDITS_TO_RECOVER = 5;

function validPushToken(token) {
    return typeof token === 'string'
        && token.length >= 50
        && token.length <= 4096
        && token.trim() === token
        && !/[\u0000-\u0020\u007f]/.test(token);
}

function buildRecentUsdtDepositActivities(balanceJobs, now = Date.now()) {
    const recentJobs = balanceJobs
        .filter((job) => job
            && job.operation === 'credit'
            && job.asset === 'USDT'
            && ['Processing', 'Completed'].includes(job.status)
            && Number.isFinite(job.amount)
            && job.amount > 0
            && Number.isFinite(job.createdAt)
            && job.createdAt <= now
            && job.createdAt > now - PROCESSING_PUSH_RECOVERY_WINDOW_MS
            && typeof job.id === 'string')
        .sort((left, right) => left.createdAt - right.createdAt)
        .slice(-MAX_RECENT_USDT_CREDITS_TO_RECOVER);

    return recentJobs.flatMap((job) => {
        const amount = job.amount.toLocaleString('en-US', {
            useGrouping: false,
            maximumFractionDigits: 8
        });
        const processingNotificationId = job.processingNotificationId || `${job.id}-processing`;
        const activities = [{
            eventId: `notification:${processingNotificationId}`,
            title: 'USDT Deposit Processing',
            body: `Your deposit of ${amount} USDT is currently processing. If you do not recognize this activity, please contact us immediately.`
        }];
        if (job.status === 'Completed' && Number.isFinite(job.completedAt)) {
            const timestamp = new Date(job.completedAt).toISOString().slice(0, 19).replace('T', ' ');
            const completionNotificationId = job.completionNotificationId || `${job.id}-completed`;
            activities.push({
                eventId: `notification:${completionNotificationId}`,
                title: 'USDT Deposit Successful',
                body: `You have successfully deposited ${amount} USDT at ${timestamp} (UTC). If you do not recognize this activity, please contact us immediately.`
            });
        }
        return activities;
    });
}

async function replayRecentUsdtDepositPushes(userId) {
    try {
        const [user] = await getDb()`
            SELECT balance_jobs FROM users WHERE id = ${userId}
        `;
        if (!user) {
            console.warn('Recent USDT deposit push recovery skipped; account was not found.');
            return;
        }
        const balanceJobs = parseJsonArray(user.balance_jobs, 'balance jobs', true);
        const activities = buildRecentUsdtDepositActivities(balanceJobs);
        await sendAccountActivityPushBatch(userId, activities);
    } catch (error) {
        console.error('Could not recover recent USDT deposit pushes after device registration.', error);
    }
}

async function saveAccountPushToken(userId, token) {
    await getDb()`
        INSERT INTO account_push_tokens (token, user_id, platform)
        VALUES (${token}, ${userId}, 'android')
        ON CONFLICT (token) DO UPDATE
        SET user_id = EXCLUDED.user_id,
            platform = EXCLUDED.platform,
            updated_at = NOW()
    `;
    console.info('Android push token registered.');
    await replayRecentUsdtDepositPushes(userId);
}

function validActivity(body) {
    return body
        && typeof body === 'object'
        && !Array.isArray(body)
        && Object.keys(body).every((key) => ['eventId', 'category', 'title', 'body'].includes(key))
        && typeof body.eventId === 'string'
        && body.eventId.length >= 1
        && body.eventId.length <= 128
        && body.category === 'p2p'
        && typeof body.title === 'string'
        && body.title.trim().length >= 1
        && body.title.length <= 100
        && typeof body.body === 'string'
        && body.body.trim().length >= 1
        && body.body.length <= 500;
}

async function handleToken(req, res) {
    if (req.method !== 'PUT' && req.method !== 'DELETE') return methodNotAllowed(res, ['PUT', 'DELETE']);
    if (!requireSameOrigin(req, res)) return;
    try {
        const user = await requireUser(req, res, 'user');
        if (!user) return;
        const body = parseBody(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)
            || Object.keys(body).some((key) => key !== 'token')
            || !validPushToken(body.token)) {
            return sendJson(res, 400, { error: 'Invalid push notification token' });
        }

        if (req.method === 'PUT') {
            await saveAccountPushToken(user.id, body.token);
        } else {
            await getDb()`
                DELETE FROM account_push_tokens
                WHERE token = ${body.token} AND user_id = ${user.id}
            `;
        }
        return sendJson(res, 200, { ok: true });
    } catch (error) {
        handleError(res, error, 'Unable to update push notification registration');
    }
}

async function handleEvent(req, res) {
    if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
    if (!requireSameOrigin(req, res)) return;
    try {
        const user = await requireUser(req, res, 'user');
        if (!user) return;
        const body = parseBody(req);
        if (Buffer.byteLength(JSON.stringify(body), 'utf8') > 2000 || !validActivity(body)) {
            return sendJson(res, 400, { error: 'Invalid account activity event' });
        }
        const [recentEvents] = await getDb()`
            SELECT COUNT(*)::int AS count
            FROM account_push_events
            WHERE user_id = ${user.id}
              AND created_at > NOW() - INTERVAL '10 minutes'
        `;
        if (recentEvents.count >= 30) {
            return sendJson(res, 429, { error: 'Too many account activity notifications. Try again shortly.' });
        }
        await sendAccountActivityPush(user.id, {
            eventId: body.eventId,
            title: body.title,
            body: body.body
        });
        return sendJson(res, 200, { ok: true });
    } catch (error) {
        handleError(res, error, 'Unable to send account activity notification');
    }
}

module.exports = {
    buildRecentUsdtDepositActivities,
    handleEvent,
    handleToken,
    saveAccountPushToken,
    validPushToken
};

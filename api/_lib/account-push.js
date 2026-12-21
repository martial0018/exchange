const {
    getDb,
    handleError,
    methodNotAllowed,
    parseBody,
    requireSameOrigin,
    requireUser,
    sendJson
} = require('./http');
const { sendAccountActivityPush } = require('./firebase-messaging');

function validPushToken(token) {
    return typeof token === 'string'
        && token.length >= 50
        && token.length <= 4096
        && token.trim() === token
        && !/[\u0000-\u0020\u007f]/.test(token);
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

module.exports = { handleEvent, handleToken, saveAccountPushToken, validPushToken };

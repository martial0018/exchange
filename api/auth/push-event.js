const {
    getDb,
    handleError,
    methodNotAllowed,
    parseBody,
    requireSameOrigin,
    requireUser,
    sendJson
} = require('../_lib/http');
const { sendAccountActivityPush } = require('../_lib/firebase-messaging');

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

module.exports = async function handler(req, res) {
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
};

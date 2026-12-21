const {
    getDb,
    handleError,
    methodNotAllowed,
    parseBody,
    requireSameOrigin,
    requireUser,
    sendJson
} = require('../_lib/http');

function validPushToken(token) {
    return typeof token === 'string'
        && token.length >= 50
        && token.length <= 4096
        && token.trim() === token
        && !/[\u0000-\u0020\u007f]/.test(token);
}

module.exports = async function handler(req, res) {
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

        const db = getDb();
        if (req.method === 'PUT') {
            await db`
                INSERT INTO account_push_tokens (token, user_id, platform)
                VALUES (${body.token}, ${user.id}, 'android')
                ON CONFLICT (token) DO UPDATE
                SET user_id = EXCLUDED.user_id,
                    platform = EXCLUDED.platform,
                    updated_at = NOW()
            `;
        } else {
            await db`
                DELETE FROM account_push_tokens
                WHERE token = ${body.token} AND user_id = ${user.id}
            `;
        }
        return sendJson(res, 200, { ok: true });
    } catch (error) {
        handleError(res, error, 'Unable to update push notification registration');
    }
};

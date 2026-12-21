const crypto = require('node:crypto');
const {
    createSession,
    getDb,
    handleError,
    methodNotAllowed,
    parseBody,
    publicUser,
    requireSameOrigin,
    sendJson,
    verifyPassword
} = require('../_lib/http');
const { sendTelegramActivity } = require('../_lib/telegram-alerts');
const { sendAccountActivityPush } = require('../_lib/firebase-messaging');
const { saveAccountPushToken, validPushToken } = require('../_lib/account-push');

module.exports = async function handler(req, res) {
    if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
    if (!requireSameOrigin(req, res)) return;
    try {
        const { identifier, password, pushToken } = parseBody(req);
        if (typeof identifier !== 'string' || !identifier.trim() || typeof password !== 'string' || !password) {
            return sendJson(res, 400, { error: 'Enter your username or email and password' });
        }
        const db = getDb();
        const normalized = identifier.trim().toLowerCase();
        const [attempt] = await db`
            SELECT attempts, locked_until FROM login_attempts WHERE identifier = ${normalized}
        `;
        if (attempt?.locked_until && new Date(attempt.locked_until).getTime() > Date.now()) {
            return sendJson(res, 429, { error: 'Too many sign-in attempts. Try again later.' });
        }
        const [user] = await db`
            SELECT id, username, email, full_name, role, password_hash, wallet, funding_wallet, futures_wallet,
                   transactions, notifications, balance_jobs, open_orders, order_history,
                   futures_positions, created_at, updated_at, xmin::text AS version
            FROM users
            WHERE LOWER(username) = ${normalized} OR LOWER(email) = ${normalized}
            LIMIT 1
        `;
        const valid = user ? await verifyPassword(password, user.password_hash) : false;
        if (!valid) {
            const attempts = attempt?.attempts || 0;
            const lockedUntil = attempts >= 9 ? new Date(Date.now() + 15 * 60_000) : null;
            await db`
                INSERT INTO login_attempts (identifier, attempts, locked_until, updated_at)
                VALUES (${normalized}, ${attempts + 1}, ${lockedUntil}, NOW())
                ON CONFLICT (identifier) DO UPDATE
                SET attempts = EXCLUDED.attempts,
                    locked_until = EXCLUDED.locked_until,
                    updated_at = NOW()
            `;
            return sendJson(res, 401, { error: 'Invalid username/email or password' });
        }
        await db`DELETE FROM login_attempts WHERE identifier = ${normalized}`;
        await createSession(user.id, res);
        if (user.role === 'user' && validPushToken(pushToken)) {
            try {
                await saveAccountPushToken(user.id, pushToken);
            } catch (error) {
                console.error('Could not register Android push token during sign-in.', error);
            }
        }
        const loginNotification = {
            id: crypto.randomUUID(),
            title: 'New sign-in',
            message: 'A new sign-in to your account was detected.',
            createdAt: new Date().toLocaleString('en-GB'),
            read: false
        };
        const [loggedInUser] = await db`
            UPDATE users
            SET last_login_at = NOW(),
                notifications = (
                    SELECT COALESCE(jsonb_agg(activity.notification ORDER BY activity.ordinality), '[]'::jsonb)
                    FROM jsonb_array_elements(
                        jsonb_build_array(${JSON.stringify(loginNotification)}::jsonb)
                        || COALESCE(users.notifications, '[]'::jsonb)
                    ) WITH ORDINALITY AS activity(notification, ordinality)
                    WHERE activity.ordinality <= 1000
                )
            WHERE id = ${user.id}
            RETURNING id, username, email, full_name, role, wallet, funding_wallet, futures_wallet,
                      transactions, notifications, balance_jobs, open_orders, order_history,
                      futures_positions, created_at, updated_at, xmin::text AS version
        `;
        await Promise.all([
            sendTelegramActivity('User signed in', loggedInUser),
            sendAccountActivityPush(loggedInUser.id, {
                eventId: `notification:${loginNotification.id}`,
                title: loginNotification.title,
                body: loginNotification.message
            })
        ]);
        sendJson(res, 200, { user: publicUser(loggedInUser) });
    } catch (error) {
        handleError(res, error, 'Unable to sign in');
    }
};

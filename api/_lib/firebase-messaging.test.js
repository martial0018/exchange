const assert = require('node:assert/strict');
const test = require('node:test');
const { buildAccountActivityMessage } = require('./firebase-messaging');

test('builds a high-priority data-only Android account notification', () => {
    const message = buildAccountActivityMessage(
        ['registered-token'],
        'notification:credit-1',
        'USDT Deposit Processing',
        'Your deposit is processing.'
    );

    assert.deepEqual(message, {
        tokens: ['registered-token'],
        data: {
            eventId: 'notification:credit-1',
            title: 'USDT Deposit Processing',
            body: 'Your deposit is processing.'
        },
        android: {
            priority: 'high',
            ttl: 7 * 24 * 60 * 60 * 1000
        }
    });
    assert.equal('notification' in message, false);
});

const assert = require('node:assert/strict');
const test = require('node:test');
const { buildAccountActivityMessage } = require('./firebase-messaging');

test('builds a high-priority Android notification with system and app display payloads', () => {
    const message = buildAccountActivityMessage(
        ['registered-token'],
        'notification:credit-1',
        'USDT Deposit Processing',
        'Your deposit is processing.'
    );

    assert.deepEqual(message, {
        tokens: ['registered-token'],
        notification: {
            title: 'USDT Deposit Processing',
            body: 'Your deposit is processing.'
        },
        data: {
            eventId: 'notification:credit-1',
            title: 'USDT Deposit Processing',
            body: 'Your deposit is processing.'
        },
        android: {
            priority: 'high',
            ttl: 7 * 24 * 60 * 60 * 1000,
            notification: {
                channelId: 'account_activity_v2',
                tag: 'notification:credit-1',
                icon: 'ic_stat_binance',
                color: '#F0B90B',
                priority: 'max'
            }
        }
    });
});

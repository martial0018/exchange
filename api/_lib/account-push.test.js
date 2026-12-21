const assert = require('node:assert/strict');
const test = require('node:test');
const { buildRecentUsdtDepositActivities } = require('./account-push');

test('builds the processing push for recent active USDT credit jobs', () => {
    const now = Date.now();
    const activities = buildRecentUsdtDepositActivities([{
        id: 'credit-1',
        operation: 'credit',
        asset: 'USDT',
        amount: 49999,
        status: 'Processing',
        createdAt: now - 1000,
        processingNotificationId: 'credit-1-processing'
    }], now);

    assert.deepEqual(activities, [{
        eventId: 'notification:credit-1-processing',
        title: 'USDT Deposit Processing',
        body: 'Your deposit of 49999 USDT is currently processing. If you do not recognize this activity, please contact us immediately.'
    }]);
});

test('recovers processing before success for a recent completed USDT credit', () => {
    const now = Date.now();
    const completedAt = Date.UTC(2026, 11, 14, 19, 38, 34);
    const activities = buildRecentUsdtDepositActivities([{
        id: 'credit-2',
        operation: 'credit',
        asset: 'USDT',
        amount: 49999,
        status: 'Completed',
        createdAt: now - 1000,
        completedAt,
        processingNotificationId: 'credit-2-processing',
        completionNotificationId: 'credit-2-completed'
    }], now);

    assert.deepEqual(activities, [
        {
            eventId: 'notification:credit-2-processing',
            title: 'USDT Deposit Processing',
            body: 'Your deposit of 49999 USDT is currently processing. If you do not recognize this activity, please contact us immediately.'
        },
        {
            eventId: 'notification:credit-2-completed',
            title: 'USDT Deposit Successful',
            body: 'You have successfully deposited 49999 USDT at 2026-12-14 19:38:34 (UTC). If you do not recognize this activity, please contact us immediately.'
        }
    ]);
});

test('does not recover non-USDT or stale credit jobs', () => {
    const now = Date.now();
    const activities = buildRecentUsdtDepositActivities([
        {
            id: 'btc-credit',
            operation: 'credit',
            asset: 'BTC',
            amount: 10,
            status: 'Processing',
            createdAt: now - 1000,
            processingNotificationId: 'btc-processing'
        },
        {
            id: 'stale-credit',
            operation: 'credit',
            asset: 'USDT',
            amount: 10,
            status: 'Processing',
            createdAt: now - 8 * 24 * 60 * 60 * 1000,
            processingNotificationId: 'stale-processing'
        }
    ], now);

    assert.deepEqual(activities, []);
});

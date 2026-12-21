const assert = require('node:assert/strict');
const test = require('node:test');
const { buildPendingUsdtProcessingActivities } = require('./account-push');

test('builds the processing push for recent active USDT credit jobs', () => {
    const now = Date.now();
    const activities = buildPendingUsdtProcessingActivities([{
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

test('does not recover completed, non-USDT, or stale credit jobs', () => {
    const now = Date.now();
    const activities = buildPendingUsdtProcessingActivities([
        {
            id: 'completed-credit',
            operation: 'credit',
            asset: 'USDT',
            amount: 10,
            status: 'Completed',
            createdAt: now - 1000,
            processingNotificationId: 'completed-processing'
        },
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

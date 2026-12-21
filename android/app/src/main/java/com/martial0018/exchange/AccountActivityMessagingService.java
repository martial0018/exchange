package com.martial0018.exchange;

import android.util.Log;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public final class AccountActivityMessagingService extends FirebaseMessagingService {
    private static final String TAG = "BinanceNotifications";

    @Override
    public void onMessageReceived(RemoteMessage message) {
        Map<String, String> data = message.getData();
        String title = data.get("title");
        String body = data.get("body");
        if (title == null || body == null) {
            Log.e(TAG, "Received an account push without a title or message.");
            return;
        }
        AccountActivityNotifications.show(this, data.get("eventId"), title, body);
    }
}

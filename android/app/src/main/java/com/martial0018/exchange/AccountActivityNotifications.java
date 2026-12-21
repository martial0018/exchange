package com.martial0018.exchange;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.util.Log;

final class AccountActivityNotifications {
    static final String CHANNEL_ID = "account_activity_v2";
    private static final String TAG = "BinanceNotifications";

    private AccountActivityNotifications() {}

    static void createChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager notificationManager = context.getSystemService(NotificationManager.class);
        if (notificationManager == null) {
            Log.e(TAG, "Notification service is unavailable.");
            return;
        }
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Account activity",
                NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Account activity alerts.");
        notificationManager.createNotificationChannel(channel);
    }

    static void show(Context context, String eventId, String title, String body) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            Log.w(TAG, "Notification permission is not granted.");
            return;
        }
        NotificationManager notificationManager = context.getSystemService(NotificationManager.class);
        if (notificationManager == null) {
            Log.e(TAG, "Notification service is unavailable.");
            return;
        }

        int notificationId = eventId == null ? 1 : eventId.hashCode() & 0x7fffffff;
        if (notificationId == 0) notificationId = 1;
        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                context,
                notificationId,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(context, CHANNEL_ID)
                : new Notification.Builder(context);
        Notification notification = builder
                .setSmallIcon(R.drawable.ic_stat_binance)
                .setLargeIcon(Icon.createWithResource(context, R.drawable.ic_launcher))
                .setColor(Color.rgb(240, 185, 11))
                .setContentTitle(safeText(title, "Account activity", 100))
                .setContentText(safeText(body, "Your account was updated.", 500))
                .setStyle(new Notification.BigTextStyle().bigText(safeText(body, "Your account was updated.", 500)))
                .setContentIntent(contentIntent)
                .setCategory(Notification.CATEGORY_STATUS)
                .setPriority(Notification.PRIORITY_HIGH)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setAutoCancel(true)
                .build();
        notificationManager.notify(notificationId, notification);
    }

    private static String safeText(String value, String fallback, int maxLength) {
        if (value == null || value.trim().isEmpty()) return fallback;
        String text = value.trim();
        return text.length() <= maxLength ? text : text.substring(0, maxLength);
    }
}

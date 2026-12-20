package com.martial0018.exchange;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import java.util.ArrayDeque;
import java.util.Iterator;
import java.util.LinkedHashSet;

public final class MainActivity extends Activity {
    private static final String EXCHANGE_HOST = "binancetrade.vercel.app";
    private static final String ACCOUNT_ACTIVITY_CHANNEL_ID = "account_activity";
    private static final int REQUEST_POST_NOTIFICATIONS = 2401;
    private final ArrayDeque<PendingAccountNotification> pendingAccountNotifications = new ArrayDeque<>();
    private final LinkedHashSet<String> shownAccountNotificationKeys = new LinkedHashSet<>();
    private WebView webView;
    private ImageView splashView;
    private boolean notificationPermissionRequested;
    private boolean notificationPermissionDenied;
    private int nextNotificationId = 1;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(getColor(R.color.exchange_background));
        getWindow().setNavigationBarColor(getColor(R.color.exchange_background));
        createAccountActivityNotificationChannel();

        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadsImagesAutomatically(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " ExchangeAndroidApp/1.0");
        webView.addJavascriptInterface(new AccountActivityBridge(), "AccountActivityBridge");

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageCommitVisible(WebView view, String url) {
                showLoadedPage();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showLoadedPage();
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("https".equals(uri.getScheme()) && EXCHANGE_HOST.equals(uri.getHost())) {
                    return false;
                }
                if ("https".equals(uri.getScheme())) {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                }
                return true;
            }
        });

        FrameLayout content = new FrameLayout(this);
        content.setBackgroundColor(getColor(R.color.exchange_background));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            content.setOnApplyWindowInsetsListener((view, insets) -> {
                int safeBars = WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout();
                Insets safeInsets = insets.getInsets(safeBars);
                view.setPadding(safeInsets.left, safeInsets.top, safeInsets.right, safeInsets.bottom);
                return new WindowInsets.Builder(insets)
                        .setInsets(safeBars, Insets.NONE)
                        .build();
            });
        }
        splashView = new ImageView(this);
        Bitmap splash = BitmapFactory.decodeResource(getResources(), R.drawable.exchange_splash);
        if (splash == null) throw new IllegalStateException("Could not load the Android splash image.");
        splashView.setImageBitmap(splash);
        splashView.setScaleType(ImageView.ScaleType.CENTER_CROP);
        splashView.setContentDescription("Exchange splash screen");
        content.addView(splashView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        webView.setVisibility(View.INVISIBLE);
        content.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(content);
        content.requestApplyInsets();
        webView.loadUrl(BuildConfig.EXCHANGE_URL);
    }

    private void showLoadedPage() {
        if (webView != null) webView.setVisibility(View.VISIBLE);
        if (splashView != null) {
            splashView.setVisibility(View.GONE);
            splashView = null;
        }
    }

    private void createAccountActivityNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager notificationManager = getSystemService(NotificationManager.class);
        if (notificationManager == null) {
            Log.e("BinanceNotifications", "Notification service is unavailable.");
            return;
        }
        NotificationChannel channel = new NotificationChannel(
                ACCOUNT_ACTIVITY_CHANNEL_ID,
                "Account activity",
                NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("Account activity alerts while Binance is open.");
        notificationManager.createNotificationChannel(channel);
    }

    private void queueOrShowAccountActivityNotification(String key, String title, String message) {
        if (!hasWindowFocus() || !shownAccountNotificationKeys.add(key)) return;
        if (shownAccountNotificationKeys.size() > 200) {
            Iterator<String> keys = shownAccountNotificationKeys.iterator();
            keys.next();
            keys.remove();
        }
        PendingAccountNotification notification = new PendingAccountNotification(title, message);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            if (notificationPermissionDenied) return;
            if (pendingAccountNotifications.size() == 10) pendingAccountNotifications.removeFirst();
            pendingAccountNotifications.addLast(notification);
            if (!notificationPermissionRequested) {
                notificationPermissionRequested = true;
                requestPermissions(
                        new String[] { android.Manifest.permission.POST_NOTIFICATIONS },
                        REQUEST_POST_NOTIFICATIONS);
            }
            return;
        }
        showAccountActivityNotification(notification);
    }

    private void showAccountActivityNotification(PendingAccountNotification accountNotification) {
        NotificationManager notificationManager = getSystemService(NotificationManager.class);
        if (notificationManager == null) {
            Log.e("BinanceNotifications", "Notification service is unavailable.");
            return;
        }
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                this,
                nextNotificationId,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, ACCOUNT_ACTIVITY_CHANNEL_ID)
                : new Notification.Builder(this);
        Notification notification = builder
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle(accountNotification.title)
                .setContentText(accountNotification.message)
                .setStyle(new Notification.BigTextStyle().bigText(accountNotification.message))
                .setContentIntent(contentIntent)
                .setCategory(Notification.CATEGORY_STATUS)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setAutoCancel(true)
                .build();
        notificationManager.notify(nextNotificationId++, notification);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQUEST_POST_NOTIFICATIONS) return;
        if (grantResults.length == 0 || grantResults[0] != PackageManager.PERMISSION_GRANTED) {
            notificationPermissionDenied = true;
            pendingAccountNotifications.clear();
            return;
        }
        while (!pendingAccountNotifications.isEmpty()) {
            showAccountActivityNotification(pendingAccountNotifications.removeFirst());
        }
    }

    private final class AccountActivityBridge {
        @JavascriptInterface
        public void show(String key, String title, String message) {
            String safeKey = safeNotificationText(key, "", 160);
            if (safeKey.isEmpty()) return;
            String safeTitle = safeNotificationText(title, "Account activity", 100);
            String safeMessage = safeNotificationText(message, safeTitle, 500);
            runOnUiThread(() -> queueOrShowAccountActivityNotification(safeKey, safeTitle, safeMessage));
        }
    }

    private static String safeNotificationText(String value, String fallback, int maxLength) {
        if (value == null || value.trim().isEmpty()) return fallback;
        String text = value.trim();
        return text.length() <= maxLength ? text : text.substring(0, maxLength);
    }

    private static final class PendingAccountNotification {
        private final String title;
        private final String message;

        private PendingAccountNotification(String title, String message) {
            this.title = title;
            this.message = message;
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        splashView = null;
        super.onDestroy();
    }
}

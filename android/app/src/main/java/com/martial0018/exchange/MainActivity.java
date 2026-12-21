package com.martial0018.exchange;

import android.app.Activity;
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
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String EXCHANGE_HOST = "binancetrade.vercel.app";
    private static final int REQUEST_POST_NOTIFICATIONS = 2401;
    private WebView webView;
    private ImageView splashView;
    private boolean notificationPermissionRequested;
    private boolean missingFirebaseConfigurationLogged;
    private boolean pageReady;
    private String deliveredPushToken;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(getColor(R.color.exchange_background));
        getWindow().setNavigationBarColor(getColor(R.color.exchange_background));
        AccountActivityNotifications.createChannel(this);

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
            public void onPageFinished(WebView view, String url) {
                if (EXCHANGE_HOST.equals(Uri.parse(url).getHost())) {
                    pageReady = true;
                    requestFcmToken();
                }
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

    private void requestFcmToken() {
        if (FirebaseApp.getApps(this).isEmpty()) {
            if (!missingFirebaseConfigurationLogged) {
                Log.w("BinanceNotifications", "FCM is not configured. Add the Firebase Android app configuration to enable push notifications.");
                missingFirebaseConfigurationLogged = true;
            }
            return;
        }
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
            if (!task.isSuccessful()) {
                Log.e("BinanceNotifications", "Could not retrieve the FCM registration token.", task.getException());
                return;
            }
            String token = task.getResult();
            if (token == null || token.equals(deliveredPushToken) || webView == null || !pageReady) return;
            deliveredPushToken = token;
            String javascript = "window.dispatchEvent(new CustomEvent('exchange-push-token', { detail: "
                    + JSONObject.quote(token)
                    + " }));";
            webView.evaluateJavascript(javascript, null);
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (pageReady) requestFcmToken();
    }

    private final class AccountActivityBridge {
        @JavascriptInterface
        public void requestNotificationPermission() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
            runOnUiThread(() -> {
                if (notificationPermissionRequested
                        || checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
                    return;
                }
                notificationPermissionRequested = true;
                requestPermissions(
                        new String[] { android.Manifest.permission.POST_NOTIFICATIONS },
                        REQUEST_POST_NOTIFICATIONS);
            });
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
        pageReady = false;
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        splashView = null;
        super.onDestroy();
    }
}

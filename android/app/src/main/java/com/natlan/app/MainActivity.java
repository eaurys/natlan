package com.natlan.app;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.pm.PackageManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.URLUtil;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.util.Locale;

public final class MainActivity extends Activity {
    private static final String PREFERENCES_NAME = "natlan";
    private static final String SERVER_URL_KEY = "serverUrl";
    private static final String CONNECT_PAGE = "file:///android_asset/connect.html";
    private static final int STORAGE_PERMISSION_REQUEST = 7;

    private WebView webView;
    private SharedPreferences preferences;
    private String serverUrl;
    private DownloadDetails pendingDownload;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.rgb(22, 33, 62));
        getWindow().setNavigationBarColor(Color.rgb(22, 33, 62));
        preferences = getSharedPreferences(PREFERENCES_NAME, MODE_PRIVATE);
        serverUrl = preferences.getString(SERVER_URL_KEY, null);
        buildLayout();
        if (isValidServerUrl(serverUrl)) {
            loadServer(serverUrl);
        } else {
            showConnectPage();
        }
    }

    private void buildLayout() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.WHITE);

        LinearLayout toolbar = new LinearLayout(this);
        toolbar.setGravity(android.view.Gravity.CENTER_VERTICAL);
        toolbar.setPadding(dp(16), 0, dp(12), 0);
        toolbar.setBackgroundColor(Color.rgb(22, 33, 62));

        TextView title = new TextView(this);
        title.setText("Natlan");
        title.setTextColor(Color.WHITE);
        title.setTextSize(20);
        title.setTypeface(null, android.graphics.Typeface.BOLD);
        toolbar.addView(title, new LinearLayout.LayoutParams(0, dp(56), 1));

        Button changeServer = new Button(this);
        changeServer.setText("Change server");
        changeServer.setTextColor(Color.WHITE);
        changeServer.setBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.rgb(55, 70, 108)));
        changeServer.setOnClickListener(view -> clearServerAndReconnect());
        toolbar.addView(changeServer, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            dp(44)
        ));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.WHITE);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setAllowContentAccess(false);
        webView.getSettings().setAllowFileAccess(true);
        webView.addJavascriptInterface(new ConnectBridge(), "NatlanAndroid");
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            if (!isSameServer(Uri.parse(url))) {
                Toast.makeText(this, "Downloads are only allowed from your Natlan server", Toast.LENGTH_SHORT).show();
                return;
            }
            String filename = URLUtil.guessFileName(url, contentDisposition, mimeType);
            DownloadDetails details = new DownloadDetails(url, userAgent, mimeType, filename);
            if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P
                && checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                pendingDownload = details;
                requestPermissions(
                    new String[] { android.Manifest.permission.WRITE_EXTERNAL_STORAGE },
                    STORAGE_PERMISSION_REQUEST
                );
                return;
            }
            enqueueDownload(details);
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl();
                if (isConnectPage(target) || isSameServer(target)) return false;
                if ("https".equalsIgnoreCase(target.getScheme()) || "http".equalsIgnoreCase(target.getScheme())) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, target));
                    } catch (android.content.ActivityNotFoundException error) {
                        Toast.makeText(MainActivity.this, "No app can open this link", Toast.LENGTH_SHORT).show();
                    }
                }
                return true;
            }
        });

        root.addView(toolbar, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            dp(56)
        ));
        root.addView(webView, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            0,
            1
        ));
        setContentView(root);
    }

    private void showConnectPage() {
        serverUrl = null;
        webView.getSettings().setAllowFileAccess(true);
        webView.addJavascriptInterface(new ConnectBridge(), "NatlanAndroid");
        webView.loadUrl(CONNECT_PAGE);
    }

    private void loadServer(String url) {
        Uri server = Uri.parse(url);
        if (!isValidServerUrl(url)) {
            clearServerAndReconnect();
            return;
        }
        serverUrl = url;
        webView.removeJavascriptInterface("NatlanAndroid");
        webView.getSettings().setAllowFileAccess(false);
        webView.loadUrl(server.toString());
    }

    private void clearServerAndReconnect() {
        preferences.edit().remove(SERVER_URL_KEY).apply();
        webView.stopLoading();
        webView.clearHistory();
        webView.clearCache(false);
        showConnectPage();
    }

    private boolean isSameServer(Uri target) {
        if (serverUrl == null) return false;
        Uri server = Uri.parse(serverUrl);
        return target.getHost() != null
            && target.getHost().equalsIgnoreCase(server.getHost())
            && effectivePort(target) == effectivePort(server)
            && ("https".equalsIgnoreCase(target.getScheme()) || "http".equalsIgnoreCase(target.getScheme()));
    }

    private int effectivePort(Uri uri) {
        if (uri.getPort() != -1) return uri.getPort();
        return "https".equalsIgnoreCase(uri.getScheme()) ? 443 : 80;
    }

    private boolean isConnectPage(Uri uri) {
        return "file".equalsIgnoreCase(uri.getScheme())
            && uri.getPath() != null
            && uri.getPath().endsWith("/connect.html");
    }

    private boolean isValidServerUrl(String value) {
        if (value == null || value.trim().isEmpty()) return false;
        Uri uri = Uri.parse(value.trim());
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        return ("https".equals(scheme) || "http".equals(scheme))
            && uri.getHost() != null
            && !uri.getHost().isEmpty()
            && uri.getUserInfo() == null
            && (uri.getPath() == null || uri.getPath().isEmpty() || "/".equals(uri.getPath()))
            && uri.getQuery() == null
            && uri.getFragment() == null;
    }

    private int dp(int value) {
        return (int) (value * getResources().getDisplayMetrics().density + 0.5f);
    }

    private void enqueueDownload(DownloadDetails details) {
        DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        if (manager == null) {
            Toast.makeText(this, "Downloads are unavailable on this device", Toast.LENGTH_SHORT).show();
            return;
        }
        DownloadManager.Request request = new DownloadManager.Request(Uri.parse(details.url));
        request.setTitle(details.filename);
        request.setDescription("Downloading from Natlan");
        request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, details.filename);
        if (details.mimeType != null && !details.mimeType.isEmpty()) request.setMimeType(details.mimeType);
        String cookie = CookieManager.getInstance().getCookie(details.url);
        if (cookie != null) request.addRequestHeader("Cookie", cookie);
        if (details.userAgent != null) request.addRequestHeader("User-Agent", details.userAgent);
        manager.enqueue(request);
        Toast.makeText(this, "Download started", Toast.LENGTH_SHORT).show();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != STORAGE_PERMISSION_REQUEST || pendingDownload == null) return;
        DownloadDetails download = pendingDownload;
        pendingDownload = null;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            enqueueDownload(download);
        } else {
            Toast.makeText(this, "Storage permission is required to save this download", Toast.LENGTH_LONG).show();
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

    private final class ConnectBridge {
        @JavascriptInterface
        public boolean connectServer(String value) {
            String candidate = value == null ? "" : value.trim();
            if (!isValidServerUrl(candidate)) return false;
            runOnUiThread(() -> {
                preferences.edit().putString(SERVER_URL_KEY, candidate).apply();
                loadServer(candidate);
            });
            return true;
        }

    }

    private static final class DownloadDetails {
        final String url;
        final String userAgent;
        final String mimeType;
        final String filename;

        DownloadDetails(String url, String userAgent, String mimeType, String filename) {
            this.url = url;
            this.userAgent = userAgent;
            this.mimeType = mimeType;
            this.filename = filename;
        }
    }
}

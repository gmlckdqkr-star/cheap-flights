package app.ch.eodigalkka;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * CH 어디 갈까 웹 화면을 감싸는 앱 틀. 화면과 가격은 웹 주소에서 불러오므로 웹이 바뀌면 앱도 같이 바뀐다.
 * 웹에 없는 일(앱을 안 열어도 오는 특가 알림, 공유 창, 위쪽 줄 색)만 여기서 맡는다.
 */
public class MainActivity extends Activity {
    static final String EXTRA_ROUTE = "route", EXTRA_AT = "at";
    private static final String PERM = "android.permission.POST_NOTIFICATIONS";
    /** 이만큼 쉬었다 돌아오면 화면을 통째로 새로 받는다(가격은 웹이 30분마다 스스로 새로 받음). */
    private static final long STALE_MS = 6L * 3600L * 1000L;

    private WebView web;
    private String home;
    private boolean offline, failed;
    private long pausedAt;
    private String route;
    private long routeAt;      // 마지막으로 처리한 알림. 화면이 다시 만들어져도 같은 알림을 두 번 열지 않는다

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        home = getString(R.string.home);
        if (getResources().getBoolean(R.bool.inspect)) WebView.setWebContentsDebuggingEnabled(true);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.page));
        setContentView(web, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);      // 찜과 설정을 기억하는 데 필요
        s.setTextZoom(100);                // 브라우저에서 보던 글자 크기와 같게
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);
        web.setWebViewClient(new Client());
        web.addJavascriptInterface(new Bridge(), "ChApp");
        if (saved != null) routeAt = saved.getLong(EXTRA_AT);
        takeRoute(getIntent());
        if (saved == null || web.restoreState(saved) == null) web.loadUrl(home);
        try { DealCheck.ensure(this); } catch (Exception ignored) { }   // 알림 준비가 실패해도 화면은 열려야 한다
    }

    private void takeRoute(Intent i) {
        String r = i == null ? null : i.getStringExtra(EXTRA_ROUTE);
        long at = i == null ? 0 : i.getLongExtra(EXTRA_AT, 0);
        if (r == null || at <= routeAt || !r.matches("[A-Za-z0-9_-]{1,40}")) return;
        synchronized (this) { route = r; routeAt = at; }
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        takeRoute(i);
        js("window.chRoute&&chRoute()");
    }

    private void js(String code) {
        if (web != null) web.evaluateJavascript(code, null);
    }

    private boolean granted() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        return nm != null && nm.areNotificationsEnabled();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] p, int[] r) {
        js("window.chNotify&&chNotify(" + granted() + ")");
    }

    private void start(Intent i) {
        try { startActivity(i); } catch (ActivityNotFoundException ignored) { }
    }

    /** 웹 화면(index.html 의 APK)이 부르는 다리. 앱 안에서는 우리 주소만 열리므로 다른 사이트는 부를 수 없다. */
    private final class Bridge {
        @JavascriptInterface
        public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return ""; }
        }

        @JavascriptInterface
        public boolean notifyOn() { return granted(); }

        /** 알림 허락을 묻는다. 답은 window.chNotify(true/false)로 돌려준다. */
        @JavascriptInterface
        public void askNotify() {
            runOnUiThread(new Runnable() { @Override public void run() {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(PERM) != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[]{PERM}, 7);
                else js("window.chNotify&&chNotify(" + granted() + ")");
            } });
        }

        @JavascriptInterface
        public void notifySettings() {
            runOnUiThread(new Runnable() { @Override public void run() {
                start(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
            } });
        }

        @JavascriptInterface
        public void setAlerts(String json) {
            try { DealCheck.setConfig(getApplicationContext(), json); } catch (Exception ignored) { }
        }

        @JavascriptInterface
        public void hello(String title, String body) { DealCheck.hello(getApplicationContext(), title, body); }

        @JavascriptInterface
        public void checkNow() {
            new Thread(new Runnable() { @Override public void run() {
                try { DealCheck.check(getApplicationContext()); } catch (Exception ignored) { }
            } }).start();
        }

        @JavascriptInterface
        public void share(final String title, final String text) {
            runOnUiThread(new Runnable() { @Override public void run() {
                start(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain")
                        .putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TEXT, text), null));
            } });
        }

        /** 알림을 눌러 들어온 여행지. 한 번만 돌려준다. */
        @JavascriptInterface
        public String takeRoute() {
            synchronized (MainActivity.this) { String r = route; route = null; return r == null ? "" : r; }
        }

        /** 해외·국내를 바꾸면 위쪽 줄 색도 머리 색에 맞춘다. */
        @JavascriptInterface
        public void bar(final String light, final String dark) {
            runOnUiThread(new Runnable() { @Override public void run() {
                boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
                try { getWindow().setStatusBarColor(Color.parseColor(night ? dark : light)); } catch (Exception ignored) { }
            } });
        }
    }

    private boolean ours(Uri u) {
        Uri h = Uri.parse(home);
        return u != null && h.getScheme().equalsIgnoreCase(u.getScheme()) && h.getAuthority().equalsIgnoreCase(u.getAuthority())
                && u.getPath() != null && u.getPath().startsWith(h.getPath());
    }

    private void showOffline() {
        offline = true;
        web.loadDataWithBaseURL(null, "<!doctype html><html lang=\"ko\"><meta charset=\"utf-8\">"
                + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><style>:root{color-scheme:light dark}"
                + "body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;text-align:center;font-family:sans-serif;"
                + "background:#f3f6fb;color:#1d2433}a{display:inline-block;margin-top:14px;padding:13px 24px;border-radius:14px;background:#2a62d6;"
                + "color:#fff;text-decoration:none;font-weight:700}@media(prefers-color-scheme:dark){body{background:#14171e;color:#e9edf5}}</style>"
                + "<body><div><p style=\"font-size:18px;font-weight:700\">인터넷에 연결되지 않았어요</p><p>연결을 확인하고 다시 눌러 주세요.</p>"
                + "<a href=\"" + home + "\">다시 열기</a></div></body></html>", "text/html", "UTF-8", null);
    }

    private final class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (ours(u)) return false;                        // 우리 화면은 앱 안에서
            String s = u.getScheme();
            if ("https".equalsIgnoreCase(s) || "http".equalsIgnoreCase(s))
                start(new Intent(Intent.ACTION_VIEW, u));     // 카약·숙소·예매 사이트는 브라우저로
            return true;
        }

        @Override
        public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) {
            if (url != null && url.startsWith(home)) failed = false;
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            if (url != null && url.startsWith(home) && !failed) {
                if (offline) v.clearHistory();
                offline = false;
            }
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
            if (req.isForMainFrame() && ours(req.getUrl())) { failed = true; showOffline(); }
        }

        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            drop();          // 화면을 그리는 부분만 꺼졌을 때 앱까지 죽지 않게 새로 만든다
            recreate();
            return true;
        }
    }

    private void drop() {
        if (web == null) return;
        ViewGroup p = (ViewGroup) web.getParent();
        if (p != null) p.removeView(web);
        web.destroy();
        web = null;
    }

    @Override
    public void onBackPressed() {
        if (!offline && web != null && web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web == null) return;
        web.onResume();
        if (pausedAt > 0 && (offline || SystemClock.elapsedRealtime() - pausedAt > STALE_MS)) web.loadUrl(home);
        pausedAt = 0;
    }

    @Override
    protected void onPause() {
        pausedAt = SystemClock.elapsedRealtime();
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putLong(EXTRA_AT, routeAt);
        if (web != null && !offline) web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        drop();
        super.onDestroy();
    }
}

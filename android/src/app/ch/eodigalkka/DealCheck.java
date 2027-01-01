package app.ch.eodigalkka;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.NumberFormat;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * 특가 알림 (서버 없음). 앱을 열지 않아도 몇 시간마다 deals.json 을 받아 보고, 처음 보는 특가만 알린다.
 * 고르는 기준은 웹의 sw.js checkDeals() 와 같다. 기준(끄기·모든 특가·찜한 곳만)은 앱 화면의 설정이 넘겨준다.
 * 밤 10시부터 아침 8시 사이에는 울리지 않고, 아침 첫 확인 때 알린다.
 * 폰 안의 어떤 정보도 읽거나 보내지 않는다(특가 파일을 받기만 한다).
 */
public class DealCheck extends JobService {
    static final String CHANNEL = "deals";
    static final int JOB_ID = 1;
    private static final int NOTE_DEALS = 1, NOTE_HELLO = 2;
    private static final Object LOCK = new Object();

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("deals", MODE_PRIVATE);
    }

    private static JSONObject cfg(Context c) {
        try {
            return new JSONObject(prefs(c).getString("cfg", "{}"));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    /** 화면의 설정을 받아 둔다. 이미 본 특가(seen)는 지우지 않고 더한다. */
    static void setConfig(Context c, String json) throws Exception {
        synchronized (LOCK) {
            JSONObject in = new JSONObject(json), old = cfg(c);
            Set<String> seen = new LinkedHashSet<String>();
            addAll(seen, old.optJSONArray("seen"));
            JSONArray now = in.optJSONArray("seen");
            addAll(seen, now);
            in.put("seen", tail(seen));
            in.put("primed", old.optBoolean("primed") || (now != null && now.length() > 0));
            if (!in.optBoolean("on")) in.put("primed", false);   // 껐다 켜는 사이에 쌓인 특가를 한꺼번에 알리지 않는다
            prefs(c).edit().putString("cfg", in.toString()).commit();
            if (in.optBoolean("on")) schedule(c); else cancel(c);
        }
    }

    private static void addAll(Set<String> to, JSONArray a) {
        for (int i = 0; a != null && i < a.length(); i++) to.add(a.optString(i));
    }

    private static JSONArray tail(Set<String> s) {
        List<String> l = new ArrayList<String>(s);
        return new JSONArray(l.subList(Math.max(0, l.size() - 500), l.size()));
    }

    static void schedule(Context c) {
        JobScheduler js = (JobScheduler) c.getSystemService(JOB_SCHEDULER_SERVICE);
        if (js == null) return;
        long period = c.getResources().getInteger(R.integer.period_min) * 60000L;
        JobInfo had = js.getPendingJob(JOB_ID);
        if (had != null && had.getIntervalMillis() == period) return;
        js.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(c, DealCheck.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(period)
                .setPersisted(true)      // 폰을 껐다 켜도 이어서
                .build());
    }

    private static void cancel(Context c) {
        JobScheduler js = (JobScheduler) c.getSystemService(JOB_SCHEDULER_SERVICE);
        if (js != null) js.cancel(JOB_ID);
    }

    /** 앱을 새로 열 때: 켜져 있는데 예약이 사라졌으면 다시 건다. */
    static void ensure(Context c) {
        if (cfg(c).optBoolean("on")) schedule(c);
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        new Thread(new Runnable() {
            @Override public void run() {
                boolean retry = false;
                try { check(DealCheck.this); } catch (Exception e) { retry = true; }
                jobFinished(params, retry);
            }
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }

    private static String fetch(Context c) throws Exception {
        URL u = new URL(c.getString(R.string.home) + "deals.json?ts=" + System.currentTimeMillis());
        HttpURLConnection h = (HttpURLConnection) u.openConnection();
        h.setConnectTimeout(15000);
        h.setReadTimeout(15000);
        h.setUseCaches(false);
        try {
            if (h.getResponseCode() != 200) throw new Exception("HTTP " + h.getResponseCode());
            InputStream in = h.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } finally {
            h.disconnect();
        }
    }

    static boolean quiet(int hour) {
        return hour >= 22 || hour < 8;
    }

    static void check(Context c) throws Exception {
        if (!cfg(c).optBoolean("on")) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE);
        if (nm == null || !nm.areNotificationsEnabled()) return;
        JSONArray all = new JSONArray(fetch(c));
        List<JSONObject> fresh = new ArrayList<JSONObject>();
        JSONObject cfg;
        synchronized (LOCK) {
            cfg = cfg(c);
            if (!cfg.optBoolean("on")) return;
            boolean primed = cfg.optBoolean("primed");
            Set<String> seen = new LinkedHashSet<String>(), fav = new LinkedHashSet<String>();
            addAll(seen, cfg.optJSONArray("seen"));
            addAll(fav, cfg.optJSONArray("fav"));
            boolean favOnly = "fav".equals(cfg.optString("scope"));
            int pct = cfg.optInt("pct", 25);
            String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
            for (int i = 0; i < all.length(); i++) {
                JSONObject x = all.optJSONObject(i);
                String key = x == null ? "" : x.optString("key", "");
                if (key.isEmpty() || seen.contains(key)) continue;
                String da = x.optString("da", "");
                if (primed && !"jeju".equals(x.optString("origin"))
                        && (da.isEmpty() || da.compareTo(today) >= 0)
                        && x.optDouble("vsSeason", 0) <= -pct
                        && (!favOnly || fav.contains(x.optString("route")))) fresh.add(x);
            }
            // 밤에는 기억도 하지 않고 넘겨서, 아침 첫 확인 때 알리게 한다
            if (!fresh.isEmpty() && quiet(Calendar.getInstance().get(Calendar.HOUR_OF_DAY))) return;
            for (int i = 0; i < all.length(); i++) {
                JSONObject x = all.optJSONObject(i);
                if (x != null && !x.optString("key", "").isEmpty()) seen.add(x.optString("key"));
            }
            cfg.put("seen", tail(seen));
            cfg.put("primed", true);
            prefs(c).edit().putString("cfg", cfg.toString()).commit();
        }
        if (fresh.isEmpty()) return;
        JSONObject names = cfg.optJSONObject("names");
        StringBuilder body = new StringBuilder();
        for (int i = 0; i < Math.min(3, fresh.size()); i++) {
            JSONObject x = fresh.get(i);
            String r = x.optString("route");
            if (i > 0) body.append('\n');
            body.append(names == null ? r : names.optString(r, r)).append(' ').append(money(x));
            if (!x.optString("dates", "").isEmpty()) body.append(" (").append(x.optString("dates")).append(')');
        }
        if (fresh.size() > 3) body.append("\n외 ").append(fresh.size() - 3).append("곳");
        show(c, NOTE_DEALS, fresh.size() == 1 ? "새 특가가 떴어요" : "새 특가 " + fresh.size() + "곳", body.toString(),
                fresh.size() == 1 ? fresh.get(0).optString("route") : null);
    }

    private static String money(JSONObject x) {
        if ("KRW".equals(x.optString("currency"))) return NumberFormat.getInstance(Locale.KOREA).format(x.optLong("price")) + "원";
        return x.optString("price") + " " + x.optString("currency");
    }

    static void hello(Context c, String title, String body) {
        show(c, NOTE_HELLO, title, body, null);
    }

    private static void show(Context c, int id, String title, String body, String route) {
        NotificationManager nm = (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "특가 알림", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("새 항공권 특가가 뜨면 알려 드려요");
        nm.createNotificationChannel(ch);
        Intent open = new Intent(c, MainActivity.class);
        if (route != null) open.putExtra(MainActivity.EXTRA_ROUTE, route).putExtra(MainActivity.EXTRA_AT, System.currentTimeMillis());
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        // 알림이 둘이면 폰이 한 묶음으로 접어, 눌러도 그 여행지로 못 간다. 그래서 "켜졌어요" 알림은 특가가 오면 치운다
        if (id == NOTE_DEALS) nm.cancel(NOTE_HELLO);
        nm.notify(id, new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat)
                .setColor(c.getColor(R.color.icon_bg))
                .setContentTitle(title)
                .setContentText(body.split("\n")[0])
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(pi)
                .setAutoCancel(true)
                .setTimeoutAfter(id == NOTE_HELLO ? 10 * 60000L : 0)
                .build());
    }
}

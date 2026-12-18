package app.flow;

import android.app.Notification;
import android.app.Service;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.Vibrator;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

/** Keeps Flow alive in the background and, when the app screen is not open, hosts the same workflow engine without a screen.
 *  Persistent mode (Live): stays up with a notification. On-demand mode (Efficient): started by an alarm or an event, stops when idle. */
public class RuntimeService extends Service {
    static volatile RuntimeService inst;
    private static volatile long wakeSince = 0, wakeTotal = 0;
    static long wakeHeldMs() { return wakeTotal + (wakeSince > 0 ? System.currentTimeMillis() - wakeSince : 0); }

    private static final int NOTE_ID = 41;
    private static final long HARD_STOP_MS = 8 * 60 * 1000L;   // an on-demand engine never outlives this
    private final Handler ui = new Handler(Looper.getMainLooper());
    private WebView web; private boolean ready = false, persistentNow = false;
    private PowerManager.WakeLock lock;
    private SharedPreferences prefs; private Secrets secrets;
    private final Map<String, Http.Call> calls = new HashMap<String, Http.Call>();
    private SystemWatch sysWatch; private WebhookServer hook;
    private String pendingSrc;

    static boolean persistent(Context c) { return c.getSharedPreferences("flow_native", MODE_PRIVATE).getBoolean("keepAlive", false); }
    boolean engineReady() { return web != null && ready; }

    @Override public IBinder onBind(Intent intent) { return null; }
    @Override public void onCreate() { super.onCreate(); inst = this; prefs = getSharedPreferences("flow_native", MODE_PRIVATE); secrets = new Secrets(this); }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        persistentNow = persistent(this);
        showNotification();
        setLock(persistentNow ? prefs.getBoolean("wakeLock", false) : true);
        String src = intent == null ? null : intent.getStringExtra("src");
        if (intent != null && intent.getBooleanExtra("stop", false)) { shutdown(); return START_NOT_STICKY; }
        if (MainActivity.live == null) host(src);          // the app screen hosts the engine whenever it is open
        else if (src != null && MainActivity.live.engineReady()) MainActivity.live.sendWake(src);
        ui.removeCallbacks(hardStop);
        if (!persistentNow) ui.postDelayed(hardStop, HARD_STOP_MS);
        return persistentNow ? START_STICKY : START_NOT_STICKY;
    }

    private void showNotification() {
        Notif.ensureChannel(this, Notif.CH_KEEP, "Flow is running", 2);
        boolean wake = prefs.getBoolean("wakeLock", false);
        Notification n = Notif.builder(this, Notif.CH_KEEP).setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(persistentNow ? "Flow is watching your triggers" : "Flow is running a workflow")
                .setContentText(persistentNow ? (wake ? "Keeping the CPU awake. Tap to open; turn off in Flow settings." : "Tap to open. Turn this off in Flow settings.") : "It stops by itself when the work is done.")
                .setContentIntent(Notif.openApp(this)).setOngoing(true).build();
        startForeground(NOTE_ID, n);
    }

    private void setLock(boolean on) {
        try {
            if (on && lock == null) {
                lock = ((PowerManager) getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "flow:engine");
                lock.setReferenceCounted(false); if (persistentNow) lock.acquire(); else lock.acquire(HARD_STOP_MS + 30000);
                wakeSince = System.currentTimeMillis();
            } else if (!on && lock != null) {
                if (lock.isHeld()) lock.release(); lock = null;
                if (wakeSince > 0) { wakeTotal += System.currentTimeMillis() - wakeSince; wakeSince = 0; }
            }
        } catch (Throwable t) { /* best effort */ }
    }
    private final Runnable hardStop = new Runnable() { @Override public void run() { BgRuntime.log(RuntimeService.this, "engine", "Stopped after the time limit"); shutdown(); } };

    /* ---------- the engine without a screen ---------- */
    void host(String src) {
        if (web != null) { if (src != null) sendWake(src); return; }
        pendingSrc = src;
        try {
            web = new WebView(this);
            WebSettings s = web.getSettings();
            s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setAllowFileAccess(false); s.setAllowContentAccess(false);
            web.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView v, String url) { return true; }
                @Override public void onPageFinished(WebView v, String url) { onReady(); }
            });
            web.addJavascriptInterface(new HBridge(), "FlowBridge");
            // keep the page's renderer at normal priority although it has no window, so Android does not freeze it with the screen off
            if (Build.VERSION.SDK_INT >= 26) { try { WebView.class.getMethod("setRendererPriorityPolicy", int.class, boolean.class).invoke(web, 2, false); } catch (Throwable t) { /* ignore */ } }
            try { web.onResume(); web.resumeTimers(); } catch (Throwable t) { /* ignore */ }
            web.loadUrl("file:///android_asset/www/index.html?headless=1");
            BgRuntime.log(this, "engine", "Background engine loading");
        } catch (Throwable t) {
            BgRuntime.log(this, "engine", "Could not start the background engine: " + t.getMessage());
            web = null; if (!persistentNow) shutdown();
        }
    }
    private void onReady() {
        ready = true;
        Device.init(this);
        if (sysWatch == null) { sysWatch = new SystemWatch(this); sysWatch.startSystem(); }
        Events.attach(eventSink);
        evalJs("window.__flowNative&&window.__flowNative.eventsDrained&&window.__flowNative.eventsDrained()");
        pendingSrc = null;
        ui.removeCallbacks(tick); ui.postDelayed(tick, 15000);
    }
    private long lastTick = 0;
    private final Runnable tick = new Runnable() { @Override public void run() {
        if (!ready) return;
        long now = System.currentTimeMillis();
        // wake the page only when something is due soon, and at least every 2 minutes as a safety net
        if (BgRuntime.dueWithin(RuntimeService.this, 20000) || now - lastTick > 120000) { lastTick = now; evalJs("window.__flowNative&&window.__flowNative.tick&&window.__flowNative.tick()"); }
        ui.postDelayed(this, 15000); } };
    private final Events.Sink eventSink = new Events.Sink() { public void deliver(JSONObject o) {
        if ("asyncresult".equals(o.optString("type"))) { sendResult(o.optString("id"), o.optString("json")); return; }
        evalJs("window.__flowNative&&window.__flowNative.event(" + JSONObject.quote(o.toString()) + ")"); } };

    void sendWake(String src) { evalJs("window.__flowNative&&window.__flowNative.wake&&window.__flowNative.wake(" + JSONObject.quote(src == null ? "alarm" : src) + ")"); }
    private void evalJs(final String js) { ui.post(new Runnable() { @Override public void run() { if (web != null) { try { web.evaluateJavascript(js, null); } catch (Throwable t) { /* gone */ } } } }); }
    private void sendResult(final String id, final String json) { evalJs("window.__flowNative&&window.__flowNative.result(" + JSONObject.quote(id) + "," + JSONObject.quote(json) + ")"); }

    /** The app screen is opening: it takes over the engine, so only one ever runs. */
    static void handOverToApp() { RuntimeService s = inst; if (s != null) s.release(); }
    /** The app screen closed: with background running on, the service carries on without it. */
    static void takeOverFromApp(Context c) {
        RuntimeService s = inst;
        if (s != null && persistent(c)) s.ui.post(new Runnable() { public void run() { RuntimeService x = inst; if (x != null && MainActivity.live == null) x.host(null); } });
    }
    private void release() {
        ui.removeCallbacks(tick); Events.detach(eventSink); ready = false;
        if (hook != null) { hook.stop(); hook = null; }
        if (sysWatch != null) { sysWatch.stopAll(); sysWatch = null; }
        for (Http.Call c : calls.values()) c.cancel(); calls.clear();
        if (web != null) { try { web.removeJavascriptInterface("FlowBridge"); web.destroy(); } catch (Throwable t) { /* ignore */ } web = null; }
        BgRuntime.log(this, "engine", "Background engine stopped (the app took over or work finished)");
        if (!persistentNow) shutdown();
    }
    private void shutdown() {
        ui.removeCallbacks(hardStop);
        if (web != null || ready) release();
        setLock(false);
        stopForeground(true); stopSelf();
    }
    @Override public void onDestroy() { ui.removeCallbacks(tick); ui.removeCallbacks(hardStop); if (web != null) release(); setLock(false); inst = null; super.onDestroy(); }
    @Override public void onTaskRemoved(Intent rootIntent) { /* the service is independent of the app task */ }

    /* ---------- the bridge the engine sees while there is no screen ---------- */
    private String netType() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE); NetworkInfo ni = cm.getActiveNetworkInfo();
            if (ni == null || !ni.isConnected()) return "none";
            switch (ni.getType()) { case ConnectivityManager.TYPE_WIFI: return "wifi"; case ConnectivityManager.TYPE_MOBILE: return "cellular"; case 9: return "ethernet"; default: return "other"; }
        } catch (Exception e) { return "none"; }
    }
    private static String ok() { return "{\"ok\":true}"; }
    private static String fail(String code, String msg) { return Http.error(code, msg, null); }
    private static String needsScreen(String what) { return Http.error("H001", what + " needs the Flow screen to be open.", "Open Flow and try again."); }

    private final class HBridge {
        @JavascriptInterface public String battery() {
            Intent i = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            if (i == null) return fail("B001", "The phone did not report a battery level.");
            try {
                int l = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), sc = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100); int st = i.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                JSONObject o = new JSONObject(); o.put("ok", true); o.put("level", l < 0 ? -1 : Math.round(l * 100f / sc));
                o.put("charging", st == BatteryManager.BATTERY_STATUS_CHARGING || st == BatteryManager.BATTERY_STATUS_FULL || i.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) > 0); return o.toString();
            } catch (Exception e) { return fail("B002", e.getMessage()); }
        }
        @JavascriptInterface public String network() { String t = netType(); try { JSONObject o = new JSONObject(); o.put("ok", true); o.put("online", !"none".equals(t)); o.put("type", t); return o.toString(); } catch (Exception e) { return fail("B002", e.getMessage()); } }
        @JavascriptInterface public String info() {
            try { PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0); JSONObject o = new JSONObject(); o.put("ok", true); o.put("sdk", Build.VERSION.SDK_INT); o.put("model", Build.MANUFACTURER + " " + Build.MODEL); o.put("versionName", pi.versionName); return o.toString(); }
            catch (Exception e) { return fail("B002", e.getMessage()); }
        }
        @JavascriptInterface public String permissions() { return Perms.json(RuntimeService.this, prefs); }
        @JavascriptInterface public String telemetry() { return Telemetry.sample(RuntimeService.this); }
        @JavascriptInterface public String notificationsEnabled() { try { JSONObject o = new JSONObject(); o.put("ok", true); o.put("enabled", Notif.enabled(RuntimeService.this)); return o.toString(); } catch (Exception e) { return fail("B002", e.getMessage()); } }
        @JavascriptInterface public String notify(String title, String msg) {
            if (!Notif.enabled(RuntimeService.this)) return Http.error("P001", "Notifications are turned off for Flow.", "Open Settings → Permissions and allow notifications.");
            try { Notif.post(RuntimeService.this, title, msg); return ok(); } catch (Exception e) { return fail("B004", "Could not post the notification: " + e.getMessage()); }
        }
        @JavascriptInterface public String vibrate(final int ms) {
            try { Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE); if (v == null || !v.hasVibrator()) return fail("B005", "This phone has no vibrator."); v.vibrate(Math.max(1, Math.min(ms, 5000))); return ok(); } catch (Exception e) { return fail("B005", e.getMessage()); }
        }
        @JavascriptInterface public String toast(final String m) { ui.post(new Runnable() { public void run() { try { Toast.makeText(RuntimeService.this, m, Toast.LENGTH_LONG).show(); } catch (Throwable t) { /* ignore */ } } }); return ok(); }
        @JavascriptInterface public String clipboardGet() { return Http.error("C001", "Android only lets an app read the clipboard while it is on screen.", "Keep Flow open when running steps that read the clipboard."); }
        @JavascriptInterface public String clipboardSet(final String t) {
            ui.post(new Runnable() { public void run() { try { ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Flow", t)); } catch (Throwable x) { /* ignore */ } } }); return ok();
        }
        @JavascriptInterface public String openUrl(final String u) {
            try {
                Uri uri = Uri.parse(u); String sch = uri.getScheme();
                if (sch == null || !(sch.equals("http") || sch.equals("https") || sch.equals("mailto") || sch.equals("sms") || sch.equals("smsto") || sch.equals("tel"))) return fail("B007", "That kind of link cannot be opened.");
                Intent i = new Intent(Intent.ACTION_VIEW, uri); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); startActivity(i); return ok();
            } catch (Exception e) { return fail("B007", "Could not open the link while the screen is closed: " + e.getMessage()); }
        }
        @JavascriptInterface public String secretList() { try { JSONObject o = new JSONObject(); o.put("ok", true); o.put("names", new JSONArray(secrets.names())); return o.toString(); } catch (Exception e) { return fail("K001", e.getMessage()); } }
        @JavascriptInterface public String secretSet(String n, String v) { try { secrets.set(n, v); return ok(); } catch (Exception e) { return fail("K002", e.getMessage()); } }
        @JavascriptInterface public String secretDelete(String n) { secrets.delete(n); return ok(); }
        @JavascriptInterface public String keepAlive(boolean on) { prefs.edit().putBoolean("keepAlive", on).apply(); return ok(); }
        @JavascriptInterface public String setWakeLock(boolean on) { prefs.edit().putBoolean("wakeLock", on).apply(); return ok(); }
        @JavascriptInterface public String runtimeSet(String json) { return BgRuntime.set(RuntimeService.this, json); }
        @JavascriptInterface public String runtimeInfo() { return BgRuntime.info(RuntimeService.this); }
        @JavascriptInterface public String runtimeLog(String src, String text) { BgRuntime.log(RuntimeService.this, src, text); return ok(); }
        @JavascriptInterface public String runtimeReady() { return ok(); }
        @JavascriptInterface public String runtimeIdle() { if (!persistentNow) ui.post(new Runnable() { public void run() { BgRuntime.log(RuntimeService.this, "engine", "Idle: stopping the background engine"); shutdown(); } }); return ok(); }
        @JavascriptInterface public String runtimeTest(int s) { return BgRuntime.test(RuntimeService.this, s); }
        @JavascriptInterface public String runtimeCancel() { BgRuntime.cancel(RuntimeService.this); return ok(); }
        @JavascriptInterface public void pickDocument(String id, String kind) { }
        @JavascriptInterface public String exactAlarmSettings() { return needsScreen("This page"); }
        @JavascriptInterface public String autostartInfo() { return Autostart.info(RuntimeService.this); }
        @JavascriptInterface public String autostartOpen(String k) { return needsScreen("This page"); }
        @JavascriptInterface public String openBatterySettings() { return needsScreen("This page"); }
        @JavascriptInterface public String openNotificationSettings() { return needsScreen("This page"); }
        @JavascriptInterface public String openListenerSettings() { return needsScreen("This page"); }
        @JavascriptInterface public String requestNotifications() { return needsScreen("Asking for notification permission"); }
        @JavascriptInterface public String requestSms() { return needsScreen("Asking for SMS permission"); }
        @JavascriptInterface public String askPermissions(String csv) { return needsScreen("Asking for permissions"); }
        @JavascriptInterface public void setBars(String c, boolean l) { /* no screen */ }
        @JavascriptInterface public void saveFile(String id, String n, String m, String c) { sendResult(id, needsScreen("Saving a file")); }
        @JavascriptInterface public void pickFile(String id) { sendResult(id, needsScreen("Picking a file")); }
        @JavascriptInterface public void quit() { /* nothing to close */ }
        @JavascriptInterface public void httpStart(final String id, final String reqJson) {
            final Http.Call call = new Http.Call(); synchronized (calls) { calls.put(id, call); }
            new Thread(new Runnable() { public void run() {
                String out; try { out = Http.request(new JSONObject(reqJson), secrets, call); } catch (Exception e) { out = Http.error("HREQ", "Bad request: " + e.getMessage(), null); }
                synchronized (calls) { calls.remove(id); } sendResult(id, out); } }, "flow-http").start();
        }
        @JavascriptInterface public void httpCancel(String id) { Http.Call c; synchronized (calls) { c = calls.remove(id); } if (c != null) c.cancel(); }
        @JavascriptInterface public void mailStart(final String id, final String reqJson) {
            new Thread(new Runnable() { public void run() { String out; try { out = Mail.request(new JSONObject(reqJson), secrets, RuntimeService.this); } catch (Throwable e) { out = Http.error("M000", "Mail request failed: " + e.getMessage(), null); } sendResult(id, out); } }, "flow-mail").start();
        }
        @JavascriptInterface public void shellStart(final String id, final String reqJson) {
            new Thread(new Runnable() { public void run() { String out; try { out = Shell.request(new JSONObject(reqJson)); } catch (Throwable e) { out = Http.error("S004", "Shell error: " + e.getMessage(), null); } sendResult(id, out); } }, "flow-shell").start();
        }
        @JavascriptInterface public void smtpStart(final String id, final String reqJson) {
            new Thread(new Runnable() { public void run() { String out; try { out = Smtp.request(new JSONObject(reqJson), secrets, RuntimeService.this); } catch (Throwable e) { out = Http.error("E_NET", "Email failed: " + e.getMessage(), null); } sendResult(id, out); } }, "flow-smtp").start();
        }
        @JavascriptInterface public void deviceStart(final String id, final String reqJson) {
            new Thread(new Runnable() { public void run() { String out; try { out = Device.request(new JSONObject(reqJson)); } catch (Throwable e) { out = Http.error("D003", "Device error: " + e.getMessage(), null); } sendResult(id, out); } }, "flow-device").start();
        }
        @JavascriptInterface public void termuxStart(final String id, final String reqJson) {
            try { JSONObject r = new JSONObject(reqJson); TermuxResult.run(RuntimeService.this, id, r.getString("command"), r.optString("workdir", "")); }
            catch (Throwable e) { sendResult(id, Http.error("T004", "Could not reach Termux: " + e.getMessage(), "Is Termux installed?")); }
        }
        @JavascriptInterface public String watch(String kind, boolean on, String paramsJson) {
            try { if (sysWatch != null) sysWatch.watch(kind, on, paramsJson == null || paramsJson.length() == 0 ? null : new JSONObject(paramsJson)); return ok(); } catch (Exception e) { return fail("B002", e.getMessage()); }
        }
        @JavascriptInterface public String webhookStart(int port, boolean all) {
            try {
                if (hook == null) hook = new WebhookServer(new WebhookServer.Sink() { public void deliver(JSONObject ev) { evalJs("window.__flowNative&&window.__flowNative.event(" + JSONObject.quote(ev.toString()) + ")"); } }, prefs.getString("hookToken", ""), prefs.getString("mcpToken", ""));
                hook.start(port, all); return webhookInfo();
            } catch (java.net.BindException e) { return fail("W001", "Port " + port + " is already in use."); } catch (Exception e) { return fail("W002", "Could not start the server: " + e.getMessage()); }
        }
        @JavascriptInterface public String webhookStop() { if (hook != null) hook.stop(); return ok(); }
        @JavascriptInterface public String webhookRespond(String id, int status, String type, String body) { if (hook != null) hook.respond(id, status, type, body); return ok(); }
        @JavascriptInterface public String webhookInfo() { try { JSONObject o = new JSONObject(); o.put("ok", true); o.put("running", hook != null && hook.running); o.put("port", hook == null ? 0 : hook.port()); o.put("token", prefs.getString("hookToken", "")); o.put("mcpToken", prefs.getString("mcpToken", "")); o.put("lan", ""); return o.toString(); } catch (Exception e) { return fail("B002", e.getMessage()); } }
        @JavascriptInterface public String webhookNewToken() { return needsScreen("Making a new token"); }
        @JavascriptInterface public String mcpNewToken() { return needsScreen("Making a new token"); }
    }
}

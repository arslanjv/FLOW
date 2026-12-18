package app.flow;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.database.Cursor;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Vibrator;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.Charset;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicReference;

public class MainActivity extends Activity {
    private static final int REQ_SAVE = 101, REQ_PICK = 102, REQ_PERM = 103, REQ_CHOOSER = 104, REQ_DOC = 105;
    private ValueCallback<Uri[]> chooserCb;
    private static final Charset UTF8 = Charset.forName("UTF-8");

    private WebView web;
    private Secrets secrets;
    private SharedPreferences prefs;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Map<String, Http.Call> calls = new HashMap<String, Http.Call>();
    private String pendingSaveId, pendingSaveContent, pendingPickId, pendingDocId, pendingDocKind;
    private BroadcastReceiver batteryReceiver, netReceiver;
    private int lastLevel = -1; private boolean lastCharging;
    private String lastNet = null;
    private boolean pageReady = false;
    static volatile MainActivity live;
    boolean engineReady() { return web != null && pageReady; }
    void sendWake(final String src) { ui.post(new Runnable() { public void run() { if (web != null && pageReady) web.evaluateJavascript("window.__flowNative&&window.__flowNative.wake&&window.__flowNative.wake(" + JSONObject.quote(src) + ")", null); } }); }
    private SystemWatch sysWatch; private WebhookServer hook;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        prefs = getSharedPreferences("flow_native", MODE_PRIVATE);
        secrets = new Secrets(this);
        int bg = prefs.getInt("bg", Color.parseColor("#0f1216"));
        Window w = getWindow();
        w.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        w.setStatusBarColor(bg); w.setNavigationBarColor(bg);
        w.getDecorView().setBackgroundColor(bg);
        applyBarIcons(prefs.getBoolean("light", false));

        web = new WebView(this);
        web.setBackgroundColor(bg);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        s.setMediaPlaybackRequiresUserGesture(true);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) { return true; } // the UI never navigates away
            @Override public void onPageFinished(WebView v, String url) { pageReady = true; startWatchers();
                final String pend = BgRuntime.prefs(MainActivity.this).getString("wakePending", null);
                if (pend != null) { BgRuntime.prefs(MainActivity.this).edit().remove("wakePending").apply(); ui.postDelayed(new Runnable() { public void run() { sendWake(pend); } }, 1500); } }
        });
        web.setWebChromeClient(new WebChromeClient() {
            // lets <input type="file"> open Android's file picker (used to import local model files)
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (chooserCb != null) chooserCb.onReceiveValue(null);
                chooserCb = cb;
                try { startActivityForResult(p.createIntent(), REQ_CHOOSER); }
                catch (Exception e) { chooserCb = null; cb.onReceiveValue(null); return false; }
                return true;
            }
        });
        live = this; RuntimeService.handOverToApp(); // only one engine runs: the screen takes over from the background one
        web.addJavascriptInterface(new Bridge(), "FlowBridge");
        setContentView(web);
        web.loadUrl("file:///android_asset/www/index.html");
        if (prefs.getBoolean("keepAlive", false)) startKeepAlive();
    }

    /* ---------- watchers that feed trigger events to JS ---------- */
    private final Events.Sink eventSink = new Events.Sink() { public void deliver(JSONObject o) {
        if ("asyncresult".equals(o.optString("type"))) { sendResult(o.optString("id"), o.optString("json")); return; }
        sendEvent(o); } };
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); handleIncoming(i); }
    /** "Share → Flow" from any app becomes a trigger event. */
    private void handleIncoming(final Intent i) {
        try {
            if (i == null) return;
            String act = i.getAction();
            if (!Intent.ACTION_SEND.equals(act) && !Intent.ACTION_SEND_MULTIPLE.equals(act)) return;
            final String t = i.getStringExtra(Intent.EXTRA_TEXT), sub = i.getStringExtra(Intent.EXTRA_SUBJECT), mime = i.getType();
            final java.util.ArrayList<android.net.Uri> uris = new java.util.ArrayList<android.net.Uri>();
            if (Intent.ACTION_SEND.equals(act)) { android.net.Uri u = (android.net.Uri) i.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null) uris.add(u); }
            else { java.util.ArrayList<android.net.Uri> l = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (l != null) uris.addAll(l); }
            if (t == null && uris.isEmpty()) return;
            i.setAction(Intent.ACTION_MAIN);
            new Thread(new Runnable() { public void run() {
                try {
                    JSONObject o = new JSONObject(); o.put("type", "share"); o.put("text", t == null ? "" : t); o.put("subject", sub == null ? "" : sub);
                    JSONArray files = new JSONArray();
                    for (int k = 0; k < uris.size() && k < 10; k++) {
                        android.net.Uri u = uris.get(k); String name = null;
                        try (android.database.Cursor c = getContentResolver().query(u, new String[] { android.provider.OpenableColumns.DISPLAY_NAME }, null, null, null)) { if (c != null && c.moveToFirst()) name = c.getString(0); } catch (Exception e) { /* ignore */ }
                        if (name == null || name.length() == 0) { name = u.getLastPathSegment(); if (name == null) name = "shared-file"; }
                        name = name.replace('/', '_').replace('\\', '_');
                        JSONObject fo = new JSONObject().put("name", name).put("mime", mime == null ? "" : mime);
                        try (java.io.InputStream in = getContentResolver().openInputStream(u)) {
                            byte[] data = Storage.readAll(in, 32L * 1024 * 1024);
                            JSONObject w = Storage.write(MainActivity.this, new JSONObject().put("where", "flow").put("path", "inbox/" + name).put("exists", "number"), data, false);
                            fo.put("path", w.optString("path")).put("where", "flow").put("bytes", data.length);
                        } catch (Throwable e) { fo.put("error", "Could not copy this file: " + e.getMessage()); }
                        files.put(fo);
                    }
                    o.put("files", files);
                    if (files.length() > 0) { JSONObject f0 = files.getJSONObject(0); o.put("file", f0.optString("path")); o.put("fileName", f0.optString("name")); o.put("mime", f0.optString("mime")); o.put("where", "flow"); }
                    Events.emit(o);
                } catch (Exception e) { /* ignore */ }
            } }).start();
        } catch (Exception e) { /* ignore */ }
    }
    private String hookToken() {
        String t = prefs.getString("hookToken", "");
        if (t.length() == 0) { t = newToken(); prefs.edit().putString("hookToken", t).apply(); }
        return t;
    }
    private String mcpToken() {
        String t = prefs.getString("mcpToken", "");
        if (t.length() == 0) { t = newToken(); prefs.edit().putString("mcpToken", t).apply(); }
        return t;
    }
    private static String newToken() {
        String abc = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"; java.security.SecureRandom r = new java.security.SecureRandom(); StringBuilder sb = new StringBuilder();
        for (int k = 0; k < 28; k++) sb.append(abc.charAt(r.nextInt(abc.length())));
        return sb.toString();
    }
    private String lanAddress() {
        try { for (java.util.Enumeration<java.net.NetworkInterface> e = java.net.NetworkInterface.getNetworkInterfaces(); e.hasMoreElements();) { java.net.NetworkInterface n = e.nextElement();
            for (java.util.Enumeration<java.net.InetAddress> a = n.getInetAddresses(); a.hasMoreElements();) { java.net.InetAddress x = a.nextElement(); if (!x.isLoopbackAddress() && x instanceof java.net.Inet4Address) return x.getHostAddress(); } } } catch (Exception e) { /* ignore */ }
        return "";
    }
    private void startWatchers() {
        Device.init(this);
        if (sysWatch == null) { sysWatch = new SystemWatch(this); sysWatch.startSystem(); }
        handleIncoming(getIntent());
        Events.attach(eventSink);
        if (batteryReceiver != null) return;
        batteryReceiver = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent i) { emitBattery(i); }
        };
        Intent sticky = registerReceiver(batteryReceiver, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (sticky != null) emitBattery(sticky);
        netReceiver = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent i) { checkNet(); }
        };
        registerReceiver(netReceiver, new IntentFilter(ConnectivityManager.CONNECTIVITY_ACTION));
        ui.post(poll);
    }
    private final Runnable poll = new Runnable() { @Override public void run() { checkNet(); ui.postDelayed(this, 5000); } };

    private void emitBattery(Intent i) {
        int level = batteryLevel(i); boolean ch = charging(i);
        if (level == lastLevel && ch == lastCharging) return;
        lastLevel = level; lastCharging = ch;
        try { JSONObject o = new JSONObject(); o.put("type", "battery"); o.put("level", level); o.put("charging", ch); sendEvent(o); } catch (Exception e) { /* ignore */ }
    }
    private void checkNet() {
        String t = netType();
        if (t.equals(lastNet)) return;
        lastNet = t;
        try { JSONObject o = new JSONObject(); o.put("type", "network"); o.put("online", !"none".equals(t)); o.put("netType", t); sendEvent(o); } catch (Exception e) { /* ignore */ }
    }
    private void sendEvent(JSONObject o) {
        final String js = "window.__flowNative&&window.__flowNative.event(" + JSONObject.quote(o.toString()) + ")";
        ui.post(new Runnable() { @Override public void run() { if (web != null && pageReady) web.evaluateJavascript(js, null); } });
    }
    private void sendResult(final String id, final String json) {
        final String js = "window.__flowNative&&window.__flowNative.result(" + JSONObject.quote(id) + "," + JSONObject.quote(json) + ")";
        ui.post(new Runnable() { @Override public void run() { if (web != null) web.evaluateJavascript(js, null); } });
    }

    private int batteryLevel(Intent i) {
        int l = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), sc = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
        return l < 0 ? -1 : Math.round(l * 100f / sc);
    }
    private boolean charging(Intent i) {
        int st = i.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
        return st == BatteryManager.BATTERY_STATUS_CHARGING || st == BatteryManager.BATTERY_STATUS_FULL || i.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) > 0;
    }
    @SuppressWarnings("deprecation")
    private String netType() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
            NetworkInfo ni = cm.getActiveNetworkInfo();
            if (ni == null || !ni.isConnected()) return "none";
            switch (ni.getType()) {
                case ConnectivityManager.TYPE_WIFI: return "wifi";
                case ConnectivityManager.TYPE_MOBILE: return "cellular";
                case 9: return "ethernet";
                default: return "other";
            }
        } catch (Exception e) { return "none"; }
    }

    private void applyBarIcons(boolean lightBackground) {
        if (Build.VERSION.SDK_INT >= 23) {
            int f = lightBackground ? (View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | (Build.VERSION.SDK_INT >= 26 ? 0x10 : 0)) : 0;
            getWindow().getDecorView().setSystemUiVisibility(f);
        }
    }

    private void startKeepAlive() {
        Intent i = new Intent(this, RuntimeService.class);
        try {
            if (Build.VERSION.SDK_INT >= 26) Context.class.getMethod("startForegroundService", Intent.class).invoke(this, i);
            else startService(i);
        } catch (Throwable t) { /* surfaced through keepAlive() result */ }
    }

    /* ---------- lifecycle ---------- */
    @Override public void onBackPressed() {
        if (web == null) { moveTaskToBack(true); return; }
        web.evaluateJavascript("(window.__flowBack?window.__flowBack():false)", new ValueCallback<String>() {
            @Override public void onReceiveValue(String v) { if (!"true".equals(v)) moveTaskToBack(true); }
        });
    }
    @Override protected void onResume() {
        super.onResume();
        if (web != null && pageReady) web.evaluateJavascript("window.__flowResume&&window.__flowResume()", null);
    }
    @Override protected void onDestroy() {
        if (live == this) live = null;
        if (hook != null) hook.stop(); if (sysWatch != null) sysWatch.stopAll();
        Events.detach(eventSink);
        ui.removeCallbacks(poll);
        try { if (batteryReceiver != null) unregisterReceiver(batteryReceiver); } catch (Exception e) { /* ignore */ }
        try { if (netReceiver != null) unregisterReceiver(netReceiver); } catch (Exception e) { /* ignore */ }
        for (Http.Call c : calls.values()) c.cancel();
        if (web != null) { web.removeJavascriptInterface("FlowBridge"); web.destroy(); }
        super.onDestroy();
        RuntimeService.takeOverFromApp(getApplicationContext());
    }
    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && web != null && pageReady) web.evaluateJavascript("window.__flowResume&&window.__flowResume()", null);
    }
    @Override public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        if (req == REQ_PERM && res != null && res.length > 0 && res[0] != android.content.pm.PackageManager.PERMISSION_GRANTED) prefs.edit().putInt("notifDenied", prefs.getInt("notifDenied", 0) + 1).apply();
        else if (req == REQ_PERM && res != null && res.length > 0) prefs.edit().putInt("notifDenied", 0).apply();
        if (web != null && pageReady) web.evaluateJavascript("window.__flowResume&&window.__flowResume()", null);
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_CHOOSER) {
            if (chooserCb != null) { chooserCb.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data)); chooserCb = null; }
            return;
        }
        if (req == REQ_DOC && pendingDocId != null) {
            final String id = pendingDocId, kind = pendingDocKind; pendingDocId = null; pendingDocKind = null;
            if (res != RESULT_OK || data == null || data.getData() == null) { sendResult(id, "{\"ok\":true,\"picked\":false}"); return; }
            try {
                Uri uri = data.getData(); ContentResolver cr = getContentResolver();
                try { cr.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); }
                catch (Exception e) { try { cr.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Exception e2) { /* not persistable; fine for this run */ } }
                String name = Storage.label(uri);
                if (!"folder".equals(kind)) { Cursor c = cr.query(uri, null, null, null, null); if (c != null) { if (c.moveToFirst()) { int ix = c.getColumnIndex(OpenableColumns.DISPLAY_NAME); if (ix >= 0) name = c.getString(ix); } c.close(); } }
                JSONObject o = new JSONObject(); o.put("ok", true); o.put("picked", true); o.put("uri", uri.toString()); o.put("name", name);
                sendResult(id, o.toString());
            } catch (Exception e) { sendResult(id, Http.error("F005", "Could not use that choice: " + e.getMessage(), null)); }
            return;
        }
        if (req == REQ_SAVE && pendingSaveId != null) {
            final String id = pendingSaveId, content = pendingSaveContent; pendingSaveId = null; pendingSaveContent = null;
            if (res != RESULT_OK || data == null || data.getData() == null) { sendResult(id, "{\"ok\":true,\"saved\":false}"); return; }
            try {
                OutputStream os = getContentResolver().openOutputStream(data.getData());
                os.write(content.getBytes(UTF8)); os.close();
                sendResult(id, "{\"ok\":true,\"saved\":true}");
            } catch (Exception e) { sendResult(id, Http.error("F001", "Could not write the file: " + e.getMessage(), null)); }
        } else if (req == REQ_PICK && pendingPickId != null) {
            final String id = pendingPickId; pendingPickId = null;
            if (res != RESULT_OK || data == null || data.getData() == null) { sendResult(id, "{\"ok\":true,\"picked\":false}"); return; }
            try {
                Uri uri = data.getData(); ContentResolver cr = getContentResolver();
                String name = "file";
                Cursor c = cr.query(uri, null, null, null, null);
                if (c != null) { if (c.moveToFirst()) { int ix = c.getColumnIndex(OpenableColumns.DISPLAY_NAME); if (ix >= 0) name = c.getString(ix); } c.close(); }
                InputStream in = cr.openInputStream(uri);
                ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] buf = new byte[8192]; int n;
                while ((n = in.read(buf)) > 0) { if (out.size() + n > 4 * 1024 * 1024) throw new Exception("The file is larger than 4 MB."); out.write(buf, 0, n); }
                in.close();
                JSONObject o = new JSONObject(); o.put("ok", true); o.put("picked", true); o.put("name", name); o.put("content", new String(out.toByteArray(), UTF8));
                sendResult(id, o.toString());
            } catch (Exception e) { sendResult(id, Http.error("F002", "Could not read the file: " + e.getMessage(), null)); }
        }
    }

    /* ---------- JS bridge (runs on a background thread) ---------- */
    private <T> T onUi(final Callable<T> job) throws Exception {
        if (Looper.myLooper() == Looper.getMainLooper()) return job.call();
        final AtomicReference<T> out = new AtomicReference<T>(); final AtomicReference<Exception> err = new AtomicReference<Exception>();
        final CountDownLatch l = new CountDownLatch(1);
        ui.post(new Runnable() { @Override public void run() { try { out.set(job.call()); } catch (Exception e) { err.set(e); } l.countDown(); } });
        l.await();
        if (err.get() != null) throw err.get();
        return out.get();
    }
    private static String ok() { return "{\"ok\":true}"; }
    private static String fail(String code, String msg) { return Http.error(code, msg, null); }

    private final class Bridge {
        @JavascriptInterface public String battery() {
            Intent i = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            if (i == null) return fail("B001", "The phone did not report a battery level.");
            try { JSONObject o = new JSONObject(); o.put("ok", true); o.put("level", batteryLevel(i)); o.put("charging", charging(i)); return o.toString(); } catch (Exception e) { return fail("B002", e.getMessage()); }
        }
        @JavascriptInterface public String autostartInfo() { return Autostart.info(MainActivity.this); }
        @JavascriptInterface public String autostartOpen(String kind) { return Autostart.open(MainActivity.this, kind); }
        @JavascriptInterface public String runtimeSet(String json) { return BgRuntime.set(MainActivity.this, json); }
        @JavascriptInterface public String runtimeInfo() { return BgRuntime.info(MainActivity.this); }
        @JavascriptInterface public String runtimeLog(String src, String text) { BgRuntime.log(MainActivity.this, src, text); return ok(); }
        @JavascriptInterface public String runtimeReady() { return ok(); }
        @JavascriptInterface public String runtimeIdle() { return ok(); }
        @JavascriptInterface public String runtimeTest(int s) { return BgRuntime.test(MainActivity.this, s); }
        @JavascriptInterface public String runtimeCancel() { BgRuntime.cancel(MainActivity.this); return ok(); }
        @JavascriptInterface public String exactAlarmSettings() { return BgRuntime.openExactSettings(MainActivity.this); }
        @JavascriptInterface public String telemetry() { return Telemetry.sample(MainActivity.this); }
        @JavascriptInterface public String network() {
            String t = netType();
            try { JSONObject o = new JSONObject(); o.put("ok", true); o.put("online", !"none".equals(t)); o.put("type", t); return o.toString(); } catch (Exception e) { return fail("B002", e.getMessage()); }
        }
        @JavascriptInterface public String info() {
            try {
                PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                JSONObject o = new JSONObject(); o.put("ok", true); o.put("sdk", Build.VERSION.SDK_INT); o.put("model", Build.MANUFACTURER + " " + Build.MODEL); o.put("versionName", pi.versionName);
                return o.toString();
            } catch (Exception e) { return fail("B002", e.getMessage()); }
        }
        @JavascriptInterface public String notificationsEnabled() {
            try { JSONObject o = new JSONObject(); o.put("ok", true); o.put("enabled", Notif.enabled(MainActivity.this)); return o.toString(); } catch (Exception e) { return fail("B002", e.getMessage()); }
        }
        @JavascriptInterface public String requestNotifications() {
            try {
                onUi(new Callable<Object>() { public Object call() {
                    Notif.ensureChannel(MainActivity.this, Notif.CH_RUNS, "Workflow notifications", 3);
                    if (Build.VERSION.SDK_INT >= 33) { try { requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ_PERM); } catch (Throwable t) { /* ignore */ } }
                    return null; } });
                return ok();
            } catch (Exception e) { return fail("B002", e.getMessage()); }
        }
        @JavascriptInterface public String openNotificationSettings() {
            try {
                final boolean channel = Notif.appEnabled(MainActivity.this) && Notif.channelBlocked(MainActivity.this);
                onUi(new Callable<Object>() { public Object call() {
                    Intent i = new Intent(channel ? "android.settings.CHANNEL_NOTIFICATION_SETTINGS" : "android.settings.APP_NOTIFICATION_SETTINGS");
                    i.putExtra("android.provider.extra.APP_PACKAGE", getPackageName());
                    if (channel) i.putExtra("android.provider.extra.CHANNEL_ID", Notif.CH_RUNS);
                    startActivity(i); return null; } });
                return ok();
            } catch (Exception e) { return fail("B003", "Could not open settings: " + e.getMessage()); }
        }
        @JavascriptInterface public String notify(String title, String msg) {
            if (!Notif.enabled(MainActivity.this)) return Http.error("P001", "Notifications are turned off for Flow.", "Open Settings → Permissions and allow notifications.");
            try { Notif.post(MainActivity.this, title, msg); return ok(); } catch (Exception e) { return fail("B004", "Could not post the notification: " + e.getMessage()); }
        }
        @JavascriptInterface public String vibrate(final int ms) {
            try {
                onUi(new Callable<Object>() { public Object call() { Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE); if (v == null || !v.hasVibrator()) throw new IllegalStateException("This phone has no vibrator."); v.vibrate(ms); return null; } });
                return ok();
            } catch (Exception e) { return fail("B005", e.getMessage()); }
        }
        @JavascriptInterface public String toast(final String m) {
            try { onUi(new Callable<Object>() { public Object call() { Toast.makeText(MainActivity.this, m, Toast.LENGTH_LONG).show(); return null; } }); return ok(); } catch (Exception e) { return fail("B006", e.getMessage()); }
        }
        @JavascriptInterface public String clipboardGet() {
            try {
                return onUi(new Callable<String>() { public String call() throws Exception {
                    ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    ClipData d = cm.getPrimaryClip();
                    if (d == null || d.getItemCount() == 0) {
                        if (!hasWindowFocus()) return Http.error("C001", "Android only lets an app read the clipboard while it is on screen.", "Keep Flow open when running steps that read the clipboard.");
                        JSONObject o = new JSONObject(); o.put("ok", true); o.put("text", ""); return o.toString();
                    }
                    CharSequence t = d.getItemAt(0).coerceToText(MainActivity.this);
                    JSONObject o = new JSONObject(); o.put("ok", true); o.put("text", t == null ? "" : t.toString()); return o.toString(); } });
            } catch (Exception e) { return fail("C002", e.getMessage()); }
        }
        @JavascriptInterface public String clipboardSet(final String t) {
            try { onUi(new Callable<Object>() { public Object call() { ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Flow", t)); return null; } }); return ok(); } catch (Exception e) { return fail("C003", e.getMessage()); }
        }
        @JavascriptInterface public String openUrl(final String u) {
            try {
                onUi(new Callable<Object>() { public Object call() {
                    Uri uri = Uri.parse(u);
                    String sch = uri.getScheme();
                    if (sch == null || !(sch.equals("http") || sch.equals("https") || sch.equals("mailto") || sch.equals("sms") || sch.equals("smsto") || sch.equals("tel"))) throw new IllegalArgumentException("That kind of link cannot be opened.");
                    Intent i = new Intent(Intent.ACTION_VIEW, uri); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); startActivity(i); return null; } });
                return ok();
            } catch (Exception e) { return fail("B007", "Could not open the link: " + e.getMessage()); }
        }
        @JavascriptInterface public String secretList() {
            try { JSONObject o = new JSONObject(); o.put("ok", true); o.put("names", new JSONArray(secrets.names())); return o.toString(); } catch (Exception e) { return fail("K001", e.getMessage()); }
        }
        @JavascriptInterface public String secretSet(String name, String value) {
            try { secrets.set(name, value); return ok(); } catch (Exception e) { return fail("K002", "Could not store the secret: " + e.getMessage()); }
        }
        @JavascriptInterface public String secretDelete(String name) { secrets.delete(name); return ok(); }
        @JavascriptInterface public String keepAlive(boolean on) {
            try {
                prefs.edit().putBoolean("keepAlive", on).apply();
                if (on) onUi(new Callable<Object>() { public Object call() { startKeepAlive(); return null; } });
                else stopService(new Intent(MainActivity.this, RuntimeService.class));
                return ok();
            } catch (Exception e) { return fail("B008", e.getMessage()); }
        }
        @JavascriptInterface public String setWakeLock(boolean on) {
            try {
                prefs.edit().putBoolean("wakeLock", on).apply();
                if (prefs.getBoolean("keepAlive", false)) onUi(new Callable<Object>() { public Object call() { startKeepAlive(); return null; } });
                return ok();
            } catch (Exception e) { return fail("B008", e.getMessage()); }
        }
        @JavascriptInterface public String openBatterySettings() {
            try {
                onUi(new Callable<Object>() { public Object call() { startActivity(new Intent("android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS")); return null; } });
                return ok();
            } catch (Exception e) { return fail("B003", "Could not open the battery settings: " + e.getMessage()); }
        }
        @JavascriptInterface public String permissions() { return Perms.json(MainActivity.this, prefs); }
        @JavascriptInterface public void setBars(final String color, final boolean lightIcons) {
            ui.post(new Runnable() { @Override public void run() {
                try {
                    int c = Color.parseColor(color);
                    getWindow().setStatusBarColor(c); getWindow().setNavigationBarColor(c); getWindow().getDecorView().setBackgroundColor(c);
                    applyBarIcons(lightIcons);
                    prefs.edit().putInt("bg", c).putBoolean("light", lightIcons).apply();
                } catch (Exception e) { /* ignore */ }
            } });
        }
        @JavascriptInterface public void httpStart(final String id, final String reqJson) {
            final Http.Call call = new Http.Call();
            synchronized (calls) { calls.put(id, call); }
            new Thread(new Runnable() { @Override public void run() {
                String out;
                try { out = Http.request(new JSONObject(reqJson), secrets, call); } catch (Exception e) { out = Http.error("HREQ", "Bad request: " + e.getMessage(), null); }
                synchronized (calls) { calls.remove(id); }
                sendResult(id, out);
            } }, "flow-http").start();
        }
        @JavascriptInterface public void mailStart(final String id, final String reqJson) {
            new Thread(new Runnable() { @Override public void run() {
                String out;
                try { out = Mail.request(new JSONObject(reqJson), secrets, MainActivity.this); } catch (Throwable e) { out = Http.error("M000", "Mail request failed: " + e.getMessage(), null); }
                sendResult(id, out);
            } }, "flow-mail").start();
        }
        @JavascriptInterface public String openListenerSettings() {
            try {
                onUi(new Callable<Object>() { public Object call() {
                    Intent i = new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
                    startActivity(i); return null; } });
                return ok();
            } catch (Exception e) { return fail("B003", "Could not open settings: " + e.getMessage()); }
        }
        @JavascriptInterface public String requestSms() {
            try {
                onUi(new Callable<Object>() { public Object call() {
                    if (Build.VERSION.SDK_INT >= 23) { try { requestPermissions(new String[]{"android.permission.RECEIVE_SMS"}, REQ_PERM + 1); } catch (Throwable t) { /* ignore */ } }
                    return null; } });
                return ok();
            } catch (Exception e) { return fail("B002", e.getMessage()); }
        }
        @JavascriptInterface public void shellStart(final String id, final String reqJson) {
            new Thread(new Runnable() { @Override public void run() {
                String out; try { out = Shell.request(new JSONObject(reqJson)); } catch (Throwable e) { out = Http.error("S004", "Shell error: " + e.getMessage(), null); }
                sendResult(id, out);
            } }, "flow-shell").start();
        }
        @JavascriptInterface public void smtpStart(final String id, final String reqJson) {
            new Thread(new Runnable() { @Override public void run() {
                String out; try { out = Smtp.request(new JSONObject(reqJson), secrets, MainActivity.this); } catch (Throwable e) { out = Http.error("E_NET", "Email failed: " + e.getMessage(), null); }
                sendResult(id, out);
            } }, "flow-smtp").start();
        }
        @JavascriptInterface public void deviceStart(final String id, final String reqJson) {
            new Thread(new Runnable() { @Override public void run() {
                String out; try { out = Device.request(new JSONObject(reqJson)); } catch (Throwable e) { out = Http.error("D003", "Device error: " + e.getMessage(), null); }
                sendResult(id, out);
            } }, "flow-device").start();
        }
        @JavascriptInterface public void termuxStart(final String id, final String reqJson) {
            try {
                JSONObject r = new JSONObject(reqJson);
                TermuxResult.run(MainActivity.this, id, r.getString("command"), r.optString("workdir", ""));
            } catch (SecurityException e) { sendResult(id, Http.error("T001", "Flow is not allowed to run commands in Termux.", "In Android settings → Apps → Flow → Permissions, allow “Run commands in Termux”, and set allow-external-apps = true in ~/.termux/termux.properties."));
            } catch (Throwable e) { sendResult(id, Http.error("T004", "Could not reach Termux: " + e.getMessage(), "Is Termux installed?")); }
        }
        @JavascriptInterface public String watch(String kind, boolean on, String paramsJson) {
            try { if (sysWatch != null) sysWatch.watch(kind, on, paramsJson == null || paramsJson.length() == 0 ? null : new JSONObject(paramsJson)); return ok(); } catch (Exception e) { return fail("B002", e.getMessage()); }
        }
        @JavascriptInterface public String askPermissions(final String csv) {
            try {
                onUi(new Callable<Object>() { public Object call() {
                    if (Build.VERSION.SDK_INT >= 23) { try { MainActivity.this.requestPermissions(csv.split(","), REQ_PERM + 2); } catch (Throwable t) { /* ignore */ } }
                    return null; } });
                return ok();
            } catch (Exception e) { return fail("B002", e.getMessage()); }
        }
        @JavascriptInterface public String webhookStart(int port, boolean all) {
            try {
                if (hook == null) hook = new WebhookServer(new WebhookServer.Sink() { public void deliver(JSONObject ev) { sendEvent(ev); } }, hookToken(), mcpToken());
                hook.start(port, all);
                return webhookInfo();
            } catch (java.net.BindException e) { return fail("W001", "Port " + port + " is already in use. Pick another port in Settings → Connections.");
            } catch (Exception e) { return fail("W002", "Could not start the server: " + e.getMessage()); }
        }
        @JavascriptInterface public String webhookStop() { if (hook != null) hook.stop(); return ok(); }
        @JavascriptInterface public String webhookRespond(String id, int status, String type, String body) { if (hook != null) hook.respond(id, status, type, body); return ok(); }
        @JavascriptInterface public String webhookInfo() {
            try { JSONObject o = new JSONObject(); o.put("ok", true); o.put("running", hook != null && hook.running); o.put("port", hook == null ? 0 : hook.port()); o.put("token", hookToken()); o.put("mcpToken", mcpToken()); o.put("lan", lanAddress()); return o.toString(); }
            catch (Exception e) { return fail("B002", e.getMessage()); }
        }
        @JavascriptInterface public String webhookNewToken() {
            prefs.edit().putString("hookToken", newToken()).apply();
            if (hook != null) { hook.stop(); hook = null; }
            return webhookInfo();
        }
        @JavascriptInterface public String mcpNewToken() {
            prefs.edit().putString("mcpToken", newToken()).apply();
            if (hook != null) hook.mcpToken = mcpToken();
            return webhookInfo();
        }
        @JavascriptInterface public void httpCancel(String id) { Http.Call c; synchronized (calls) { c = calls.remove(id); } if (c != null) c.cancel(); }
        @JavascriptInterface public void saveFile(final String id, final String name, final String mime, final String content) {
            ui.post(new Runnable() { @Override public void run() {
                try {
                    pendingSaveId = id; pendingSaveContent = content;
                    Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT); i.addCategory(Intent.CATEGORY_OPENABLE); i.setType(mime); i.putExtra(Intent.EXTRA_TITLE, name);
                    startActivityForResult(i, REQ_SAVE);
                } catch (Exception e) { pendingSaveId = null; sendResult(id, Http.error("F003", "No file manager is available to save the file.", null)); }
            } });
        }
        @JavascriptInterface public void pickFile(final String id) {
            ui.post(new Runnable() { @Override public void run() {
                try {
                    pendingPickId = id;
                    Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT); i.addCategory(Intent.CATEGORY_OPENABLE); i.setType("*/*");
                    startActivityForResult(i, REQ_PICK);
                } catch (Exception e) { pendingPickId = null; sendResult(id, Http.error("F004", "No file manager is available to pick a file.", null)); }
            } });
        }
        @JavascriptInterface public void pickDocument(final String id, final String kind) {
            ui.post(new Runnable() { @Override public void run() {
                try {
                    pendingDocId = id; pendingDocKind = kind;
                    Intent i;
                    if ("folder".equals(kind)) { i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE); }
                    else { i = new Intent(Intent.ACTION_OPEN_DOCUMENT); i.addCategory(Intent.CATEGORY_OPENABLE); i.setType("image".equals(kind) ? "image/*" : "*/*"); }
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                    startActivityForResult(i, REQ_DOC);
                } catch (Exception e) { pendingDocId = null; sendResult(id, Http.error("F004", "No file manager is available.", null)); }
            } });
        }
        @JavascriptInterface public void quit() { ui.post(new Runnable() { public void run() { BgRuntime.cancel(MainActivity.this); stopService(new Intent(MainActivity.this, RuntimeService.class)); finishAndRemoveTask(); } }); }
    }
}

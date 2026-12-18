package app.flow;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.provider.Settings;

import org.json.JSONArray;
import org.json.JSONObject;

/** Android side of the background runtime: keeps the list of due times the page worked out, arms one exact alarm for the soonest,
 *  and decides who handles a wake-up (the visible app, a running background engine, or a fresh one). */
final class BgRuntime {
    private BgRuntime() {}
    static final String PREF = "flow_runtime";
    static final String ACTION_WAKE = "app.flow.WAKE";

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREF, Context.MODE_PRIVATE); }

    /* ---------- diagnostics ---------- */
    static synchronized void log(Context c, String src, String text) {
        try {
            SharedPreferences p = prefs(c);
            JSONArray old = new JSONArray(p.getString("log", "[]")); JSONArray nw = new JSONArray();
            nw.put(new JSONObject().put("t", System.currentTimeMillis()).put("src", src).put("text", text));
            for (int i = 0; i < old.length() && nw.length() < 20; i++) nw.put(old.get(i));
            p.edit().putString("log", nw.toString()).apply();
        } catch (Exception e) { /* diagnostics only */ }
    }

    /* ---------- the plan from the page ---------- */
    static String set(Context c, String json) {
        try {
            JSONObject o = new JSONObject(json);
            prefs(c).edit().putString("entries", o.optJSONArray("entries") == null ? "[]" : o.getJSONArray("entries").toString())
                    .putString("listen", o.optJSONArray("listen") == null ? "[]" : o.getJSONArray("listen").toString())
                    .putString("widgets", o.optJSONArray("widgets") == null ? "[]" : o.getJSONArray("widgets").toString())
                    .putString("widgetItems", o.optJSONArray("widgetItems") == null ? "[]" : o.getJSONArray("widgetItems").toString())
                    .putString("mode", o.optString("mode", "live")).putLong("planAt", System.currentTimeMillis()).apply();
            FlowWidget.refreshAll(c);
            arm(c);
            return "{\"ok\":true}";
        } catch (Exception e) { return Http.error("R001", "Bad runtime plan: " + e.getMessage(), null); }
    }

    static boolean wants(Context c, String type) {
        try {
            JSONArray a = new JSONArray(prefs(c).getString("listen", "[]"));
            for (int i = 0; i < a.length(); i++) if (type.equals(a.getString(i))) return true;
        } catch (Exception e) { /* none */ }
        return false;
    }

    static boolean exactAllowed(Context c) {
        if (Build.VERSION.SDK_INT < 31) return true;
        try { AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE); return (Boolean) AlarmManager.class.getMethod("canScheduleExactAlarms").invoke(am); }
        catch (Throwable t) { return true; }
    }

    /** True when some planned run is due within `ms` (or already overdue). Lets the live service skip waking the page every few seconds
     *  when nothing is scheduled; events (SMS, shake, webhook…) reach the page directly and do not depend on this. */
    static boolean dueWithin(Context c, long ms) {
        try {
            JSONArray a = new JSONArray(prefs(c).getString("entries", "[]")); long limit = System.currentTimeMillis() + ms;
            for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null && o.optLong("at", Long.MAX_VALUE) <= limit) return true; }
            return false;
        } catch (Throwable t) { return true; }
    }

    private static PendingIntent pi(Context c) {
        Intent i = new Intent(c, AlarmReceiver.class).setAction(ACTION_WAKE);
        int f = PendingIntent.FLAG_UPDATE_CURRENT; if (Build.VERSION.SDK_INT >= 23) f |= 0x04000000;
        return PendingIntent.getBroadcast(c, 7, i, f);
    }

    /** Arms one alarm for the soonest entry. Alarms the page has not replaced yet are kept across restarts (the list is stored). */
    static void arm(Context c) {
        try {
            AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
            long now = System.currentTimeMillis(), next = Long.MAX_VALUE;
            JSONArray a = new JSONArray(prefs(c).getString("entries", "[]"));
            for (int i = 0; i < a.length(); i++) { long at = a.getJSONObject(i).optLong("at", 0); if (at > 0 && at < next) next = at; }
            if (next == Long.MAX_VALUE) { am.cancel(pi(c)); prefs(c).edit().remove("armedAt").apply(); return; }
            if (next <= now + 2000) next = now + 3000;
            boolean exact = exactAllowed(c);
            if (Build.VERSION.SDK_INT >= 23) { if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pi(c)); else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pi(c)); }
            else am.set(AlarmManager.RTC_WAKEUP, next, pi(c));
            prefs(c).edit().putLong("armedAt", next).putBoolean("armedExact", exact).apply();
        } catch (Throwable t) { log(c, "alarm", "Could not arm the alarm: " + t.getMessage()); }
    }

    static void cancel(Context c) {
        try { ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).cancel(pi(c)); prefs(c).edit().remove("armedAt").apply(); } catch (Throwable t) { /* none */ }
    }

    /** A one-off alarm that only records that it fired, to prove wake-ups work on this phone. */
    static String test(Context c, int seconds) {
        try {
            AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
            Intent i = new Intent(c, AlarmReceiver.class).setAction(ACTION_WAKE).putExtra("test", true);
            int f = PendingIntent.FLAG_UPDATE_CURRENT; if (Build.VERSION.SDK_INT >= 23) f |= 0x04000000;
            PendingIntent p = PendingIntent.getBroadcast(c, 8, i, f);
            long at = System.currentTimeMillis() + Math.max(10, seconds) * 1000L;
            if (Build.VERSION.SDK_INT >= 23) { if (exactAllowed(c)) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p); else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p); } else am.set(AlarmManager.RTC_WAKEUP, at, p);
            log(c, "test", "Test alarm set for " + seconds + " s. Close Flow and lock the phone.");
            prefs(c).edit().putLong("testAt", at).apply();
            return "{\"ok\":true,\"at\":" + at + "}";
        } catch (Throwable t) { return Http.error("R002", "Could not set the test alarm: " + t.getMessage(), null); }
    }

    /* ---------- who handles a wake-up ---------- */
    private static android.os.PowerManager.WakeLock hold;
    /** Keeps the CPU awake while a wake-up is handed over and the run finishes. Without it the phone could fall asleep again the moment the alarm receiver returned. */
    static synchronized void hold(Context c, long ms) {
        try {
            if (hold == null) { hold = ((android.os.PowerManager) c.getApplicationContext().getSystemService(Context.POWER_SERVICE)).newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "flow:wake"); hold.setReferenceCounted(false); }
            hold.acquire(ms);
        } catch (Throwable t) { /* best effort */ }
    }
    static void wake(Context c, String src) {
        try {
            hold(c, 3 * 60 * 1000L);
            MainActivity a = MainActivity.live;
            if (a != null) {
                if (a.engineReady()) { a.sendWake(src); log(c, src, "Handled by the open app"); }
                else { prefs(c).edit().putString("wakePending", src).apply(); log(c, src, "App is still opening; it will catch up"); }
                return;
            }
            RuntimeService s = RuntimeService.inst;
            if (s != null && s.engineReady()) { s.sendWake(src); log(c, src, "Handled by the running background engine"); return; }
            Intent i = new Intent(c, RuntimeService.class).putExtra("src", src);
            if (Build.VERSION.SDK_INT >= 26) Context.class.getMethod("startForegroundService", Intent.class).invoke(c, i); else c.startService(i);
            log(c, src, "Started the background engine");
        } catch (Throwable t) {
            Throwable r = t.getCause() != null ? t.getCause() : t;
            log(c, src, "Android did not let Flow start in the background: " + r.getClass().getSimpleName() + ". Events are kept until Flow opens.");
        }
    }

    static String info(Context c) {
        try {
            SharedPreferences p = prefs(c); JSONObject o = new JSONObject(); o.put("ok", true);
            o.put("mode", p.getString("mode", "live"));
            o.put("exact", exactAllowed(c)); o.put("sdk", Build.VERSION.SDK_INT);
            o.put("armedAt", p.getLong("armedAt", 0)); o.put("armedExact", p.getBoolean("armedExact", false));
            o.put("entries", new JSONArray(p.getString("entries", "[]")));
            o.put("log", new JSONArray(p.getString("log", "[]")));
            o.put("planAt", p.getLong("planAt", 0)); o.put("testAt", p.getLong("testAt", 0));
            RuntimeService s = RuntimeService.inst;
            o.put("service", s != null); o.put("hosting", s != null && s.engineReady()); o.put("persistent", RuntimeService.persistent(c));
            o.put("activity", MainActivity.live != null);
            o.put("nativeLog", NativeLog.read());
            try {
                o.put("brand", Build.BRAND); o.put("model", Build.MODEL); o.put("release", Build.VERSION.RELEASE);
                android.os.PowerManager pm = (android.os.PowerManager) c.getSystemService(Context.POWER_SERVICE);
                if (Build.VERSION.SDK_INT >= 23) { o.put("ignoringBattery", pm.isIgnoringBatteryOptimizations(c.getPackageName())); o.put("deviceIdle", pm.isDeviceIdleMode()); o.put("powerSave", pm.isPowerSaveMode()); }
                if (Build.VERSION.SDK_INT >= 28) { Object um = c.getSystemService("usagestats"); if (um != null) o.put("standbyBucket", um.getClass().getMethod("getAppStandbyBucket").invoke(um)); }
                o.put("now", System.currentTimeMillis());
            } catch (Throwable t) { o.put("diagError", String.valueOf(t)); }
            return o.toString();
        } catch (Exception e) { return Http.error("R003", String.valueOf(e.getMessage()), null); }
    }

    static String openExactSettings(Context c) {
        try {
            Intent i = Build.VERSION.SDK_INT >= 31 ? new Intent("android.settings.REQUEST_SCHEDULE_EXACT_ALARM").setData(android.net.Uri.parse("package:" + c.getPackageName())) : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + c.getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); c.startActivity(i); return "{\"ok\":true}";
        } catch (Exception e) { return Http.error("R004", "Could not open that page: " + e.getMessage(), null); }
    }
}

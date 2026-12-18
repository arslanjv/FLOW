package app.flow;

import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.TrafficStats;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Debug;
import android.os.Environment;
import android.os.PowerManager;
import android.os.Process;
import android.os.StatFs;
import android.os.SystemClock;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.FileReader;

/** One cheap snapshot of what the app and the phone are using right now. Every field is optional: a value the phone will not give is simply left out. */
final class Telemetry {
    private Telemetry() {}

    static String sample(Context c) {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", true);
            o.put("t", System.currentTimeMillis());
            o.put("uptimeMs", SystemClock.elapsedRealtime());
            // This app's own process. The WebView draws and runs scripts in a separate renderer process that Android hides from apps,
            // so this is the app side only; the JS side adds its own load measure.
            o.put("cpuMs", Process.getElapsedCpuTime());
            try { Debug.MemoryInfo mi = new Debug.MemoryInfo(); Debug.getMemoryInfo(mi); o.put("appPssKb", mi.getTotalPss()); } catch (Exception e) { /* optional */ }
            Runtime rt = Runtime.getRuntime();
            o.put("heapUsedKb", (rt.totalMemory() - rt.freeMemory()) / 1024);
            o.put("heapMaxKb", rt.maxMemory() / 1024);
            o.put("threads", threads());
            try {
                ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
                ActivityManager.MemoryInfo m = new ActivityManager.MemoryInfo(); am.getMemoryInfo(m);
                o.put("ramFreeKb", m.availMem / 1024); o.put("ramTotalKb", m.totalMem / 1024); o.put("lowRam", m.lowMemory);
            } catch (Exception e) { /* optional */ }
            Intent b = c.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            if (b != null) {
                int lv = b.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), sc = b.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
                if (lv >= 0 && sc > 0) o.put("battery", Math.round(lv * 1000f / sc) / 10.0);
                int st = b.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                o.put("charging", st == BatteryManager.BATTERY_STATUS_CHARGING || st == BatteryManager.BATTERY_STATUS_FULL);
                int tp = b.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Integer.MIN_VALUE);
                if (tp != Integer.MIN_VALUE) o.put("tempC", tp / 10.0);
                int mv = b.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 0);
                if (mv > 0) o.put("voltageMv", mv);
            }
            try {
                if (Build.VERSION.SDK_INT >= 21) {
                    BatteryManager bm = (BatteryManager) c.getSystemService(Context.BATTERY_SERVICE);
                    int ua = bm.getIntProperty(2 /* BATTERY_PROPERTY_CURRENT_NOW */);
                    if (ua != Integer.MIN_VALUE && ua != 0) o.put("currentMa", Math.round(ua / 100.0) / 10.0); // sign differs between makers; the page shows the magnitude
                }
            } catch (Exception e) { /* optional */ }
            int uid = Process.myUid();
            long rx = TrafficStats.getUidRxBytes(uid), tx = TrafficStats.getUidTxBytes(uid);
            if (rx != TrafficStats.UNSUPPORTED) o.put("netRx", rx);
            if (tx != TrafficStats.UNSUPPORTED) o.put("netTx", tx);
            long drx = TrafficStats.getTotalRxBytes(), dtx = TrafficStats.getTotalTxBytes();
            if (drx != TrafficStats.UNSUPPORTED) o.put("devRx", drx);
            if (dtx != TrafficStats.UNSUPPORTED) o.put("devTx", dtx);
            try { StatFs s = new StatFs(Environment.getDataDirectory().getPath()); o.put("storeFreeKb", s.getAvailableBytes() / 1024); o.put("storeTotalKb", s.getTotalBytes() / 1024); } catch (Exception e) { /* optional */ }
            try { PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE); o.put("screenOn", pm.isScreenOn()); if (Build.VERSION.SDK_INT >= 23) o.put("idle", pm.isDeviceIdleMode()); } catch (Exception e) { /* optional */ }
            o.put("kaWakeMs", RuntimeService.wakeHeldMs());
        } catch (Exception e) {
            return Http.error("T001", String.valueOf(e.getMessage()), null);
        }
        return o.toString();
    }

    private static int threads() {
        try (BufferedReader r = new BufferedReader(new FileReader("/proc/self/status"))) {
            String l; while ((l = r.readLine()) != null) if (l.startsWith("Threads:")) return Integer.parseInt(l.substring(8).trim());
        } catch (Exception e) { /* fall through */ }
        return Thread.activeCount();
    }
}

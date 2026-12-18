package app.flow;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import org.json.JSONObject;

/** Opens the phone maker's own autostart / battery page. Android gives apps no way to switch these on, so this only gets the person to the right screen. */
final class Autostart {
    private Autostart() {}

    private static final String[][] KNOWN = {
        // brand match (lowercase manufacturer), package, class
        {"xiaomi", "com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"},
        {"redmi", "com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"},
        {"poco", "com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"},
        {"oppo", "com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"},
        {"oppo", "com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"},
        {"realme", "com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"},
        {"realme", "com.oplus.battery", "com.oplus.powermanager.fuelgaue.PowerUsageModelActivity"},
        {"vivo", "com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"},
        {"vivo", "com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"},
        {"iqoo", "com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"},
        {"huawei", "com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
        {"honor", "com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
        {"honor", "com.hihonor.systemmanager", "com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
        {"oneplus", "com.oneplus.security", "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity"},
        {"asus", "com.asus.mobilemanager", "com.asus.mobilemanager.autostart.AutoStartActivity"},
        {"asus", "com.asus.mobilemanager", "com.asus.mobilemanager.powersaver.PowerSaverSettings"},
        {"letv", "com.letv.android.letvsafe", "com.letv.android.letvsafe.AutobootManageActivity"},
        {"nokia", "com.evenwell.powersaving.g3", "com.evenwell.powersaving.g3.exception.PowerSaverExceptionActivity"},
        {"samsung", "com.samsung.android.lool", "com.samsung.android.sm.battery.ui.BatteryActivity"},
        {"samsung", "com.samsung.android.sm_cn", "com.samsung.android.sm.ui.battery.BatteryActivity"},
        {"tecno", "com.transsion.phonemaster", "com.cyin.himgr.autostart.AutoStartActivity"},
        {"infinix", "com.transsion.phonemaster", "com.cyin.himgr.autostart.AutoStartActivity"},
        {"itel", "com.transsion.phonemaster", "com.cyin.himgr.autostart.AutoStartActivity"},
    };

    private static Intent find(Context c) {
        String brand = (Build.MANUFACTURER + " " + Build.BRAND).toLowerCase();
        PackageManager pm = c.getPackageManager();
        for (String[] k : KNOWN) {
            if (!brand.contains(k[0])) continue;
            Intent i = new Intent().setComponent(new ComponentName(k[1], k[2])).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try { if (pm.resolveActivity(i, 0) != null) return i; } catch (Exception e) { /* try the next */ }
        }
        return null;
    }

    static String info(Context c) {
        try {
            JSONObject o = new JSONObject(); o.put("ok", true);
            String m = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER;
            o.put("brand", m.isEmpty() ? "" : Character.toUpperCase(m.charAt(0)) + m.substring(1));
            o.put("hasAutostart", find(c) != null);
            return o.toString();
        } catch (Exception e) { return Http.error("A001", String.valueOf(e.getMessage()), null); }
    }

    static String open(Context c, String kind) {
        try {
            Intent i = null; boolean fallback = false;
            if ("battery".equals(kind)) {
                if (Build.VERSION.SDK_INT >= 23) i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            } else {
                i = find(c);
            }
            if (i == null) {
                i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + c.getPackageName())); fallback = true;
            }
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try { c.startActivity(i); }
            catch (Exception e) {
                Intent d = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + c.getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                c.startActivity(d); fallback = true;
            }
            JSONObject o = new JSONObject(); o.put("ok", true); o.put("fallback", fallback); return o.toString();
        } catch (Exception e) { return Http.error("A002", "Could not open that page: " + e.getMessage(), null); }
    }
}

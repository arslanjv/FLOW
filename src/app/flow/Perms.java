package app.flow;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.provider.Settings;

import org.json.JSONObject;

/** What Android currently allows Flow to do. Shared by the visible app and the background engine. */
final class Perms {
    private Perms() {}
    static String json(Context c, SharedPreferences p) {
        try {

                JSONObject o = new JSONObject(); o.put("ok", true);
                o.put("notifications", Notif.enabled(c));
                o.put("listener", FlowNotificationListener.enabled(c));
                o.put("calls", Build.VERSION.SDK_INT < 23 || (c.checkSelfPermission("android.permission.READ_PHONE_STATE") == android.content.pm.PackageManager.PERMISSION_GRANTED));
                o.put("location", Build.VERSION.SDK_INT < 23 || c.checkSelfPermission("android.permission.ACCESS_FINE_LOCATION") == android.content.pm.PackageManager.PERMISSION_GRANTED);
                o.put("termux", Build.VERSION.SDK_INT < 23 || c.checkSelfPermission("com.termux.permission.RUN_COMMAND") == android.content.pm.PackageManager.PERMISSION_GRANTED);
                o.put("bluetooth", Build.VERSION.SDK_INT < 31 || c.checkSelfPermission("android.permission.BLUETOOTH_CONNECT") == android.content.pm.PackageManager.PERMISSION_GRANTED);
                o.put("sms", Build.VERSION.SDK_INT < 23 || c.checkSelfPermission("android.permission.RECEIVE_SMS") == android.content.pm.PackageManager.PERMISSION_GRANTED);
                o.put("backgroundLocation", Build.VERSION.SDK_INT < 29 || c.checkSelfPermission("android.permission.ACCESS_BACKGROUND_LOCATION") == android.content.pm.PackageManager.PERMISSION_GRANTED);
                o.put("sendSms", Build.VERSION.SDK_INT < 23 || c.checkSelfPermission("android.permission.SEND_SMS") == android.content.pm.PackageManager.PERMISSION_GRANTED);
                o.put("readSms", Build.VERSION.SDK_INT < 23 || c.checkSelfPermission("android.permission.READ_SMS") == android.content.pm.PackageManager.PERMISSION_GRANTED);
                o.put("contacts", Build.VERSION.SDK_INT < 23 || c.checkSelfPermission("android.permission.READ_CONTACTS") == android.content.pm.PackageManager.PERMISSION_GRANTED);
                o.put("calendar", Build.VERSION.SDK_INT < 23 || (c.checkSelfPermission("android.permission.READ_CALENDAR") == android.content.pm.PackageManager.PERMISSION_GRANTED && c.checkSelfPermission("android.permission.WRITE_CALENDAR") == android.content.pm.PackageManager.PERMISSION_GRANTED));
                o.put("phoneActions", Build.VERSION.SDK_INT < 23 || c.checkSelfPermission("android.permission.CALL_PHONE") == android.content.pm.PackageManager.PERMISSION_GRANTED);
                o.put("camera", Build.VERSION.SDK_INT < 23 || c.checkSelfPermission("android.permission.CAMERA") == android.content.pm.PackageManager.PERMISSION_GRANTED);
                o.put("mic", Build.VERSION.SDK_INT < 23 || c.checkSelfPermission("android.permission.RECORD_AUDIO") == android.content.pm.PackageManager.PERMISSION_GRANTED);
                o.put("shizuku", ShizukuLink.ready());
                o.put("usage", Device.usageGranted());
                o.put("overlay", Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(c));
                o.put("writeSettings", Build.VERSION.SDK_INT < 23 || Settings.System.canWrite(c));
                o.put("dnd", Build.VERSION.SDK_INT < 23 || ((android.app.NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).isNotificationPolicyAccessGranted());
                o.put("accessibility", FlowAccess.enabled(c));
                o.put("listenerLive", FlowNotificationListener.inst != null);
                o.put("notifAppEnabled", Notif.appEnabled(c));
                o.put("notifChannelBlocked", Notif.channelBlocked(c));
                /* Android 13+ shows its own prompt once or twice; after that only the settings page can help. */
                o.put("notifPromptable", Build.VERSION.SDK_INT >= 33 && p.getInt("notifDenied", 0) < 2 && !Notif.appEnabled(c)); o.put("keepAlive", p.getBoolean("keepAlive", false)); o.put("sdk", Build.VERSION.SDK_INT);
                o.put("wakeLock", p.getBoolean("wakeLock", false));
                android.os.PowerManager pm = (android.os.PowerManager) c.getSystemService(Context.POWER_SERVICE);
                o.put("batteryUnrestricted", Build.VERSION.SDK_INT < 23 || pm.isIgnoringBatteryOptimizations(c.getPackageName()));
                return o.toString();
            
        } catch (Exception e) { return Http.error("B002", String.valueOf(e.getMessage()), null); }
    }
}

package app.flow;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Bundle;
import android.os.Looper;
import org.json.JSONObject;

/** Phone-level events other than battery and network: screen, charger, headphones, Bluetooth, airplane mode, calls, shake, location,
 *  app installs. Cheap broadcasts are always on; shake, location and call watching only run while a workflow needs them. */
final class SystemWatch {
    private final Context ctx; private BroadcastReceiver sys, call; private SensorEventListener shake; private LocationListener loc;
    private boolean sysOn, wifiUp, usbUp; private String wifiName = "";
    private String lastCallState = "IDLE"; private boolean answered = false; private String callNumber = "";
    private long lastShake = 0, lastPeak = 0;

    SystemWatch(Context c) { ctx = c; }

    private void emit(String name, JSONObject extra) {
        try { JSONObject o = extra == null ? new JSONObject() : extra; o.put("type", "system"); o.put("name", name); Events.emit(o); } catch (Exception e) { /* ignore */ }
    }

    void startSystem() {
        if (sysOn) return; sysOn = true;
        IntentFilter f = new IntentFilter();
        for (String a : new String[]{Intent.ACTION_SCREEN_ON, Intent.ACTION_SCREEN_OFF, Intent.ACTION_USER_PRESENT, Intent.ACTION_POWER_CONNECTED, Intent.ACTION_POWER_DISCONNECTED,
                Intent.ACTION_HEADSET_PLUG, Intent.ACTION_AIRPLANE_MODE_CHANGED, Intent.ACTION_BATTERY_LOW, Intent.ACTION_BATTERY_OKAY, Intent.ACTION_TIMEZONE_CHANGED,
                "android.os.action.POWER_SAVE_MODE_CHANGED", "android.net.wifi.STATE_CHANGE", "android.app.action.INTERRUPTION_FILTER_CHANGED", "android.hardware.usb.action.USB_STATE", Intent.ACTION_LOCALE_CHANGED, Intent.ACTION_TIME_CHANGED, "android.bluetooth.device.action.ACL_CONNECTED", "android.bluetooth.device.action.ACL_DISCONNECTED"}) f.addAction(a);
        sys = new BroadcastReceiver() { public void onReceive(Context c, Intent i) { onSystem(i); } };
        ctx.registerReceiver(sys, f);
        IntentFilter pk = new IntentFilter(); pk.addAction(Intent.ACTION_PACKAGE_ADDED); pk.addAction(Intent.ACTION_PACKAGE_REMOVED); pk.addDataScheme("package");
        ctx.registerReceiver(new BroadcastReceiver() { public void onReceive(Context c, Intent i) {
            if (i.getBooleanExtra(Intent.EXTRA_REPLACING, false)) return;
            try { String pkg = i.getData() == null ? "" : i.getData().getSchemeSpecificPart(); JSONObject o = new JSONObject(); o.put("pkg", pkg);
                emit(Intent.ACTION_PACKAGE_ADDED.equals(i.getAction()) ? "app_installed" : "app_removed", o); } catch (Exception e) { /* ignore */ }
        } }, pk);
    }

    private void onSystem(Intent i) {
        String a = i.getAction(); if (a == null) return;
        try {
            if (a.equals(Intent.ACTION_SCREEN_ON)) emit("screen_on", null);
            else if (a.equals(Intent.ACTION_SCREEN_OFF)) emit("screen_off", null);
            else if (a.equals(Intent.ACTION_USER_PRESENT)) emit("unlocked", null);
            else if (a.equals(Intent.ACTION_POWER_CONNECTED)) emit("charger_connected", null);
            else if (a.equals(Intent.ACTION_POWER_DISCONNECTED)) emit("charger_disconnected", null);
            else if (a.equals(Intent.ACTION_HEADSET_PLUG)) emit(i.getIntExtra("state", 0) == 1 ? "headset_plugged" : "headset_unplugged", null);
            else if (a.equals(Intent.ACTION_AIRPLANE_MODE_CHANGED)) emit(i.getBooleanExtra("state", false) ? "airplane_on" : "airplane_off", null);
            else if (a.equals(Intent.ACTION_BATTERY_LOW)) emit("battery_low", null);
            else if (a.equals(Intent.ACTION_BATTERY_OKAY)) emit("battery_okay", null);
            else if (a.equals(Intent.ACTION_TIMEZONE_CHANGED)) emit("timezone_changed", null);
            else if (a.equals("android.os.action.POWER_SAVE_MODE_CHANGED")) { android.os.PowerManager pm = (android.os.PowerManager) ctx.getSystemService(Context.POWER_SERVICE); emit(pm.isPowerSaveMode() ? "power_save_on" : "power_save_off", null); }
            else if (a.equals("android.net.wifi.STATE_CHANGE")) {
                Object ni = i.getParcelableExtra("networkInfo"); boolean up = false;
                try { up = ni != null && (Boolean) ni.getClass().getMethod("isConnected").invoke(ni); } catch (Throwable t) { /* unknown */ }
                String ssid = "";
                if (up) { try { android.net.wifi.WifiManager wm = (android.net.wifi.WifiManager) ctx.getApplicationContext().getSystemService(Context.WIFI_SERVICE); ssid = String.valueOf(wm.getConnectionInfo().getSSID()).replace("\"", ""); if (ssid.equals("<unknown ssid>") || ssid.equals("null")) ssid = ""; } catch (Throwable t) { /* needs location on newer Android */ } }
                if (up == wifiUp && (!up || ssid.equals(wifiName))) return;
                if (!up && !wifiUp) return;
                String was = wifiName; boolean wasUp = wifiUp; wifiUp = up; wifiName = up ? ssid : "";
                JSONObject o = new JSONObject(); o.put("device", up ? ssid : was);
                if (wasUp && !up) emit("wifi_disconnected", o); else if (up) emit("wifi_connected", o);
            }
            else if (a.equals("android.app.action.INTERRUPTION_FILTER_CHANGED")) { android.app.NotificationManager nm = (android.app.NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE); emit(nm.getCurrentInterruptionFilter() > 1 ? "dnd_on" : "dnd_off", null); }
            else if (a.equals("android.hardware.usb.action.USB_STATE")) { boolean c = i.getBooleanExtra("connected", false); if (c == usbUp) return; usbUp = c; emit(c ? "usb_connected" : "usb_disconnected", null); }
            else if (a.equals(Intent.ACTION_LOCALE_CHANGED)) emit("locale_changed", null);
            else if (a.equals(Intent.ACTION_TIME_CHANGED)) emit("time_changed", null);
            else if (a.endsWith("ACL_CONNECTED") || a.endsWith("ACL_DISCONNECTED")) {
                JSONObject o = new JSONObject(); String dev = "";
                try { Object d = i.getParcelableExtra("android.bluetooth.device.extra.DEVICE"); if (d != null) { dev = String.valueOf(d.getClass().getMethod("getName").invoke(d)); } } catch (Throwable t) { /* needs Bluetooth permission on newer Android */ }
                o.put("device", dev == null || dev.equals("null") ? "" : dev);
                emit(a.endsWith("ACL_CONNECTED") ? "bluetooth_connected" : "bluetooth_disconnected", o);
            }
        } catch (Throwable t) { /* ignore */ }
    }

    void watch(String kind, boolean on, JSONObject p) {
        if ("shake".equals(kind)) { if (on) startShake(); else stopShake(); }
        else if ("location".equals(kind)) { if (on) startLocation(p == null ? 60 : p.optInt("everySeconds", 60)); else stopLocation(); }
        else if ("call".equals(kind)) { if (on) startCall(); else stopCall(); }
    }
    void stopAll() { stopShake(); stopLocation(); stopCall(); }

    /* ---- shake: two hard jolts within 900 ms ---- */
    private void startShake() {
        if (shake != null) return;
        SensorManager sm = (SensorManager) ctx.getSystemService(Context.SENSOR_SERVICE);
        Sensor s = sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER); if (s == null) return;
        shake = new SensorEventListener() {
            public void onAccuracyChanged(Sensor x, int a) {}
            public void onSensorChanged(SensorEvent e) {
                double g = Math.sqrt(e.values[0] * e.values[0] + e.values[1] * e.values[1] + e.values[2] * e.values[2]) / 9.81;
                long now = System.currentTimeMillis();
                if (g > 2.6) {
                    if (now - lastPeak > 120 && now - lastPeak < 900 && now - lastShake > 2500) { lastShake = now; emit("shake", null); }
                    if (now - lastPeak > 120) lastPeak = now;
                }
            }
        };
        sm.registerListener(shake, s, SensorManager.SENSOR_DELAY_GAME);
    }
    private void stopShake() { if (shake == null) return; ((SensorManager) ctx.getSystemService(Context.SENSOR_SERVICE)).unregisterListener(shake); shake = null; }

    /* ---- location: position fixes are sent to the page, which works out "entered / left" for each place ---- */
    private void startLocation(int everySeconds) {
        if (loc != null) return;
        try {
            final LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
            loc = new LocationListener() {
                public void onLocationChanged(Location l) { try { JSONObject o = new JSONObject(); o.put("type", "location"); o.put("lat", l.getLatitude()); o.put("lon", l.getLongitude()); o.put("accuracy", l.getAccuracy()); Events.emit(o); } catch (Exception e) { /* ignore */ } }
                public void onStatusChanged(String p, int s, Bundle b) {}
                public void onProviderEnabled(String p) {}
                public void onProviderDisabled(String p) {}
            };
            long ms = Math.max(15, everySeconds) * 1000L;
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, ms, 20, loc, Looper.getMainLooper());
            if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, ms, 20, loc, Looper.getMainLooper());
            Location last = null;
            try { last = lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER); } catch (Throwable t) { /* ignore */ }
            if (last != null) loc.onLocationChanged(last);
        } catch (SecurityException e) { loc = null; } catch (Throwable t) { loc = null; }
    }
    private void stopLocation() { if (loc == null) return; try { ((LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE)).removeUpdates(loc); } catch (Throwable t) { /* ignore */ } loc = null; }

    /* ---- phone calls ---- */
    private void startCall() {
        if (call != null) return;
        call = new BroadcastReceiver() { public void onReceive(Context c, Intent i) {
            try {
                String st = i.getStringExtra("state"); String num = i.getStringExtra("incoming_number"); if (st == null) return;
                if (num != null && num.length() > 0) callNumber = num;
                JSONObject o = new JSONObject(); o.put("number", callNumber);
                if ("RINGING".equals(st) && !"RINGING".equals(lastCallState)) { answered = false; emit("call_ringing", o); }
                else if ("OFFHOOK".equals(st) && "RINGING".equals(lastCallState)) { answered = true; emit("call_answered", o); }
                else if ("IDLE".equals(st) && !"IDLE".equals(lastCallState)) { emit("call_ended", o); if ("RINGING".equals(lastCallState) && !answered) emit("call_missed", o); callNumber = ""; }
                lastCallState = st;
            } catch (Exception e) { /* ignore */ }
        } };
        ctx.registerReceiver(call, new IntentFilter("android.intent.action.PHONE_STATE"));
    }
    private void stopCall() { if (call == null) return; try { ctx.unregisterReceiver(call); } catch (Exception e) { /* ignore */ } call = null; }
}

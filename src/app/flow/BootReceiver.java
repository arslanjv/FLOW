package app.flow;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** After a restart Android has no Flow process, and from Android 10 an app may not open itself from the background.
 *  So when background running was on, Flow posts one notification; tapping it brings the automations back. */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        if (i == null || !Intent.ACTION_BOOT_COMPLETED.equals(i.getAction())) return;
        try { BgRuntime.arm(c); BgRuntime.log(c, "system", "Phone restarted: alarms re-armed"); } catch (Throwable t) { /* ignore */ }
        try { Events.init(c); org.json.JSONObject o = new org.json.JSONObject(); o.put("type", "boot"); Events.emit(o); } catch (Throwable t) { /* ignore */ }
        try {
            if (!c.getSharedPreferences("flow_native", Context.MODE_PRIVATE).getBoolean("keepAlive", false)) return;
            try { Intent s = new Intent(c, RuntimeService.class).putExtra("src", "boot"); if (android.os.Build.VERSION.SDK_INT >= 26) Context.class.getMethod("startForegroundService", Intent.class).invoke(c, s); else c.startService(s); BgRuntime.log(c, "boot", "Started the background engine after restart"); return; }
            catch (Throwable t) { BgRuntime.log(c, "boot", "Could not start after restart: " + t.getClass().getSimpleName()); }
            if (!Notif.enabled(c)) return;
            Notif.ensureChannel(c, Notif.CH_RUNS, "Workflow notifications", 3);
            android.app.Notification n = Notif.builder(c, Notif.CH_RUNS)
                    .setSmallIcon(R.drawable.ic_stat)
                    .setContentTitle("Flow automations are paused")
                    .setContentText("The phone restarted. Tap to start them again.")
                    .setContentIntent(Notif.openApp(c))
                    .setAutoCancel(true)
                    .build();
            ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).notify(42, n);
        } catch (Throwable t) { /* nothing else to do */ }
    }
}

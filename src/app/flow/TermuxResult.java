package app.flow;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import org.json.JSONObject;

/** Runs a command inside Termux (the terminal app) through Termux's RUN_COMMAND service and returns its output.
 *  Needs: Termux installed (from F-Droid or GitHub), “allow-external-apps = true” in ~/.termux/termux.properties,
 *  and the “Run commands in Termux” permission granted to Flow. */
public class TermuxResult extends BroadcastReceiver {
    static void run(Context c, String id, String command, String workdir) throws Exception {
        Intent res = new Intent(c, TermuxResult.class); res.setAction("app.flow.TERMUX_RESULT"); res.putExtra("id", id);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? (1 << 25) : 0); // FLAG_MUTABLE: Termux must add the result
        PendingIntent pi = PendingIntent.getBroadcast(c, Math.abs(id.hashCode()), res, flags);
        Intent i = new Intent(); i.setComponent(new ComponentName("com.termux", "com.termux.app.RunCommandService")); i.setAction("com.termux.RUN_COMMAND");
        i.putExtra("com.termux.RUN_COMMAND_PATH", "/data/data/com.termux/files/usr/bin/bash");
        i.putExtra("com.termux.RUN_COMMAND_ARGUMENTS", new String[]{"-c", command});
        i.putExtra("com.termux.RUN_COMMAND_WORKDIR", workdir == null || workdir.length() == 0 ? "/data/data/com.termux/files/home" : workdir);
        i.putExtra("com.termux.RUN_COMMAND_BACKGROUND", true);
        i.putExtra("com.termux.RUN_COMMAND_PENDING_INTENT", pi);
        if (Build.VERSION.SDK_INT >= 26) { try { Context.class.getMethod("startForegroundService", Intent.class).invoke(c, i); } catch (java.lang.reflect.InvocationTargetException e) { if (e.getCause() instanceof SecurityException) throw (SecurityException) e.getCause(); throw e; } }
        else c.startService(i);
    }
    @Override public void onReceive(Context c, Intent i) {
        try {
            String id = i.getStringExtra("id"); Bundle r = i.getBundleExtra("result");
            JSONObject o = new JSONObject();
            if (r == null) { o.put("ok", false); o.put("code", "T002"); o.put("error", "Termux did not return a result."); }
            else {
                int err = r.getInt("err", -1);
                if (err > 0 && err != 0) { o.put("ok", false); o.put("code", "T003"); o.put("error", "Termux could not run the command: " + r.getString("errmsg", "")); }
                else { o.put("ok", true); o.put("stdout", r.getString("stdout", "")); o.put("stderr", r.getString("stderr", "")); o.put("code", r.getInt("exitCode", 0)); }
            }
            JSONObject ev = new JSONObject(); ev.put("type", "asyncresult"); ev.put("id", id); ev.put("json", o.toString()); Events.emit(ev);
        } catch (Throwable t) { /* ignore */ }
    }
}

package app.flow;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Android calls this at the time Flow asked for. It also re-arms the alarm after anything that clears alarms. */
public class AlarmReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        if (i == null) return;
        String a = i.getAction();
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(a) || "android.intent.action.TIME_SET".equals(a) || Intent.ACTION_TIMEZONE_CHANGED.equals(a)) { BgRuntime.arm(c); BgRuntime.log(c, "system", "Alarms re-armed (" + a.substring(a.lastIndexOf('.') + 1) + ")"); return; }
        if (!BgRuntime.ACTION_WAKE.equals(a)) return;
        if (i.getBooleanExtra("test", false)) { BgRuntime.log(c, "test", "Test alarm fired. Wake-ups work on this phone."); return; }
        BgRuntime.log(c, "alarm", "Alarm fired");
        BgRuntime.wake(c, "alarm");
    }
}

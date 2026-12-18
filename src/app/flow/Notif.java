package app.flow;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/** Notification helpers. Channel APIs (API 26+) are used by reflection because the build jar is API 23. */
final class Notif {
    static final String CH_RUNS = "flow_runs";
    static final String CH_KEEP = "flow_keepalive";

    static void ensureChannel(Context c, String id, String name, int importance) {
        if (Build.VERSION.SDK_INT < 26) return;
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            Class<?> cls = Class.forName("android.app.NotificationChannel");
            Object ch = cls.getConstructor(String.class, CharSequence.class, int.class).newInstance(id, name, importance);
            NotificationManager.class.getMethod("createNotificationChannel", cls).invoke(nm, ch);
        } catch (Throwable t) { /* channel creation is best effort */ }
    }

    static Notification.Builder builder(Context c, String channel) {
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                return (Notification.Builder) Notification.Builder.class.getConstructor(Context.class, String.class).newInstance(c, channel);
            } catch (Throwable t) { /* fall through */ }
        }
        return new Notification.Builder(c);
    }

    static PendingIntent openApp(Context c) {
        Intent i = new Intent(c, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= 0x04000000; // FLAG_IMMUTABLE
        return PendingIntent.getActivity(c, 0, i, flags);
    }

    /** App-level switch (Android settings, or the POST_NOTIFICATIONS prompt on Android 13+). */
    static boolean appEnabled(Context c) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 24) {
            try { return (Boolean) NotificationManager.class.getMethod("areNotificationsEnabled").invoke(nm); } catch (Throwable t) { return true; }
        }
        return true;
    }

    /** True when the person switched off the channel Flow posts to, which silently drops every notification. */
    static boolean channelBlocked(Context c) {
        if (Build.VERSION.SDK_INT < 26) return false;
        try {
            ensureChannel(c, CH_RUNS, "Workflow notifications", 3);
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            Object ch = NotificationManager.class.getMethod("getNotificationChannel", String.class).invoke(nm, CH_RUNS);
            if (ch == null) return false;
            int imp = (Integer) ch.getClass().getMethod("getImportance").invoke(ch);
            return imp == 0;
        } catch (Throwable t) { return false; }
    }

    static boolean enabled(Context c) { return appEnabled(c) && !channelBlocked(c); }

    static void post(Context c, String title, String message) {
        ensureChannel(c, CH_RUNS, "Workflow notifications", 3);
        Notification.Builder b = builder(c, CH_RUNS)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(title)
                .setContentText(message)
                .setStyle(new Notification.BigTextStyle().bigText(message))
                .setContentIntent(openApp(c))
                .setAutoCancel(true);
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.notify((int) (System.currentTimeMillis() & 0x7fffffff), b.build());
    }
}

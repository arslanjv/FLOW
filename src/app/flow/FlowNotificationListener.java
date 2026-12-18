package app.flow;

import android.app.Notification;
import android.content.ComponentName;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.os.Bundle;
import org.json.JSONArray;
import org.json.JSONObject;
import android.app.PendingIntent;
import android.app.RemoteInput;

/** Sees notifications other apps post (WhatsApp, Telegram, Gmail, banking apps…) once the person has
 *  switched on Notification access for Flow. Nothing leaves the phone; each one becomes a trigger event. */
public class FlowNotificationListener extends NotificationListenerService {
    static volatile FlowNotificationListener inst;
    public void onListenerConnected() { inst = this; }
    public void onListenerDisconnected() { if (inst == this) inst = null; }

    static boolean enabled(Context c) {
        String s = Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners");
        if (s == null) return false;
        for (String part : s.split(":")) {
            ComponentName cn = ComponentName.unflattenFromString(part);
            if (cn != null && cn.getPackageName().equals(c.getPackageName())) return true;
        }
        return false;
    }

    @Override public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            if (sbn == null || sbn.getPackageName().equals(getPackageName())) return;
            Notification n = sbn.getNotification();
            if (n == null) return;
            if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;   // the "3 new messages" roll-up repeats its children
            if ((n.flags & Notification.FLAG_ONGOING_EVENT) != 0) return;   // music players, downloads, timers
            Bundle x = n.extras;
            if (x == null) return;
            String title = str(x.getCharSequence(Notification.EXTRA_TITLE));
            String text = str(x.getCharSequence("android.bigText"));
            if (text.length() == 0) text = str(x.getCharSequence(Notification.EXTRA_TEXT));
            if (title.length() == 0 && text.length() == 0) return;
            String app = sbn.getPackageName();
            try {
                PackageManager pm = getPackageManager();
                ApplicationInfo ai = pm.getApplicationInfo(app, 0);
                app = String.valueOf(pm.getApplicationLabel(ai));
            } catch (Exception e) { /* keep package name */ }
            JSONObject o = new JSONObject();
            o.put("type", "notification");
            o.put("pkg", sbn.getPackageName());
            o.put("app", app);
            o.put("title", title);
            o.put("text", text.length() > 2000 ? text.substring(0, 2000) : text);
            o.put("time", sbn.getPostTime());
            o.put("key", sbn.getKey());
            Events.emit(o);
        } catch (Throwable t) { /* a bad notification must never take the listener down */ }
    }
    private static String str(CharSequence c) { return c == null ? "" : c.toString(); }

    private static String text(Notification n) {
        Bundle x = n.extras; if (x == null) return "";
        CharSequence t = x.getCharSequence("android.bigText"); if (t == null || t.length() == 0) t = x.getCharSequence(Notification.EXTRA_TEXT);
        return t == null ? "" : t.toString();
    }
    private static String title(Notification n) { Bundle x = n.extras; CharSequence t = x == null ? null : x.getCharSequence(Notification.EXTRA_TITLE); return t == null ? "" : t.toString(); }
    private static FlowNotificationListener need() throws Exception {
        FlowNotificationListener l = inst;
        if (l == null) throw new Device.Err("D080", "Flow cannot see other apps’ notifications yet.", "Switch on Notification access for Flow in Settings → Connections and access.", "listener");
        return l;
    }
    static JSONObject list(String pkg, int limit) throws Exception {
        FlowNotificationListener l = need(); JSONArray out = new JSONArray();
        StatusBarNotification[] all = l.getActiveNotifications(); if (all == null) all = new StatusBarNotification[0];
        for (StatusBarNotification s : all) {
            if (out.length() >= Math.max(1, Math.min(100, limit))) break;
            if (pkg.length() > 0 && !s.getPackageName().toLowerCase().contains(pkg.toLowerCase())) continue;
            Notification n = s.getNotification(); if (n == null) continue;
            out.put(new JSONObject().put("key", s.getKey()).put("pkg", s.getPackageName()).put("title", title(n)).put("text", text(n)).put("time", s.getPostTime()).put("canReply", replyAction(n) != null));
        }
        return new JSONObject().put("items", out).put("count", out.length());
    }
    private static Notification.Action replyAction(Notification n) {
        if (n.actions == null) return null;
        for (Notification.Action a : n.actions) { RemoteInput[] ri = a.getRemoteInputs(); if (ri != null && ri.length > 0) return a; }
        return null;
    }
    private static StatusBarNotification pick(FlowNotificationListener l, JSONObject r) throws Exception {
        String key = r.optString("key", "").trim(), pkg = r.optString("package", "").trim().toLowerCase(), title = r.optString("title", "").trim().toLowerCase();
        StatusBarNotification[] all = l.getActiveNotifications(); StatusBarNotification best = null;
        if (all != null) for (StatusBarNotification s : all) {
            if (key.length() > 0) { if (s.getKey().equals(key)) return s; continue; }
            if (pkg.length() > 0 && !s.getPackageName().toLowerCase().contains(pkg)) continue;
            if (title.length() > 0 && !title(s.getNotification()).toLowerCase().contains(title)) continue;
            if (best == null || s.getPostTime() > best.getPostTime()) best = s;
        }
        return best;
    }
    static JSONObject operate(String op, JSONObject r) throws Exception {
        FlowNotificationListener l = need();
        if (op.equals("dismiss") && r.optBoolean("all")) { l.cancelAllNotifications(); return new JSONObject().put("dismissed", true); }
        StatusBarNotification s = pick(l, r);
        if (s == null) throw new Device.Err("D081", "No matching notification is showing any more.", "Replying only works while the notification is still in the shade.");
        Notification n = s.getNotification();
        try {
            switch (op) {
                case "dismiss": l.cancelNotification(s.getKey()); return new JSONObject().put("dismissed", true);
                case "open": if (n.contentIntent == null) throw new Device.Err("D082", "That notification has nothing to open."); n.contentIntent.send(); return new JSONObject().put("opened", true);
                case "press": {
                    String want = r.optString("button", "").trim(); if (want.length() == 0) throw new Device.Err("D010", "Say which button.");
                    if (n.actions != null) for (Notification.Action a : n.actions) if (a.title != null && a.title.toString().equalsIgnoreCase(want) && a.actionIntent != null) { a.actionIntent.send(); return new JSONObject().put("pressed", true); }
                    throw new Device.Err("D082", "That notification has no button called “" + want + "”.");
                }
                case "reply": {
                    String text = r.optString("text", ""); if (text.length() == 0) throw new Device.Err("D010", "The reply is empty.");
                    Notification.Action a = replyAction(n);
                    if (a == null) throw new Device.Err("D082", "That notification has no reply box.", "Chat apps such as WhatsApp and Telegram have one; email and system notifications usually do not.");
                    RemoteInput[] ri = a.getRemoteInputs(); android.content.Intent i = new android.content.Intent(); Bundle b = new Bundle();
                    for (RemoteInput x : ri) b.putCharSequence(x.getResultKey(), text);
                    RemoteInput.addResultsToIntent(ri, i, b);
                    a.actionIntent.send(l.getApplicationContext(), 0, i);
                    return new JSONObject().put("replied", true).put("to", title(n));
                }
            }
        } catch (PendingIntent.CanceledException e) { throw new Device.Err("D083", "That notification can no longer be used.", "The app cancelled it."); }
        throw new Device.Err("D404", "Unknown notification action.");
    }
}

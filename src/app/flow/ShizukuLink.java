package app.flow;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Binder;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Parcel;
import android.os.ParcelFileDescriptor;
import android.os.RemoteException;

import moe.shizuku.api.BinderContainer;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

/** Talks to the Shizuku app (https://shizuku.rikka.app) so Flow can run commands with shell-level rights and grant itself special permissions.
 *  Implements the client side of Shizuku's binder protocol (API 13) directly, so no extra library is bundled.
 *  Protocol constants follow Shizuku-API (Apache License 2.0, © RikkaApps). Shizuku sends its binder to the provider below when Flow's process starts. */
public class ShizukuLink extends ContentProvider {
    static final String MANAGER = "moe.shizuku.privileged.api";
    private static final String DESC = "moe.shizuku.server.IShizukuService", APP_DESC = "moe.shizuku.server.IShizukuApplication", PROC_DESC = "moe.shizuku.server.IRemoteProcess";
    private static final String EXTRA_BINDER = "moe.shizuku.privileged.api.intent.extra.BINDER";
    private static final int T_NEW_PROCESS = 8, T_REQUEST_PERMISSION = 15, T_CHECK_SELF = 16, T_ATTACH = 18;   // FIRST_CALL_TRANSACTION (1) + id from IShizukuService.aidl
    private static final int P_OUT = 1, P_IN = 2, P_ERR = 3, P_WAIT = 4, P_EXIT = 5, P_DESTROY = 6;
    private static volatile IBinder binder;
    private static volatile boolean granted, denied; private static volatile int version = -1, uid = -1; private static volatile String selinux;

    /* ---------- receiving Shizuku's binder ---------- */
    @Override public boolean onCreate() { return true; }
    @Override public Bundle call(String method, String arg, Bundle extras) {
        if (extras == null) return null;
        extras.setClassLoader(BinderContainer.class.getClassLoader());
        if ("sendBinder".equals(method)) {
            BinderContainer bc = extras.getParcelable(EXTRA_BINDER);
            if (bc != null && bc.binder != null) received(bc.binder, getContext().getPackageName());
        }
        return new Bundle();
    }
    @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) { return null; }
    @Override public String getType(Uri u) { return null; }
    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }

    private static final Binder APP = new Binder() {
        @Override protected boolean onTransact(int code, Parcel data, Parcel reply, int flags) throws RemoteException {
            if (code == 2) {            // bindApplication(Bundle)
                data.enforceInterface(APP_DESC); Bundle b = data.readInt() != 0 ? Bundle.CREATOR.createFromParcel(data) : null;
                if (b != null) { uid = b.getInt("shizuku:attach-reply-uid", -1); version = b.getInt("shizuku:attach-reply-version", -1); selinux = b.getString("shizuku:attach-reply-secontext"); granted = b.getBoolean("shizuku:attach-reply-permission-granted", false); }
                return true;
            }
            if (code == 3) {            // dispatchRequestPermissionResult(int, Bundle)
                data.enforceInterface(APP_DESC); data.readInt(); Bundle b = data.readInt() != 0 ? Bundle.CREATOR.createFromParcel(data) : null;
                boolean ok = b != null && b.getBoolean("shizuku:request-permission-reply-allowed", false); granted = ok; denied = !ok;
                return true;
            }
            return super.onTransact(code, data, reply, flags);
        }
    };

    static synchronized void received(IBinder b, String pkg) {
        if (b == binder) return;
        binder = b; granted = false; denied = false;
        try { b.linkToDeath(new IBinder.DeathRecipient() { @Override public void binderDied() { binder = null; granted = false; version = -1; } }, 0); } catch (Throwable t) { /* ignore */ }
        Parcel data = Parcel.obtain(), reply = Parcel.obtain();
        try {
            Bundle args = new Bundle(); args.putInt("shizuku:attach-api-version", 13); args.putString("shizuku:attach-package-name", pkg);
            data.writeInterfaceToken(DESC); data.writeStrongBinder(APP); data.writeInt(1); args.writeToParcel(data, 0);
            b.transact(T_ATTACH, data, reply, 0); reply.readException();
        } catch (Throwable t) { binder = null; }
        finally { reply.recycle(); data.recycle(); }
    }

    /* ---------- state ---------- */
    static boolean installed(Context c) { try { c.getPackageManager().getPackageInfo(MANAGER, 0); return true; } catch (Throwable t) { return false; } }
    static boolean alive() { IBinder b = binder; return b != null && b.pingBinder(); }
    static boolean selfPermission() {
        if (granted) return true;
        if (!alive()) return false;
        Parcel data = Parcel.obtain(), reply = Parcel.obtain();
        try { data.writeInterfaceToken(DESC); binder.transact(T_CHECK_SELF, data, reply, 0); reply.readException(); granted = reply.readInt() != 0; }
        catch (Throwable t) { /* leave as is */ }
        finally { reply.recycle(); data.recycle(); }
        return granted;
    }
    static boolean ready() { return alive() && selfPermission(); }

    static JSONObject status(Context c) throws Exception {
        boolean inst = installed(c), up = alive(), ok = up && selfPermission();
        String state = ok ? "ready" : up ? (denied ? "denied" : "needs") : inst ? "stopped" : "none";
        return new JSONObject().put("state", state).put("installed", inst).put("running", up).put("granted", ok).put("version", version).put("uid", uid)
                .put("who", uid == 0 ? "root" : uid == 2000 ? "shell (adb)" : uid < 0 ? "" : "uid " + uid);
    }
    /** Asks Shizuku to show its “Allow Flow?” prompt. The answer arrives later; the page polls status. */
    static JSONObject requestPermission(Context c) throws Exception {
        if (!alive()) throw new Device.Err("D090", installed(c) ? "Shizuku is installed but not running." : "Shizuku is not installed.", installed(c) ? "Open Shizuku and start it (wireless debugging or root), then try again." : "Install Shizuku from shizuku.rikka.app or Google Play.");
        denied = false;
        Parcel data = Parcel.obtain(), reply = Parcel.obtain();
        try { data.writeInterfaceToken(DESC); data.writeInt(4711); binder.transact(T_REQUEST_PERMISSION, data, reply, 0); reply.readException(); }
        finally { reply.recycle(); data.recycle(); }
        return status(c);
    }

    /* ---------- running commands ---------- */
    static JSONObject exec(String command, long timeoutMs) throws Exception {
        if (!ready()) throw new Device.Err("D091", "Shizuku is not ready for Flow.", "Open Flow → Settings → Shizuku and allow Flow.");
        final IBinder proc;
        Parcel data = Parcel.obtain(), reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(DESC); data.writeStringArray(new String[]{"sh", "-c", command}); data.writeStringArray(null); data.writeString(null);
            binder.transact(T_NEW_PROCESS, data, reply, 0); reply.readException(); proc = reply.readStrongBinder();
        } finally { reply.recycle(); data.recycle(); }
        if (proc == null) throw new Device.Err("D092", "Shizuku could not start the command.");
        final ParcelFileDescriptor outFd = pfd(proc, P_IN), errFd = pfd(proc, P_ERR);
        final ByteArrayOutputStream so = new ByteArrayOutputStream(), se = new ByteArrayOutputStream();
        Thread a = pump(outFd, so), b = pump(errFd, se);
        long end = System.currentTimeMillis() + timeoutMs; boolean done = false;
        while (System.currentTimeMillis() < end) { if (!a.isAlive() && !b.isAlive()) { done = true; break; } Thread.sleep(40); }
        int code = -1;
        if (done) code = intCall(proc, P_EXIT); else { call(proc, P_DESTROY); }
        a.join(500); b.join(500);
        return new JSONObject().put("ok", true).put("timedOut", !done).put("code", code).put("stdout", new String(so.toByteArray(), "UTF-8")).put("stderr", new String(se.toByteArray(), "UTF-8")).put("via", "shizuku");
    }
    private static ParcelFileDescriptor pfd(IBinder proc, int code) throws Exception {
        Parcel d = Parcel.obtain(), r = Parcel.obtain();
        try { d.writeInterfaceToken(PROC_DESC); proc.transact(code, d, r, 0); r.readException(); return r.readInt() != 0 ? ParcelFileDescriptor.CREATOR.createFromParcel(r) : null; }
        finally { r.recycle(); d.recycle(); }
    }
    private static int intCall(IBinder proc, int code) throws Exception {
        Parcel d = Parcel.obtain(), r = Parcel.obtain();
        try { d.writeInterfaceToken(PROC_DESC); proc.transact(code, d, r, 0); r.readException(); return r.readInt(); } finally { r.recycle(); d.recycle(); }
    }
    private static void call(IBinder proc, int code) { try { intCall(proc, code); } catch (Throwable t) { /* ignore */ } }
    private static Thread pump(final ParcelFileDescriptor fd, final ByteArrayOutputStream out) {
        Thread t = new Thread(new Runnable() { public void run() {
            if (fd == null) return;
            try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(fd)) { byte[] buf = new byte[4096]; int n; while ((n = in.read(buf)) > 0) { synchronized (out) { if (out.size() < 64 * 1024) out.write(buf, 0, Math.min(n, 64 * 1024 - out.size())); } } } catch (Throwable e) { /* ended */ }
        } }, "flow-shizuku-io");
        t.start(); return t;
    }

    /* ---------- one-tap permission sets (fixed list, never arbitrary text from outside) ---------- */
    private static String[] set(String id, String p) {
        switch (id) {
            case "background": return new String[]{"dumpsys deviceidle whitelist +" + p, "cmd appops set " + p + " RUN_ANY_IN_BACKGROUND allow", "cmd appops set " + p + " RUN_IN_BACKGROUND allow", "am set-standby-bucket " + p + " active"};
            case "alarms": return new String[]{"cmd appops set " + p + " SCHEDULE_EXACT_ALARM allow"};
            case "restricted": return new String[]{"cmd appops set " + p + " ACCESS_RESTRICTED_SETTINGS allow"};
            case "secure": return new String[]{"pm grant " + p + " android.permission.WRITE_SECURE_SETTINGS"};
            case "logs": return new String[]{"pm grant " + p + " android.permission.READ_LOGS"};
            case "usage": return new String[]{"cmd appops set " + p + " GET_USAGE_STATS allow"};
            case "overlay": return new String[]{"cmd appops set " + p + " SYSTEM_ALERT_WINDOW allow"};
            case "writesettings": return new String[]{"cmd appops set " + p + " WRITE_SETTINGS allow"};
            case "dnd": return new String[]{"cmd notification allow_dnd " + p};
            case "listener": return new String[]{"cmd notification allow_listener " + p + "/" + p + ".FlowNotificationListener"};
            case "accessibility": return new String[]{"cur=$(settings get secure enabled_accessibility_services); case \"$cur\" in *" + p + "/" + p + ".FlowAccess*) ;; null|\"\") settings put secure enabled_accessibility_services " + p + "/" + p + ".FlowAccess;; *) settings put secure enabled_accessibility_services \"$cur:" + p + "/" + p + ".FlowAccess\";; esac", "settings put secure accessibility_enabled 1"};
            case "camera": return new String[]{"pm grant " + p + " android.permission.CAMERA", "pm grant " + p + " android.permission.RECORD_AUDIO", "cmd appops set " + p + " CAMERA allow", "cmd appops set " + p + " RECORD_AUDIO allow"};
            case "runtime": return new String[]{"pm grant " + p + " android.permission.POST_NOTIFICATIONS", "pm grant " + p + " android.permission.RECEIVE_SMS", "pm grant " + p + " android.permission.SEND_SMS", "pm grant " + p + " android.permission.READ_SMS", "pm grant " + p + " android.permission.READ_CONTACTS", "pm grant " + p + " android.permission.READ_CALENDAR", "pm grant " + p + " android.permission.WRITE_CALENDAR", "pm grant " + p + " android.permission.READ_PHONE_STATE", "pm grant " + p + " android.permission.READ_CALL_LOG", "pm grant " + p + " android.permission.CALL_PHONE", "pm grant " + p + " android.permission.ANSWER_PHONE_CALLS", "pm grant " + p + " android.permission.ACCESS_FINE_LOCATION", "pm grant " + p + " android.permission.ACCESS_BACKGROUND_LOCATION"};
            case "all-files": return new String[]{"cmd appops set " + p + " MANAGE_EXTERNAL_STORAGE allow"};
            default: return null;
        }
    }
    /** r: {items:[ids]} for Flow itself, or {package, permission} / {package, appop} for another app. */
    static JSONObject setup(Context c, JSONObject r) throws Exception {
        JSONArray out = new JSONArray(); String me = c.getPackageName();
        if (r.has("permission") || r.has("appop")) {
            String pkg = r.optString("package").trim(); if (!pkg.matches("[A-Za-z0-9_.]+")) throw new Device.Err("D093", "That is not a valid app package name.", "Choose the app from the list in the step.");
            String cmd;
            if (r.optString("permission").length() > 0) { String perm = r.optString("permission").trim(); if (!perm.matches("[A-Za-z0-9_.]+")) throw new Device.Err("D093", "That is not a valid permission name."); cmd = (r.optBoolean("revoke") ? "pm revoke " : "pm grant ") + pkg + " " + (perm.indexOf('.') < 0 ? "android.permission." + perm : perm); }
            else { String op = r.optString("appop").trim(); if (!op.matches("[A-Z_0-9]+")) throw new Device.Err("D093", "App operations are written in capitals, for example RUN_ANY_IN_BACKGROUND."); cmd = "cmd appops set " + pkg + " " + op + " " + (r.optString("mode", "allow").matches("allow|ignore|deny|default|foreground") ? r.optString("mode", "allow") : "allow"); }
            JSONObject x = exec(cmd, 20000); return new JSONObject().put("ok", x.optInt("code") == 0).put("code", x.optInt("code")).put("output", (x.optString("stdout") + x.optString("stderr")).trim()).put("command", cmd);
        }
        JSONArray ids = r.optJSONArray("items"); if (ids == null) throw new Device.Err("D093", "Nothing was chosen.");
        for (int i = 0; i < ids.length(); i++) {
            String id = ids.getString(i); String[] cmds = set(id, me); if (cmds == null) continue;
            boolean allOk = true; StringBuilder msg = new StringBuilder();
            for (String cmd : cmds) { JSONObject x = exec(cmd, 20000); if (x.optInt("code") != 0) { allOk = false; String m = (x.optString("stderr") + x.optString("stdout")).trim(); if (m.length() > 0 && msg.length() < 300) msg.append(m.split("\n")[0]).append(' '); } }
            out.put(new JSONObject().put("id", id).put("ok", allOk).put("note", msg.toString().trim()));
        }
        return new JSONObject().put("results", out);
    }
}

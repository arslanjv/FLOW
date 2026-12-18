package app.flow;

import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.TimeUnit;

/** Runs a shell command on this phone: as Flow's own user (always works, sees only what Flow may see) or as root through su
 *  (only if the phone is rooted and the root manager approves Flow). Output is capped; slow commands are killed. */
final class Shell {
    private static final int CAP = 64 * 1024;

    static String request(JSONObject req) {
        try {
            String cmd = req.getString("command");
            if (cmd.trim().length() == 0) return Http.error("S001", "The command is empty.", null);
            String as = req.optString("as", "app"); boolean root = "root".equals(as);
            long timeout = Math.min(300000, Math.max(1000, req.optLong("timeoutMs", 30000)));
            if ("shizuku".equals(as) || (root && !hasSu() && ShizukuLink.ready())) return withShizuku(cmd, timeout);
            ProcessBuilder pb = root ? new ProcessBuilder("su", "-c", cmd) : new ProcessBuilder("sh", "-c", cmd);
            pb.redirectErrorStream(false);
            final Process p;
            try { p = pb.start(); }
            catch (java.io.IOException e) { return root ? Http.error("S002", "This phone has no root access (su was not found).", "Use “Flow’s own shell”, or root the phone.") : Http.error("S003", "Could not start the shell: " + e.getMessage(), null); }
            try { OutputStream os = p.getOutputStream(); os.close(); } catch (Exception e) { /* ignore */ }
            final ByteArrayOutputStream so = new ByteArrayOutputStream(), se = new ByteArrayOutputStream();
            Thread a = pump(p.getInputStream(), so), b = pump(p.getErrorStream(), se);
            boolean done = waitFor(p, timeout);
            if (!done) { p.destroy(); }
            a.join(1000); b.join(1000);
            JSONObject o = new JSONObject();
            o.put("ok", true); o.put("timedOut", !done);
            o.put("code", done ? p.exitValue() : -1);
            o.put("stdout", new String(so.toByteArray(), "UTF-8")); o.put("stderr", new String(se.toByteArray(), "UTF-8"));
            return o.toString();
        } catch (Exception e) { return Http.error("S004", "Shell error: " + e.getMessage(), null); }
    }
    private static String withShizuku(String cmd, long timeout) {
        try { return ShizukuLink.exec(cmd, timeout).toString(); }
        catch (Device.Err e) { return Http.error(e.code, e.getMessage(), e.hint); }
        catch (Exception e) { return Http.error("S005", "Shizuku could not run that: " + e.getMessage(), "Open Flow → Settings → Shizuku and check it is allowed."); }
    }
    private static boolean hasSu() {
        for (String d : new String[]{"/system/bin/su", "/system/xbin/su", "/sbin/su", "/su/bin/su", "/system/sbin/su", "/vendor/bin/su", "/data/adb/magisk/su"}) if (new java.io.File(d).exists()) return true;
        return false;
    }
    private static boolean waitFor(Process p, long ms) throws InterruptedException {
        long end = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < end) {
            try { p.exitValue(); return true; } catch (IllegalThreadStateException e) { Thread.sleep(50); }
        }
        return false;
    }
    private static Thread pump(final InputStream in, final ByteArrayOutputStream out) {
        Thread t = new Thread(new Runnable() { public void run() {
            try { byte[] buf = new byte[4096]; int n; while ((n = in.read(buf)) > 0) { synchronized (out) { if (out.size() < CAP) out.write(buf, 0, Math.min(n, CAP - out.size())); } } } catch (Exception e) { /* closed */ }
        } }, "flow-shell-io");
        t.start(); return t;
    }
}

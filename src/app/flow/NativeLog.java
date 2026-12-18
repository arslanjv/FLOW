package app.flow;

import android.content.Context;
import java.io.File;
import java.io.FileOutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.Charset;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/** A small rolling text log of what went wrong on the Android side: uncaught crashes, errors from phone actions, and why Android
 *  stopped Flow last time. Read by the Problem report. Nothing leaves the phone unless the owner shares the report. */
public final class NativeLog {
    private static final int MAX = 60 * 1024, KEEP = 40 * 1024;
    private static File file;
    private NativeLog() {}

    static synchronized void init(Context c) {
        if (file != null) return;
        file = new File(c.getFilesDir(), "native.log");
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            @Override public void uncaughtException(Thread t, Throwable e) {
                try { add("CRASH", "thread " + t.getName() + "\n" + trace(e)); } catch (Throwable x) { /* nothing more to do */ }
                if (prev != null) prev.uncaughtException(t, e);
            }
        });
        try { exits(c); } catch (Throwable x) { /* old Android */ }
    }

    static String trace(Throwable e) { StringWriter w = new StringWriter(); e.printStackTrace(new PrintWriter(w)); String s = w.toString(); return s.length() > 4000 ? s.substring(0, 4000) + "…" : s; }

    static synchronized void add(String tag, String msg) {
        try {
            if (file == null) return;
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US); f.setTimeZone(TimeZone.getTimeZone("UTC"));
            String line = f.format(new Date()) + " UTC [" + tag + "] " + (msg == null ? "" : msg) + "\n";
            if (file.length() > MAX) {
                String old = read(); int cut = Math.max(0, old.length() - KEEP); int nl = old.indexOf('\n', cut); old = old.substring(nl < 0 ? cut : nl + 1);
                FileOutputStream o = new FileOutputStream(file, false); o.write(old.getBytes(Charset.forName("UTF-8"))); o.close();
            }
            FileOutputStream o = new FileOutputStream(file, true); o.write(line.getBytes(Charset.forName("UTF-8"))); o.close();
        } catch (Throwable x) { /* logging must never break anything */ }
    }

    static synchronized String read() {
        try {
            if (file == null || !file.exists()) return "";
            java.io.FileInputStream in = new java.io.FileInputStream(file); java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192]; int n; while ((n = in.read(buf)) > 0) b.write(buf, 0, n); in.close();
            return new String(b.toByteArray(), Charset.forName("UTF-8"));
        } catch (Throwable x) { return ""; }
    }

    /** Android 11+ remembers why each earlier process of this app ended (killed for memory, swiped away, crash, battery…). Written once per new reason. */
    private static void exits(Context c) throws Exception {
        if (android.os.Build.VERSION.SDK_INT < 30) return;
        Object am = c.getSystemService(Context.ACTIVITY_SERVICE);
        java.util.List<?> list = (java.util.List<?>) am.getClass().getMethod("getHistoricalProcessExitReasons", String.class, int.class, int.class).invoke(am, c.getPackageName(), 0, 8);
        android.content.SharedPreferences p = c.getSharedPreferences("flow_nativelog", Context.MODE_PRIVATE); long seen = p.getLong("exitSeen", 0), top = seen;
        for (int i = list.size() - 1; i >= 0; i--) {
            Object e = list.get(i); long ts = (Long) e.getClass().getMethod("getTimestamp").invoke(e); if (ts <= seen) continue;
            int reason = (Integer) e.getClass().getMethod("getReason").invoke(e);
            String desc = String.valueOf(e.getClass().getMethod("getDescription").invoke(e)); int imp = (Integer) e.getClass().getMethod("getImportance").invoke(e);
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US); f.setTimeZone(TimeZone.getTimeZone("UTC"));
            add("EXIT", "process ended at " + f.format(new Date(ts)) + " UTC: " + reasonName(reason) + " (importance " + imp + ")" + (desc.length() > 0 && !desc.equals("null") ? " – " + desc : ""));
            if (ts > top) top = ts;
        }
        p.edit().putLong("exitSeen", top).apply();
    }
    static String reasonName(int r) {
        switch (r) { case 1: return "EXIT_SELF"; case 2: return "SIGNALED (killed by signal)"; case 3: return "LOW_MEMORY"; case 4: return "CRASH"; case 5: return "CRASH_NATIVE"; case 6: return "ANR (not responding)";
            case 7: return "INITIALIZATION_FAILURE"; case 8: return "PERMISSION_CHANGE"; case 9: return "EXCESSIVE_RESOURCE_USAGE"; case 10: return "USER_REQUESTED (stopped by you or Android settings)";
            case 11: return "USER_STOPPED"; case 12: return "DEPENDENCY_DIED"; case 13: return "OTHER"; case 14: return "FREEZER"; case 15: return "PACKAGE_STATE_CHANGE"; case 16: return "PACKAGE_UPDATED"; default: return "UNKNOWN(" + r + ")"; }
    }
}

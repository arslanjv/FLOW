package app.flow;

import android.app.ActivityManager;
import android.app.NotificationManager;
import android.app.WallpaperManager;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.location.Address;
import android.location.Geocoder;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.media.ToneGenerator;
import android.net.Uri;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.StatFs;
import android.os.SystemClock;
import android.os.Vibrator;
import android.provider.AlarmClock;
import android.provider.CalendarContract;
import android.provider.CallLog;
import android.provider.ContactsContract;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.telephony.SmsManager;
import android.view.KeyEvent;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.URL;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;

/** Everything a workflow can ask this phone to do, one request at a time: send a text, flip the flashlight, set the volume,
 *  read a sensor, press a button on screen. Every request is a JSON object with an "action"; the answer is a JSON string.
 *  Runs on a worker thread. Failures come back as {ok:false, code, error, hint, need} so the workflow can say what to allow. */
final class Device {
    private Device() {}

    static final class Err extends Exception {
        final String code, hint, need;
        Err(String code, String msg, String hint, String need) { super(msg); this.code = code; this.hint = hint; this.need = need; }
        Err(String code, String msg, String hint) { this(code, msg, hint, null); }
        Err(String code, String msg) { this(code, msg, null, null); }
    }

    private static Context ctx;
    private static Handler main;
    private static FlowFiles files;
    private static volatile boolean torchOn;
    private static boolean torchWatching;

    static void init(Context c) {
        ctx = c.getApplicationContext();
        main = new Handler(Looper.getMainLooper());
    }

    static Context context() { return ctx; }
    static FlowFiles files() {
        if (files == null) {
            File base = null;
            try { base = ctx.getExternalFilesDir(null); } catch (Throwable t) { /* none */ }
            if (base == null) base = ctx.getFilesDir();
            files = new FlowFiles(new File(base, "flow"));
        }
        return files;
    }

    static String request(JSONObject r) {
        try {
            JSONObject o = dispatch(r.optString("action"), r);
            if (!o.has("ok")) o.put("ok", true);
            return o.toString();
        } catch (Err e) {
            NativeLog.add("ACTION", r.optString("action") + " -> " + e.code + ": " + e.getMessage());
            try {
                JSONObject o = new JSONObject();
                o.put("ok", false); o.put("code", e.code); o.put("error", e.getMessage());
                if (e.hint != null) o.put("hint", e.hint);
                if (e.need != null) o.put("need", e.need);
                return o.toString();
            } catch (Exception x) { return Http.error(e.code, e.getMessage(), e.hint); }
        } catch (Storage.Err e) {
            return Http.error(e.code, e.getMessage(), e.hint);
        } catch (SecurityException e) {
            NativeLog.add("ACTION", r.optString("action") + " -> security: " + e.getMessage());
            return Http.error("D002", "Android did not allow that: " + e.getMessage(), "Open Settings → Connections and access in Flow and allow it, or check Android’s app permissions for Flow.");
        } catch (Throwable e) {
            NativeLog.add("ERROR", r.optString("action") + "\n" + NativeLog.trace(e));
            return Http.error("D003", "The phone could not do that: " + e.getMessage(), null);
        }
    }

    /* ------------------------------------------------------------------ helpers */
    private static JSONObject j() { return new JSONObject(); }
    private static String s(JSONObject r, String k) { return r.isNull(k) ? "" : r.optString(k, ""); }
    private static int i(JSONObject r, String k, int d) { try { return r.has(k) && !r.isNull(k) ? (int) Math.round(r.optDouble(k, d)) : d; } catch (Exception e) { return d; } }
    private static double dbl(JSONObject r, String k, double d) { return r.has(k) && !r.isNull(k) ? r.optDouble(k, d) : d; }
    private static boolean has(String perm) { return Build.VERSION.SDK_INT < 23 || ctx.checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED; }
    private static void need(String perm, String kind, String what) throws Err {
        if (!has(perm)) throw new Err("D001", what + " needs a permission Flow does not have yet.", "Allow it in Flow → Settings → Connections and access, then run again.", kind);
    }
    private static String req(JSONObject r, String k, String label) throws Err {
        String v = s(r, k).trim();
        if (v.length() == 0) throw new Err("D010", "“" + label + "” is empty.");
        return v;
    }
    private static <T> T onMain(final Callable<T> c) throws Err {
        if (Looper.myLooper() == Looper.getMainLooper()) { try { return c.call(); } catch (Exception e) { throw new Err("D003", String.valueOf(e.getMessage())); } }
        FutureTask<T> t = new FutureTask<T>(c);
        main.post(t);
        try { return t.get(15, TimeUnit.SECONDS); } catch (Exception e) {
            Throwable cause = e.getCause() != null ? e.getCause() : e;
            if (cause instanceof Err) throw (Err) cause;
            if (cause instanceof SecurityException) throw (SecurityException) cause;
            throw new Err("D003", String.valueOf(cause.getMessage()));
        }
    }
    /** Shares one file or picture, with an optional caption, to one app or Android's share sheet. */
    private static JSONObject shareFile(JSONObject r) throws Exception {
        String path = req(r, "path", "File");
        String name = path.replace('\\', '/'); name = name.substring(name.lastIndexOf('/') + 1);
        if (name.length() == 0 || path.startsWith("content://")) name = "file";
        name = name.replaceAll("[^\\p{L}\\p{N} ._()-]", "_"); if (name.length() > 80) name = name.substring(name.length() - 80);
        ShareProvider.sweep(ctx);
        String id = Long.toHexString(System.nanoTime()) + Integer.toHexString((int) (Math.random() * 65535));
        File dir = new File(ShareProvider.dir(ctx), id); dir.mkdirs(); File out = new File(dir, name);
        long total = 0;
        try (InputStream in = Storage.open(ctx, r); java.io.FileOutputStream os = new java.io.FileOutputStream(out)) {
            byte[] buf = new byte[65536]; int n;
            while ((n = in.read(buf)) > 0) { total += n; if (total > 100L * 1024 * 1024) { os.close(); out.delete(); throw new Err("D058", "That file is larger than 100 MB.", "Send a smaller file."); } os.write(buf, 0, n); }
        }
        Uri uri = ShareProvider.uriFor(id, name);
        boolean mail = r.optBoolean("email");
        Intent in = new Intent(Intent.ACTION_SEND);
        if (!mail) in.setType(ShareProvider.mimeOf(name));
        in.putExtra(Intent.EXTRA_STREAM, uri);
        in.setClipData(android.content.ClipData.newRawUri(name, uri));
        in.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        String text = s(r, "text"); if (text.length() > 0) { in.putExtra(Intent.EXTRA_TEXT, text); if (!mail) in.putExtra("sms_body", text); }
        if (s(r, "subject").length() > 0) in.putExtra(Intent.EXTRA_SUBJECT, s(r, "subject"));
        String pkg = s(r, "package").trim(), toRaw = s(r, "to").trim();
        if (pkg.equals("sms:default")) { try { pkg = android.provider.Telephony.Sms.getDefaultSmsPackage(ctx); } catch (Throwable t) { pkg = null; } if (pkg == null) pkg = ""; }
        if (mail) {
            if (toRaw.length() > 0) in.putExtra(Intent.EXTRA_EMAIL, toRaw.split("\\s*[,;]\\s*"));
            if (s(r, "cc").length() > 0) in.putExtra(Intent.EXTRA_CC, s(r, "cc").split("\\s*[,;]\\s*"));
            if (s(r, "bcc").length() > 0) in.putExtra(Intent.EXTRA_BCC, s(r, "bcc").split("\\s*[,;]\\s*"));
            in.setSelector(new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:")));
        } else {
            String to = toRaw.replaceAll("[^\\d+]", "");
            if (to.length() > 0) {
                if (pkg.startsWith("com.whatsapp")) in.putExtra("jid", to.replace("+", "") + "@s.whatsapp.net");
                else in.putExtra("address", to);
            }
        }
        if (pkg.length() > 0 && !mail) {
            in.setPackage(pkg);
            try { start(in); }
            catch (Err e) { if (pkg.equals("com.whatsapp") && "D020".equals(e.code)) { if (in.hasExtra("jid")) { /* same chat id works in Business */ } in.setPackage("com.whatsapp.w4b"); start(in); } else throw e; }
        }
        else if (mail && pkg.length() > 0) { in.setSelector(null); in.setType("*/*"); in.setPackage(pkg); start(in); }
        else { Intent ch = Intent.createChooser(in, "Send"); ch.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION); start(ch); }
        return j().put("name", name).put("bytes", total).put("opened", true);
    }

    private static void start(Intent in) throws Err {
        in.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try { ctx.startActivity(in); }
        catch (android.content.ActivityNotFoundException e) { throw new Err("D020", "No app on this phone can handle that.", "Install the app or pick another option."); }
        catch (SecurityException e) { throw new Err("D021", "Android blocked opening that from the background.", "Allow “Display over other apps” for Flow (Settings → Connections and access) so workflows can open screens while Flow is not in front.", "overlay"); }
    }
    private static String number(String n) throws Err {
        String v = n == null ? "" : n.trim();
        if (!v.matches("^[+0-9 ()\\-*#.]{3,30}$")) throw new Err("D011", "“" + v + "” does not look like a phone number.");
        return v;
    }
    private static JSONArray arr() { return new JSONArray(); }
    private static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } }
    private static String shell(String cmd, int timeoutMs) throws Err {
        try {
            JSONObject q = j(); q.put("command", cmd); q.put("as", "root"); q.put("timeoutMs", timeoutMs);
            JSONObject a = new JSONObject(Shell.request(q));
            if (!a.optBoolean("ok", true)) throw new Err(a.optString("code", "S004"), a.optString("error", "The root shell failed."), a.optString("hint", null));
            if (a.optInt("code", 0) != 0 && a.optString("stderr", "").length() > 0) throw new Err("D030", "Root command failed: " + a.optString("stderr").trim());
            return a.optString("stdout", "");
        } catch (Err e) { throw e; } catch (Exception e) { throw new Err("D030", "Root command failed: " + e.getMessage()); }
    }
    private static boolean onoff(JSONObject r, String k) throws Err {
        String v = s(r, k).toLowerCase(Locale.US);
        if (v.equals("on") || v.equals("true") || v.equals("1")) return true;
        if (v.equals("off") || v.equals("false") || v.equals("0")) return false;
        throw new Err("D010", "Choose on or off.");
    }

    /* ------------------------------------------------------------------ dispatch */
    private static JSONObject dispatch(String a, JSONObject r) throws Exception {
        switch (a) {
            case "sms.send": return smsSend(r);
            case "sms.read": return smsRead(r);
            case "call.dial": { start(new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + Uri.encode(number(s(r, "number")))))); return j(); }
            case "call.start": {
                need("android.permission.CALL_PHONE", "phoneActions", "Placing a call");
                Uri tel = Uri.parse("tel:" + Uri.encode(number(s(r, "number"))));
                try { ((android.telecom.TelecomManager) ctx.getSystemService(Context.TELECOM_SERVICE)).placeCall(tel, new Bundle()); }
                catch (SecurityException e) { start(new Intent(Intent.ACTION_CALL, tel)); }
                return j();
            }
            case "call.end": return callControl("endCall", 28, "android.permission.ANSWER_PHONE_CALLS");
            case "call.answer": return callControl("acceptRingingCall", 26, "android.permission.ANSWER_PHONE_CALLS");
            case "call.log": return callLog(r);
            case "contacts.find": return contactsFind(r);
            case "contacts.add": {
                Intent in = new Intent(Intent.ACTION_INSERT, ContactsContract.Contacts.CONTENT_URI);
                if (s(r, "name").length() > 0) in.putExtra(ContactsContract.Intents.Insert.NAME, s(r, "name"));
                if (s(r, "phone").length() > 0) in.putExtra(ContactsContract.Intents.Insert.PHONE, s(r, "phone"));
                if (s(r, "email").length() > 0) in.putExtra(ContactsContract.Intents.Insert.EMAIL, s(r, "email"));
                start(in); return j();
            }
            case "share.file": return shareFile(r);
            case "oauth.start": try { return OAuth.start(ctx, r); } catch (IllegalArgumentException e) { throw new Err("D060", e.getMessage()); }
            case "oauth.complete": try { OAuth.complete(ctx, s(r, "name"), s(r, "pasted")); return j().put("ok", true); } catch (IllegalStateException e) { throw new Err("D061", e.getMessage()); }
            case "oauth.code": try { OAuth.completeWithCode(ctx, s(r, "name"), s(r, "code")); return j().put("ok", true); } catch (IllegalStateException e) { throw new Err("D061", e.getMessage()); }
            case "oauth.status": return OAuth.status(s(r, "name"));
            case "oauth.list": try { return j().put("items", OAuth.list(new Secrets(ctx))); } catch (Exception e) { throw new Err("D062", "Could not read the sign-in connections."); }
            case "oauth.delete": new Secrets(ctx).delete(s(r, "name")); return j().put("deleted", true);
            case "share.textfile": {
                String name = s(r, "name").replaceAll("[^\\p{L}\\p{N} ._()-]", "_"); if (name.length() == 0) name = "report.txt";
                ShareProvider.sweep(ctx);
                String id = Long.toHexString(System.nanoTime()) + Integer.toHexString((int) (Math.random() * 65535));
                File dir = new File(ShareProvider.dir(ctx), id); dir.mkdirs(); File out = new File(dir, name);
                try (java.io.FileOutputStream os = new java.io.FileOutputStream(out)) { os.write(s(r, "text").getBytes(java.nio.charset.Charset.forName("UTF-8"))); }
                Uri uri = ShareProvider.uriFor(id, name);
                Intent in = new Intent(Intent.ACTION_SEND); in.setType("text/plain"); in.putExtra(Intent.EXTRA_STREAM, uri);
                in.setClipData(android.content.ClipData.newRawUri(name, uri)); in.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                if (s(r, "subject").length() > 0) in.putExtra(Intent.EXTRA_SUBJECT, s(r, "subject"));
                Intent ch = Intent.createChooser(in, "Save or send"); ch.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION); start(ch);
                return j().put("name", name).put("opened", true);
            }
            case "share.text": {
                Intent in = new Intent(Intent.ACTION_SEND); in.setType("text/plain");
                in.putExtra(Intent.EXTRA_TEXT, req(r, "text", "Text"));
                if (s(r, "subject").length() > 0) in.putExtra(Intent.EXTRA_SUBJECT, s(r, "subject"));
                String pkg = s(r, "package").trim();
                if (pkg.length() > 0) { in.setPackage(pkg); start(in); } else start(Intent.createChooser(in, "Share"));
                return j();
            }
            case "email.compose": {
                Intent in = new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:"));
                in.putExtra(Intent.EXTRA_EMAIL, req(r, "to", "To").split("\\s*,\\s*"));
                in.putExtra(Intent.EXTRA_SUBJECT, s(r, "subject")); in.putExtra(Intent.EXTRA_TEXT, s(r, "body"));
                start(in); return j();
            }
            case "flashlight": return flashlight(r);
            case "volume.set": return volumeSet(r);
            case "volume.get": return volumeGet(r);
            case "audio.route": return audioRoute();
            case "ringer": return ringer(r);
            case "dnd": return dnd(r);
            case "brightness": return brightness(r);
            case "radio.set": return radioSet(r);
            case "state.read": return stateRead();
            case "settings.get": return settingsGet(r);
            case "settings.put": return settingsPut(r);
            case "power": return power(r);
            case "screen.wake": return screenWake(r);
            case "screen.state": return screenState();
            case "device.info": return deviceInfo();
            case "battery.details": return batteryDetails();
            case "wifi.info": return wifiInfo();
            case "bluetooth.paired": return btPaired();
            case "sensor.read": return sensorRead(r);
            case "location.get": return locationGet(r);
            case "tts.speak": return tts(r);
            case "sound.play": return soundPlay(r);
            case "sound.beep": return beep(r);
            case "audio.play": return audioPlay(r);
            case "media.key": return mediaKey(r);
            case "vibrate.pattern": return vibratePattern(r);
            case "app.open": return appOpen(r);
            case "app.list": return appList(r);
            case "usage.stats": return usageStats(r);
            case "overlay.show": return overlayShow(r);
            case "overlay.hide": return overlayHide();
            case "app.current": return appCurrent();
            case "app.info": return appInfo(r);
            case "app.stop": {
                need("android.permission.KILL_BACKGROUND_PROCESSES", "", "Stopping an app");
                ((ActivityManager) ctx.getSystemService(Context.ACTIVITY_SERVICE)).killBackgroundProcesses(req(r, "package", "App")); return j();
            }
            case "app.uninstall": { start(new Intent(Intent.ACTION_DELETE, Uri.parse("package:" + req(r, "package", "App")))); return j(); }
            case "app.store": { start(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + Uri.encode(req(r, "package", "App"))))); return j(); }
            case "settings.open": return settingsOpen(r);
            case "intent.send": return intentSend(r);
            case "alarm.set": return alarmSet(r);
            case "timer.set": {
                int sec = i(r, "seconds", 60); if (sec < 1 || sec > 86400) throw new Err("D011", "Seconds must be between 1 and 86400.");
                Intent in = new Intent(AlarmClock.ACTION_SET_TIMER).putExtra(AlarmClock.EXTRA_LENGTH, sec).putExtra(AlarmClock.EXTRA_MESSAGE, s(r, "label")).putExtra(AlarmClock.EXTRA_SKIP_UI, true);
                start(in); return j();
            }
            case "calendar.events": return calendarEvents(r);
            case "calendar.add": return calendarAdd(r);
            case "maps.open": {
                String q = req(r, "query", "Place");
                Uri u = "navigate".equals(s(r, "mode")) ? Uri.parse("google.navigation:q=" + Uri.encode(q)) : Uri.parse("geo:0,0?q=" + Uri.encode(q));
                start(new Intent(Intent.ACTION_VIEW, u)); return j();
            }
            case "file.write": { JSONObject o = Storage.write(ctx, r, s(r, "text").getBytes(java.nio.charset.Charset.forName("UTF-8")), r.optBoolean("append")); o.put("bytes", o.optLong("bytes")); return o; }
            case "file.save": return fileSave(r);
            case "camera.photo": return Capture.photo(ctx, r);
            case "mic.record": return Capture.record(ctx, r);
            case "mic.stop": Capture.stopRecording = true; return j();
            case "shizuku.status": return ShizukuLink.status(ctx);
            case "shizuku.request": return ShizukuLink.requestPermission(ctx);
            case "shizuku.setup": return ShizukuLink.setup(ctx, r);
            case "file.read": {
                if ("base64".equals(s(r, "as"))) {
                    byte[] raw = Storage.readAll(Storage.open(ctx, new JSONObject(r.toString())), 20L * 1024 * 1024);
                    return j().put("base64", android.util.Base64.encodeToString(raw, android.util.Base64.NO_WRAP)).put("bytes", raw.length);
                }
                String t = Storage.readText(ctx, r, i(r, "maxBytes", 0));
                return j().put("text", t).put("length", t.length());
            }
            case "file.exists": return Storage.exists(ctx, r);
            case "file.delete": return Storage.delete(ctx, r);
            case "file.list": return Storage.list(ctx, r);
            case "file.download": return fileDownload(r);
            case "wallpaper.set": return wallpaper(r);
            case "notif.list": return notifList(r);
            case "notif.reply": return notifOp("reply", r);
            case "notif.dismiss": return notifOp("dismiss", r);
            case "notif.open": return notifOp("open", r);
            case "notif.press": return notifOp("press", r);
            case "ui.global": return FlowAccess.op("global", r);
            case "ui.click": return FlowAccess.op("click", r);
            case "ui.type": return FlowAccess.op("type", r);
            case "ui.scroll": return FlowAccess.op("scroll", r);
            case "ui.read": return FlowAccess.op("read", r);
            case "ui.wait": return FlowAccess.op("wait", r);
            case "ping": return j();
            default: throw new Err("D404", "This version of Flow does not know the action “" + a + "”.");
        }
    }

    /* ------------------------------------------------------------------ communication */
    private static JSONObject smsSend(JSONObject r) throws Exception {
        need("android.permission.SEND_SMS", "sendSms", "Sending a text message");
        String to = number(s(r, "to")), text = req(r, "text", "Message");
        if (text.length() > 1000) throw new Err("D011", "A text message may be at most 1000 characters.");
        SmsManager sm = SmsManager.getDefault();
        ArrayList<String> parts = sm.divideMessage(text);
        if (parts.size() > 1) sm.sendMultipartTextMessage(to, null, parts, null, null); else sm.sendTextMessage(to, null, text, null, null);
        return j().put("to", to).put("parts", parts.size());
    }
    private static JSONObject smsRead(JSONObject r) throws Exception {
        need("android.permission.READ_SMS", "readSms", "Reading text messages");
        List<String> args = new ArrayList<String>(); StringBuilder w = new StringBuilder("1=1");
        if (s(r, "from").length() > 0) { w.append(" AND address LIKE ?"); args.add("%" + s(r, "from") + "%"); }
        if (s(r, "contains").length() > 0) { w.append(" AND body LIKE ?"); args.add("%" + s(r, "contains") + "%"); }
        String box = "sent".equals(s(r, "box")) ? "content://sms/sent" : "content://sms/inbox";
        int lim = Math.max(1, Math.min(100, i(r, "limit", 10)));
        JSONArray out = arr();
        Cursor c = ctx.getContentResolver().query(Uri.parse(box), new String[]{"address", "body", "date"}, w.toString(), args.toArray(new String[0]), "date DESC");
        if (c != null) try { while (c.moveToNext() && out.length() < lim) out.put(j().put("from", c.getString(0)).put("text", c.getString(1)).put("time", c.getLong(2))); } finally { c.close(); }
        return j().put("items", out).put("count", out.length());
    }
    private static JSONObject callControl(String method, int sdk, String perm) throws Exception {
        if (Build.VERSION.SDK_INT < sdk) throw new Err("D040", "This needs Android " + (sdk == 28 ? "9" : "8") + " or newer.");
        need(perm, "phoneActions", "Controlling a call");
        Object tm = ctx.getSystemService("telecom");
        Object res = tm.getClass().getMethod(method).invoke(tm);
        if (res instanceof Boolean) return j().put("done", ((Boolean) res).booleanValue());
        return j();
    }
    private static JSONObject callLog(JSONObject r) throws Exception {
        need("android.permission.READ_CALL_LOG", "calls", "Reading the call log");
        String kind = s(r, "kind"); List<String> args = new ArrayList<String>(); StringBuilder w = new StringBuilder("1=1");
        if (kind.equals("missed")) w.append(" AND type=3"); else if (kind.equals("incoming")) w.append(" AND type=1"); else if (kind.equals("outgoing")) w.append(" AND type=2");
        if (s(r, "number").length() > 0) { w.append(" AND number LIKE ?"); args.add("%" + s(r, "number") + "%"); }
        int lim = Math.max(1, Math.min(100, i(r, "limit", 10))); JSONArray out = arr();
        Cursor c = ctx.getContentResolver().query(CallLog.Calls.CONTENT_URI, new String[]{CallLog.Calls.NUMBER, CallLog.Calls.TYPE, CallLog.Calls.DATE, CallLog.Calls.DURATION, CallLog.Calls.CACHED_NAME}, w.toString(), args.toArray(new String[0]), CallLog.Calls.DATE + " DESC");
        if (c != null) try { while (c.moveToNext() && out.length() < lim) { int t = c.getInt(1); out.put(j().put("number", c.getString(0)).put("kind", t == 1 ? "incoming" : t == 2 ? "outgoing" : t == 3 ? "missed" : "other").put("time", c.getLong(2)).put("seconds", c.getLong(3)).put("name", c.getString(4) == null ? "" : c.getString(4))); } } finally { c.close(); }
        return j().put("items", out).put("count", out.length());
    }
    private static JSONObject contactsFind(JSONObject r) throws Exception {
        need("android.permission.READ_CONTACTS", "contacts", "Looking up contacts");
        String q = s(r, "query").trim(); int lim = Math.max(1, Math.min(100, i(r, "limit", 10))); JSONArray out = arr();
        String sel = q.length() == 0 ? null : ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " LIKE ? OR " + ContactsContract.CommonDataKinds.Phone.NUMBER + " LIKE ?";
        String[] args = q.length() == 0 ? null : new String[]{"%" + q + "%", "%" + q + "%"};
        Cursor c = ctx.getContentResolver().query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI, new String[]{ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER}, sel, args, ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC");
        if (c != null) try { while (c.moveToNext() && out.length() < lim) out.put(j().put("name", c.getString(0)).put("number", c.getString(1))); } finally { c.close(); }
        JSONObject o = j().put("items", out).put("count", out.length());
        if (out.length() > 0) o.put("first", out.get(0));
        return o;
    }

    /* ------------------------------------------------------------------ device control */
    private static JSONObject flashlight(JSONObject r) throws Exception {
        final CameraManager cm = (CameraManager) ctx.getSystemService(Context.CAMERA_SERVICE);
        String id = null;
        for (String c : cm.getCameraIdList()) { Boolean f = cm.getCameraCharacteristics(c).get(CameraCharacteristics.FLASH_INFO_AVAILABLE); if (f != null && f) { id = c; break; } }
        if (id == null) throw new Err("D050", "This phone has no flashlight.");
        if (!torchWatching) { torchWatching = true; cm.registerTorchCallback(new CameraManager.TorchCallback() { @Override public void onTorchModeChanged(String cid, boolean on) { torchOn = on; } }, main); sleep(200); }
        String mode = s(r, "mode"); boolean target;
        if (mode.equals("blink")) {
            int n = Math.max(1, Math.min(20, i(r, "times", 3))), ms = Math.max(80, Math.min(2000, i(r, "ms", 250)));
            for (int k = 0; k < n; k++) { cm.setTorchMode(id, true); sleep(ms); cm.setTorchMode(id, false); sleep(ms); }
            return j().put("on", false).put("blinks", n);
        }
        target = mode.equals("toggle") ? !torchOn : mode.equals("on");
        cm.setTorchMode(id, target); torchOn = target;
        int secs = i(r, "seconds", 0);
        if (target && secs > 0) { sleep(Math.min(secs, 600) * 1000L); cm.setTorchMode(id, false); torchOn = false; }
        return j().put("on", torchOn);
    }
    private static int stream(String n) throws Err {
        switch (n == null ? "" : n) { case "ring": return AudioManager.STREAM_RING; case "alarm": return AudioManager.STREAM_ALARM; case "notification": return AudioManager.STREAM_NOTIFICATION; case "call": return AudioManager.STREAM_VOICE_CALL; case "system": return AudioManager.STREAM_SYSTEM; default: return AudioManager.STREAM_MUSIC; }
    }
    private static JSONObject volumeSet(JSONObject r) throws Exception {
        AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        int st = stream(s(r, "stream")), max = am.getStreamMaxVolume(st);
        String act = s(r, "change");
        try {
            if (act.equals("mute")) am.adjustStreamVolume(st, AudioManager.ADJUST_MUTE, 0);
            else if (act.equals("unmute")) am.adjustStreamVolume(st, AudioManager.ADJUST_UNMUTE, 0);
            else { int p = Math.max(0, Math.min(100, i(r, "percent", 50))); am.setStreamVolume(st, Math.round(p * max / 100f), 0); }
        } catch (SecurityException e) { throw new Err("D060", "Android will not let Flow change this volume right now.", "Do Not Disturb is probably on. Allow “Do Not Disturb access” for Flow in Settings → Connections and access.", "dnd"); }
        return j().put("percent", Math.round(am.getStreamVolume(st) * 100f / max));
    }
    private static JSONObject volumeGet(JSONObject r) throws Exception {
        AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        int st = stream(s(r, "stream")), max = am.getStreamMaxVolume(st), v = am.getStreamVolume(st);
        return j().put("percent", Math.round(v * 100f / max)).put("level", v).put("max", max);
    }
    private static JSONObject ringer(JSONObject r) throws Exception {
        AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        String m = s(r, "mode");
        try { am.setRingerMode(m.equals("silent") ? AudioManager.RINGER_MODE_SILENT : m.equals("vibrate") ? AudioManager.RINGER_MODE_VIBRATE : AudioManager.RINGER_MODE_NORMAL); }
        catch (SecurityException e) { throw new Err("D060", "Android will not let Flow switch to that sound mode.", "Allow “Do Not Disturb access” for Flow in Settings → Connections and access.", "dnd"); }
        int now = am.getRingerMode();
        return j().put("mode", now == AudioManager.RINGER_MODE_SILENT ? "silent" : now == AudioManager.RINGER_MODE_VIBRATE ? "vibrate" : "normal");
    }
    private static JSONObject dnd(JSONObject r) throws Exception {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT < 23) throw new Err("D040", "Do Not Disturb control needs Android 6 or newer.");
        if (!nm.isNotificationPolicyAccessGranted()) throw new Err("D060", "Flow does not have Do Not Disturb access.", "Allow it in Settings → Connections and access.", "dnd");
        String m = s(r, "mode");
        int f = m.equals("off") ? NotificationManager.INTERRUPTION_FILTER_ALL : m.equals("priority") ? NotificationManager.INTERRUPTION_FILTER_PRIORITY : m.equals("alarms") ? NotificationManager.INTERRUPTION_FILTER_ALARMS : NotificationManager.INTERRUPTION_FILTER_NONE;
        nm.setInterruptionFilter(f);
        int now = nm.getCurrentInterruptionFilter();
        return j().put("mode", now == 1 ? "off" : now == 2 ? "priority" : now == 4 ? "alarms" : now == 3 ? "silence" : "unknown");
    }
    private static JSONObject brightness(JSONObject r) throws Exception {
        if (Build.VERSION.SDK_INT >= 23 && !Settings.System.canWrite(ctx)) throw new Err("D060", "Flow may not change system settings yet.", "Allow “Modify system settings” for Flow in Settings → Connections and access.", "writesettings");
        ContentResolver cr = ctx.getContentResolver();
        if (s(r, "mode").equals("auto")) { Settings.System.putInt(cr, Settings.System.SCREEN_BRIGHTNESS_MODE, Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC); return j().put("auto", true); }
        int p = Math.max(0, Math.min(100, i(r, "percent", 50)));
        Settings.System.putInt(cr, Settings.System.SCREEN_BRIGHTNESS_MODE, Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL);
        Settings.System.putInt(cr, Settings.System.SCREEN_BRIGHTNESS, Math.max(1, Math.round(p * 255f / 100f)));
        int to = i(r, "timeoutSeconds", 0); if (to > 0) Settings.System.putInt(cr, Settings.System.SCREEN_OFF_TIMEOUT, Math.min(to, 1800) * 1000);
        return j().put("percent", p);
    }
    private static JSONObject radioSet(JSONObject r) throws Exception {
        String what = s(r, "radio"); boolean on = onoff(r, "state"); String method = s(r, "method");
        boolean root = method.equals("root");
        if (!root) {
            if (what.equals("wifi")) {
                WifiManager wm = (WifiManager) ctx.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (Build.VERSION.SDK_INT < 29 && wm.setWifiEnabled(on)) return j().put("radio", "wifi").put("on", on);
                openPanel("wifi");
                return j().put("radio", "wifi").put("on", wm.isWifiEnabled()).put("changed", false).put("note", "Android 10 and newer do not let apps switch Wi-Fi. I opened the Wi-Fi panel instead. Choose “Root” to switch it silently on a rooted phone.");
            }
            if (what.equals("bluetooth")) {
                BluetoothAdapter ba = BluetoothAdapter.getDefaultAdapter();
                if (ba == null) throw new Err("D050", "This phone has no Bluetooth.");
                boolean ok = false;
                if (Build.VERSION.SDK_INT < 33) { try { ok = on ? ba.enable() : ba.disable(); } catch (SecurityException e) { ok = false; } }
                if (ok) return j().put("radio", "bluetooth").put("on", on);
                openPanel("bluetooth");
                return j().put("radio", "bluetooth").put("changed", false).put("note", "Android 13 and newer do not let apps switch Bluetooth. I opened Bluetooth settings instead. Choose “Root” to switch it silently on a rooted phone.");
            }
            throw new Err("D041", "Android does not let apps switch " + what + " by themselves.", "Choose the method “Root”, which needs a rooted phone, or use the “Open a settings page” step.");
        }
        String v = on ? "enable" : "disable";
        switch (what) {
            case "wifi": shell("svc wifi " + v, 15000); break;
            case "bluetooth": shell("svc bluetooth " + v, 15000); break;
            case "mobiledata": shell("svc data " + v, 15000); break;
            case "nfc": shell("svc nfc " + v, 15000); break;
            case "airplane": shell("cmd connectivity airplane-mode " + v + " 2>/dev/null || { settings put global airplane_mode_on " + (on ? 1 : 0) + "; am broadcast -a android.intent.action.AIRPLANE_MODE --ez state " + on + "; }", 15000); break;
            case "location": shell("settings put secure location_mode " + (on ? 3 : 0), 15000); break;
            case "hotspot": shell("cmd connectivity " + (on ? "start-tethering wifi" : "stop-tethering wifi"), 15000); break;
            default: throw new Err("D041", "Unknown radio “" + what + "”.");
        }
        return j().put("radio", what).put("on", on).put("method", "root");
    }
    private static void openPanel(String w) throws Err {
        String act = w.equals("wifi") ? (Build.VERSION.SDK_INT >= 29 ? "android.settings.panel.action.INTERNET_CONNECTIVITY" : Settings.ACTION_WIFI_SETTINGS) : Settings.ACTION_BLUETOOTH_SETTINGS;
        start(new Intent(act));
    }
    private static JSONObject stateRead() throws Exception {
        JSONObject o = j();
        WifiManager wm = (WifiManager) ctx.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        o.put("wifi", wm != null && wm.isWifiEnabled());
        BluetoothAdapter ba = null; try { ba = BluetoothAdapter.getDefaultAdapter(); o.put("bluetooth", ba != null && ba.isEnabled()); } catch (SecurityException e) { o.put("bluetooth", JSONObject.NULL); }
        o.put("airplane", Settings.Global.getInt(ctx.getContentResolver(), Settings.Global.AIRPLANE_MODE_ON, 0) == 1);
        o.put("mobileData", Settings.Global.getInt(ctx.getContentResolver(), "mobile_data", 0) == 1);
        LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
        o.put("location", lm.isProviderEnabled(LocationManager.GPS_PROVIDER) || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER));
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        o.put("powerSave", pm.isPowerSaveMode());
        if (Build.VERSION.SDK_INT >= 23) { NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE); int f = nm.getCurrentInterruptionFilter(); o.put("dnd", f != 1 && f != 0); }
        AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        int rm = am.getRingerMode(); o.put("ringer", rm == 0 ? "silent" : rm == 1 ? "vibrate" : "normal");
        try { Class<?> nf = Class.forName("android.nfc.NfcAdapter"); Object ad = nf.getMethod("getDefaultAdapter", Context.class).invoke(null, ctx); o.put("nfc", ad != null && (Boolean) nf.getMethod("isEnabled").invoke(ad)); } catch (Throwable t) { o.put("nfc", JSONObject.NULL); }
        o.put("torch", torchOn);
        return o;
    }
    private static JSONObject settingsGet(JSONObject r) throws Exception {
        String ns = s(r, "namespace"), k = req(r, "key", "Setting name"); ContentResolver cr = ctx.getContentResolver();
        String v = ns.equals("global") ? Settings.Global.getString(cr, k) : ns.equals("secure") ? Settings.Secure.getString(cr, k) : Settings.System.getString(cr, k);
        return j().put("value", v == null ? JSONObject.NULL : v).put("found", v != null);
    }
    private static JSONObject settingsPut(JSONObject r) throws Exception {
        String ns = s(r, "namespace"), k = req(r, "key", "Setting name"), v = s(r, "value"); ContentResolver cr = ctx.getContentResolver();
        if (!k.matches("^[A-Za-z0-9_.]{1,80}$")) throw new Err("D011", "That setting name has odd characters.");
        if (!s(r, "method").equals("root")) {
            try {
                boolean ok = ns.equals("global") ? Settings.Global.putString(cr, k, v) : ns.equals("secure") ? Settings.Secure.putString(cr, k, v) : Settings.System.putString(cr, k, v);
                return j().put("changed", ok);
            } catch (SecurityException e) {
                throw new Err("D060", "Android does not let Flow write the " + ns + " setting “" + k + "”.", ns.equals("system") ? "Allow “Modify system settings” in Settings → Connections and access." : "Choose method “Root”, or grant the permission once from a computer: adb shell pm grant app.flow android.permission.WRITE_SECURE_SETTINGS", ns.equals("system") ? "writesettings" : null);
            }
        }
        if (!v.matches("^[A-Za-z0-9_.:,@/ -]{0,200}$")) throw new Err("D011", "For safety, root settings values may only use letters, digits and _ . : , @ / -.");
        shell("settings put " + ns + " " + k + " '" + v + "'", 15000);
        return j().put("changed", true).put("method", "root");
    }
    private static JSONObject power(JSONObject r) throws Exception {
        String m = s(r, "mode");
        String cmd = m.equals("shutdown") ? "svc power shutdown" : m.equals("recovery") ? "svc power reboot recovery" : m.equals("lock") ? "input keyevent 223" : "svc power reboot";
        shell(cmd, 10000); return j().put("mode", m);
    }
    private static JSONObject screenWake(JSONObject r) throws Exception {
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        @SuppressWarnings("deprecation") PowerManager.WakeLock wl = pm.newWakeLock(PowerManager.FULL_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP | PowerManager.ON_AFTER_RELEASE, "flow:wake");
        wl.acquire(Math.max(1, Math.min(300, i(r, "seconds", 10))) * 1000L);
        return j().put("on", true);
    }
    @SuppressWarnings("deprecation")
    private static JSONObject audioRoute() throws Exception {
        AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        boolean wired = am.isWiredHeadsetOn(), bt = am.isBluetoothA2dpOn() || am.isBluetoothScoOn();
        return j().put("wired", wired).put("bluetooth", bt).put("headphones", wired || bt);
    }
    private static JSONObject screenState() {
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        android.app.KeyguardManager km = (android.app.KeyguardManager) ctx.getSystemService(Context.KEYGUARD_SERVICE);
        JSONObject o = j();
        try {
            o.put("on", pm.isInteractive()).put("locked", km.isKeyguardLocked());
            o.put("orientation", ctx.getResources().getConfiguration().orientation == 2 ? "landscape" : "portrait");
            o.put("brightness", Math.round(Settings.System.getInt(ctx.getContentResolver(), Settings.System.SCREEN_BRIGHTNESS, 0) * 100f / 255f));
            o.put("timeoutSeconds", Settings.System.getInt(ctx.getContentResolver(), Settings.System.SCREEN_OFF_TIMEOUT, 0) / 1000);
            android.util.DisplayMetrics dm = ctx.getResources().getDisplayMetrics(); o.put("width", dm.widthPixels).put("height", dm.heightPixels).put("density", dm.densityDpi);
        } catch (Exception e) { /* partial */ }
        return o;
    }

    /* ------------------------------------------------------------------ information */
    private static JSONObject deviceInfo() throws Exception {
        JSONObject o = j();
        o.put("manufacturer", Build.MANUFACTURER).put("model", Build.MODEL).put("device", Build.DEVICE).put("android", Build.VERSION.RELEASE).put("sdk", Build.VERSION.SDK_INT);
        o.put("language", Locale.getDefault().toString()).put("timezone", TimeZone.getDefault().getID());
        o.put("uptimeMinutes", SystemClock.elapsedRealtime() / 60000);
        ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo(); ((ActivityManager) ctx.getSystemService(Context.ACTIVITY_SERVICE)).getMemoryInfo(mi);
        o.put("ramTotalMB", mi.totalMem / 1048576).put("ramFreeMB", mi.availMem / 1048576).put("lowMemory", mi.lowMemory);
        StatFs st = new StatFs(Environment.getDataDirectory().getPath());
        o.put("storageTotalGB", Math.round(st.getTotalBytes() / 1.0737e7) / 100.0).put("storageFreeGB", Math.round(st.getAvailableBytes() / 1.0737e7) / 100.0);
        o.put("cpuCores", Runtime.getRuntime().availableProcessors());
        return o;
    }
    private static JSONObject batteryDetails() throws Exception {
        Intent b = ctx.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (b == null) throw new Err("D003", "The phone did not report its battery.");
        int lvl = b.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), sc = b.getIntExtra(BatteryManager.EXTRA_SCALE, 100), pl = b.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0), hl = b.getIntExtra(BatteryManager.EXTRA_HEALTH, 1), stt = b.getIntExtra(BatteryManager.EXTRA_STATUS, 1);
        String[] health = {"unknown", "unknown", "good", "overheat", "dead", "over voltage", "failure", "cold"};
        String[] status = {"unknown", "unknown", "charging", "discharging", "not charging", "full"};
        return j().put("level", Math.round(lvl * 100f / sc)).put("charging", stt == 2 || stt == 5).put("status", status[Math.max(0, Math.min(5, stt))])
            .put("plugged", pl == 0 ? "no" : pl == 1 ? "AC" : pl == 2 ? "USB" : pl == 4 ? "wireless" : "yes").put("health", health[Math.max(0, Math.min(7, hl))])
            .put("temperatureC", b.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) / 10.0).put("voltageMV", b.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 0)).put("technology", String.valueOf(b.getStringExtra(BatteryManager.EXTRA_TECHNOLOGY)));
    }
    private static String localIp() {
        try { for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) { if (ni.isLoopback() || !ni.isUp()) continue; for (InetAddress a : Collections.list(ni.getInetAddresses())) if (!a.isLoopbackAddress() && a.getAddress().length == 4) return a.getHostAddress(); } } catch (Exception e) { /* none */ }
        return "";
    }
    private static JSONObject wifiInfo() throws Exception {
        WifiManager wm = (WifiManager) ctx.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        JSONObject o = j().put("enabled", wm.isWifiEnabled()).put("ip", localIp());
        WifiInfo wi = wm.getConnectionInfo();
        if (wi != null && wi.getNetworkId() != -1) {
            String ssid = String.valueOf(wi.getSSID()).replace("\"", "");
            boolean hidden = ssid.equals("<unknown ssid>");
            o.put("connected", true).put("ssid", hidden ? "" : ssid).put("ssidHidden", hidden).put("signalDbm", wi.getRssi()).put("speedMbps", wi.getLinkSpeed());
            if (hidden) o.put("note", "Android only shows the network name when Flow has Location permission and Location is switched on.");
        } else o.put("connected", false).put("ssid", "");
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
            android.net.NetworkInfo ni = cm.getActiveNetworkInfo();
            boolean on = ni != null && ni.isConnected();
            String t = !on ? "none" : ni.getType() == android.net.ConnectivityManager.TYPE_WIFI ? "wifi" : ni.getType() == android.net.ConnectivityManager.TYPE_MOBILE ? "mobile" : "other";
            o.put("online", on).put("type", t);
        } catch (Exception e) { o.put("online", false).put("type", "unknown"); }
        return o;
    }
    private static JSONObject btPaired() throws Exception {
        if (Build.VERSION.SDK_INT >= 31) need("android.permission.BLUETOOTH_CONNECT", "bluetooth", "Listing Bluetooth devices");
        BluetoothAdapter ba = BluetoothAdapter.getDefaultAdapter(); if (ba == null) throw new Err("D050", "This phone has no Bluetooth.");
        JSONArray out = arr();
        for (BluetoothDevice d : ba.getBondedDevices()) out.put(j().put("name", String.valueOf(d.getName())).put("address", d.getAddress()));
        return j().put("items", out).put("count", out.length());
    }

    /* ------------------------------------------------------------------ sensors and location */
    private static JSONObject sensorRead(JSONObject r) throws Exception {
        String n = s(r, "sensor"); int t;
        switch (n) { case "light": t = Sensor.TYPE_LIGHT; break; case "proximity": t = Sensor.TYPE_PROXIMITY; break; case "pressure": t = Sensor.TYPE_PRESSURE; break; case "humidity": t = Sensor.TYPE_RELATIVE_HUMIDITY; break; case "temperature": t = Sensor.TYPE_AMBIENT_TEMPERATURE; break; case "gyroscope": t = Sensor.TYPE_GYROSCOPE; break; case "magnetic": t = Sensor.TYPE_MAGNETIC_FIELD; break; default: t = Sensor.TYPE_ACCELEROMETER; n = "accelerometer"; }
        final SensorManager sm = (SensorManager) ctx.getSystemService(Context.SENSOR_SERVICE);
        final Sensor sn = sm.getDefaultSensor(t);
        if (sn == null) throw new Err("D050", "This phone has no " + n + " sensor.");
        final CountDownLatch got = new CountDownLatch(1); final float[][] box = new float[1][];
        final SensorEventListener l = new SensorEventListener() {
            @Override public void onSensorChanged(SensorEvent e) { if (box[0] == null) { box[0] = e.values.clone(); got.countDown(); } }
            @Override public void onAccuracyChanged(Sensor s, int a) { }
        };
        onMain(new Callable<Object>() { public Object call() { sm.registerListener(l, sn, SensorManager.SENSOR_DELAY_NORMAL, main); return null; } });
        try { if (!got.await(Math.max(1, Math.min(10, i(r, "timeoutSeconds", 3))), TimeUnit.SECONDS)) throw new Err("D051", "The " + n + " sensor did not answer in time."); }
        finally { onMain(new Callable<Object>() { public Object call() { sm.unregisterListener(l); return null; } }); }
        float[] v = box[0]; JSONArray vals = arr(); for (float f : v) vals.put(Math.round(f * 1000) / 1000.0);
        JSONObject o = j().put("sensor", n).put("value", Math.round(v[0] * 1000) / 1000.0).put("values", vals);
        if (v.length >= 3 && (t == Sensor.TYPE_ACCELEROMETER || t == Sensor.TYPE_GYROSCOPE || t == Sensor.TYPE_MAGNETIC_FIELD)) o.put("x", v[0]).put("y", v[1]).put("z", v[2]);
        return o;
    }
    private static JSONObject locationGet(JSONObject r) throws Exception {
        need("android.permission.ACCESS_FINE_LOCATION", "location", "Reading the location");
        final LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
        long maxAge = Math.max(0, i(r, "maxAgeSeconds", 120)) * 1000L; Location best = null, anyLast = null;
        for (String p : lm.getProviders(true)) { Location l = lm.getLastKnownLocation(p); if (l != null && (best == null || l.getTime() > best.getTime())) best = l; }
        anyLast = best;
        if (best == null || System.currentTimeMillis() - best.getTime() > maxAge) {
            final CountDownLatch got = new CountDownLatch(1); final Location[] box = new Location[1];
            final LocationListener ll = new LocationListener() {
                @Override public void onLocationChanged(Location l) { box[0] = l; got.countDown(); }
                @Override public void onStatusChanged(String p, int s, Bundle b) { }
                @Override public void onProviderEnabled(String p) { }
                @Override public void onProviderDisabled(String p) { }
            };
            final boolean gps = lm.isProviderEnabled(LocationManager.GPS_PROVIDER), net = lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
            if (!gps && !net) { if (best == null) throw new Err("D052", "Location is switched off on this phone.", "Turn Location on in Android quick settings."); }
            else {
                onMain(new Callable<Object>() { public Object call() { if (net) lm.requestSingleUpdate(LocationManager.NETWORK_PROVIDER, ll, Looper.getMainLooper()); if (gps) lm.requestSingleUpdate(LocationManager.GPS_PROVIDER, ll, Looper.getMainLooper()); return null; } });
                try { got.await(Math.max(3, Math.min(90, i(r, "timeoutSeconds", 25))), TimeUnit.SECONDS); }
                finally { onMain(new Callable<Object>() { public Object call() { lm.removeUpdates(ll); return null; } }); }
                if (box[0] != null) best = box[0];
            }
        }
        boolean stale = false;
        if (best == null && anyLast != null) { best = anyLast; stale = true; }
        if (best == null) {
            boolean bgMissing = Build.VERSION.SDK_INT >= 29 && !has("android.permission.ACCESS_BACKGROUND_LOCATION");
            if (bgMissing) throw new Err("D053", "The phone gave no position. Android hides location from apps that are not on screen unless Flow may use it “all the time”.", "Open Flow → Settings → Connections and access, tap Allow next to “Location all the time”, and choose “Allow all the time”. Also check that Location is switched on.", "backgroundLocation");
            throw new Err("D053", "The phone could not work out where it is in time.", "Try near a window, raise the wait time, and check that Location is switched on.");
        }
        JSONObject o = j().put("lat", best.getLatitude()).put("lon", best.getLongitude()).put("accuracy", Math.round(best.getAccuracy())).put("provider", best.getProvider()).put("time", best.getTime());
        o.put("altitude", best.hasAltitude() ? best.getAltitude() : JSONObject.NULL).put("speed", best.hasSpeed() ? best.getSpeed() : JSONObject.NULL);
        if (stale) o.put("stale", true).put("note", "Could not get a fresh position, so this is the last one the phone remembers.");
        o.put("mapsUrl", "https://maps.google.com/?q=" + best.getLatitude() + "," + best.getLongitude());
        if (r.optBoolean("address")) {
            try { List<Address> a = new Geocoder(ctx, Locale.getDefault()).getFromLocation(best.getLatitude(), best.getLongitude(), 1); if (a != null && !a.isEmpty()) { Address x = a.get(0); StringBuilder sb = new StringBuilder(); for (int k = 0; k <= x.getMaxAddressLineIndex(); k++) { if (k > 0) sb.append(", "); sb.append(x.getAddressLine(k)); } o.put("address", sb.toString()).put("city", x.getLocality() == null ? "" : x.getLocality()).put("country", x.getCountryName() == null ? "" : x.getCountryName()); } else o.put("address", ""); }
            catch (Throwable t) { o.put("address", ""); }
        }
        return o;
    }

    /* ------------------------------------------------------------------ sound */
    private static JSONObject tts(JSONObject r) throws Exception {
        final String text = req(r, "text", "Text"); final String lang = s(r, "language"); final float rate = (float) Math.max(0.3, Math.min(3.0, dbl(r, "rate", 1.0)));
        if (text.length() > 3500) throw new Err("D011", "That is too long to read aloud (3500 characters at most).");
        final CountDownLatch ready = new CountDownLatch(1), done = new CountDownLatch(1); final int[] status = {-1};
        final TextToSpeech[] box = new TextToSpeech[1];
        onMain(new Callable<Object>() { public Object call() {
            box[0] = new TextToSpeech(ctx, new TextToSpeech.OnInitListener() { @Override public void onInit(int st) { status[0] = st; ready.countDown(); } });
            return null; } });
        try {
            if (!ready.await(10, TimeUnit.SECONDS) || status[0] != TextToSpeech.SUCCESS) throw new Err("D054", "This phone has no text-to-speech voice ready.", "Install or enable a speech engine in Android settings → Text-to-speech.");
            TextToSpeech t = box[0];
            if (lang.length() > 0) { int res = t.setLanguage(Locale.forLanguageTag(lang)); if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) throw new Err("D054", "No voice for the language “" + lang + "” is installed."); }
            t.setSpeechRate(rate);
            t.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String id) { }
                @Override public void onDone(String id) { done.countDown(); }
                @Override public void onError(String id) { done.countDown(); }
            });
            t.speak(text, TextToSpeech.QUEUE_FLUSH, null, "flow");
            done.await(Math.min(180, 10 + text.length() / 8), TimeUnit.SECONDS);
        } finally { final TextToSpeech t = box[0]; if (t != null) onMain(new Callable<Object>() { public Object call() { t.shutdown(); return null; } }); }
        return j().put("spoken", text.length());
    }
    private static JSONObject soundPlay(JSONObject r) throws Exception {
        String k = s(r, "kind"); int type = k.equals("ringtone") ? RingtoneManager.TYPE_RINGTONE : k.equals("alarm") ? RingtoneManager.TYPE_ALARM : RingtoneManager.TYPE_NOTIFICATION;
        Uri u = RingtoneManager.getDefaultUri(type); if (u == null) throw new Err("D050", "This phone has no default " + k + " sound.");
        Ringtone rt = RingtoneManager.getRingtone(ctx, u); if (rt == null) throw new Err("D050", "Could not load the sound.");
        int secs = Math.max(1, Math.min(60, i(r, "seconds", 3)));
        rt.play(); try { long end = System.currentTimeMillis() + secs * 1000L; while (System.currentTimeMillis() < end && rt.isPlaying()) sleep(100); } finally { rt.stop(); }
        return j();
    }
    private static JSONObject beep(JSONObject r) throws Exception {
        String k = s(r, "tone"); int tone = k.equals("ack") ? ToneGenerator.TONE_PROP_ACK : k.equals("alert") ? ToneGenerator.TONE_CDMA_ALERT_CALL_GUARD : k.equals("error") ? ToneGenerator.TONE_SUP_ERROR : ToneGenerator.TONE_PROP_BEEP;
        int ms = Math.max(100, Math.min(3000, i(r, "ms", 400)));
        ToneGenerator tg = new ToneGenerator(AudioManager.STREAM_MUSIC, Math.max(10, Math.min(100, i(r, "volume", 80))));
        try { tg.startTone(tone, ms); sleep(ms + 150); } finally { tg.release(); }
        return j();
    }
    private static JSONObject audioPlay(JSONObject r) throws Exception {
        String src = req(r, "source", "Sound"); final MediaPlayer mp = new MediaPlayer(); final CountDownLatch end = new CountDownLatch(1);
        try {
            if (src.matches("^https?://.*")) mp.setDataSource(src); else mp.setDataSource(files().resolve(src).getAbsolutePath());
            mp.setOnCompletionListener(new MediaPlayer.OnCompletionListener() { @Override public void onCompletion(MediaPlayer m) { end.countDown(); } });
            mp.setOnErrorListener(new MediaPlayer.OnErrorListener() { @Override public boolean onError(MediaPlayer m, int w, int x) { end.countDown(); return true; } });
            mp.prepare(); mp.start();
            if (r.optBoolean("wait", true)) end.await(Math.max(1, Math.min(600, i(r, "maxSeconds", 120))), TimeUnit.SECONDS);
            else sleep(500);
        } catch (java.io.IOException e) { throw new Err("D055", "Could not play that sound: " + e.getMessage()); }
        finally { if (r.optBoolean("wait", true)) mp.release(); }
        return j();
    }
    private static JSONObject mediaKey(JSONObject r) throws Exception {
        String k = s(r, "key"); int code;
        switch (k) { case "next": code = KeyEvent.KEYCODE_MEDIA_NEXT; break; case "previous": code = KeyEvent.KEYCODE_MEDIA_PREVIOUS; break; case "stop": code = KeyEvent.KEYCODE_MEDIA_STOP; break; case "play": code = KeyEvent.KEYCODE_MEDIA_PLAY; break; case "pause": code = KeyEvent.KEYCODE_MEDIA_PAUSE; break; case "forward": code = KeyEvent.KEYCODE_MEDIA_FAST_FORWARD; break; case "rewind": code = KeyEvent.KEYCODE_MEDIA_REWIND; break; default: code = KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE; }
        AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, code)); am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, code));
        return j().put("key", k);
    }
    private static JSONObject vibratePattern(JSONObject r) throws Exception {
        String[] parts = req(r, "pattern", "Pattern").split("[ ,]+"); List<Long> l = new ArrayList<Long>(); long total = 0;
        for (String p : parts) { if (!p.matches("\\d{1,5}")) throw new Err("D011", "The pattern must be numbers of milliseconds, like 0,200,100,200."); long v = Long.parseLong(p); total += v; l.add(v); }
        if (l.size() > 40 || total > 15000) throw new Err("D011", "That pattern is too long (40 numbers and 15 seconds at most).");
        long[] pat = new long[l.size()]; for (int k = 0; k < pat.length; k++) pat[k] = l.get(k);
        ((Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE)).vibrate(pat, -1);
        return j().put("ms", total);
    }

    /* ------------------------------------------------------------------ apps and system screens */
    private static JSONObject appOpen(JSONObject r) throws Exception {
        String pkg = req(r, "package", "App");
        PackageManager pm = ctx.getPackageManager();
        Intent in = pm.getLaunchIntentForPackage(pkg);
        if (in == null) {
            // not an exact package: match by app name or package start, so “Facebook” or “whatsapp” still work
            String q = pkg.toLowerCase(Locale.US).trim(); List<String[]> hits = new ArrayList<String[]>();
            for (String[] a : launchable()) { String nm = a[0].toLowerCase(Locale.US); if (nm.equals(q) || a[1].equalsIgnoreCase(q)) { hits.clear(); hits.add(a); break; } if (nm.contains(q) || a[1].toLowerCase(Locale.US).contains(q)) hits.add(a); }
            if (hits.size() == 1) { pkg = hits.get(0)[1]; in = pm.getLaunchIntentForPackage(pkg); }
            else if (hits.size() > 1) { StringBuilder sb = new StringBuilder(); for (int k = 0; k < hits.size() && k < 5; k++) sb.append(k > 0 ? ", " : "").append(hits.get(k)[0]); throw new Err("D022", "More than one app matches “" + pkg + "”: " + sb + ".", "Pick the app from the list in the step."); }
        }
        if (in == null) throw new Err("D022", "There is no app “" + pkg + "” on this phone.", "Tap Choose app in the step to pick one from the list.");
        start(in); return j().put("package", pkg);
    }
    /** Every app that has a launcher icon (including built-in ones like Facebook, Chrome or Camera): {label, package}. */
    private static List<String[]> launchable() {
        PackageManager pm = ctx.getPackageManager(); List<String[]> out = new ArrayList<String[]>(); java.util.HashSet<String> seen = new java.util.HashSet<String>();
        Intent li = new Intent(Intent.ACTION_MAIN); li.addCategory(Intent.CATEGORY_LAUNCHER);
        for (android.content.pm.ResolveInfo ri : pm.queryIntentActivities(li, 0)) { String p = ri.activityInfo.packageName; if (seen.add(p)) out.add(new String[]{String.valueOf(ri.loadLabel(pm)), p}); }
        Collections.sort(out, new java.util.Comparator<String[]>() { public int compare(String[] a, String[] b) { return a[0].compareToIgnoreCase(b[0]); } });
        return out;
    }
    private static JSONObject appList(JSONObject r) throws Exception {
        if (s(r, "which").equals("launchable")) {
            String q = s(r, "contains").toLowerCase(Locale.US); JSONArray out = arr();
            for (String[] a : launchable()) { if (q.length() > 0 && !a[0].toLowerCase(Locale.US).contains(q) && !a[1].toLowerCase(Locale.US).contains(q)) continue; out.put(j().put("name", a[0]).put("package", a[1])); }
            return j().put("items", out).put("count", out.length());
        }
        PackageManager pm = ctx.getPackageManager(); String q = s(r, "contains").toLowerCase(Locale.US); boolean all = s(r, "which").equals("all"); JSONArray out = arr();
        List<ApplicationInfo> apps = pm.getInstalledApplications(0);
        Collections.sort(apps, new java.util.Comparator<ApplicationInfo>() { public int compare(ApplicationInfo a, ApplicationInfo b) { return String.valueOf(a.loadLabel(ctx.getPackageManager())).compareToIgnoreCase(String.valueOf(b.loadLabel(ctx.getPackageManager()))); } });
        for (ApplicationInfo ai : apps) {
            boolean sys = (ai.flags & ApplicationInfo.FLAG_SYSTEM) != 0 && (ai.flags & ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) == 0;
            if (sys && !all) continue;
            String label = String.valueOf(ai.loadLabel(pm));
            if (q.length() > 0 && !label.toLowerCase(Locale.US).contains(q) && !ai.packageName.toLowerCase(Locale.US).contains(q)) continue;
            if (out.length() >= 300) break;
            out.put(j().put("name", label).put("package", ai.packageName));
        }
        return j().put("items", out).put("count", out.length());
    }

    /* ---------- App screen time and the app in front (needs "Usage access") ---------- */
    static boolean usageGranted() {
        try {
            android.app.AppOpsManager ao = (android.app.AppOpsManager) ctx.getSystemService(Context.APP_OPS_SERVICE);
            return ao.checkOpNoThrow("android:get_usage_stats", android.os.Process.myUid(), ctx.getPackageName()) == android.app.AppOpsManager.MODE_ALLOWED;
        } catch (Exception e) { return false; }
    }
    private static void needUsage() throws Err {
        if (!usageGranted()) throw new Err("D001", "Reading app screen time needs “Usage access” for Flow.", "Allow it in Flow → Settings → Connections and access, then run again.", "usage");
    }
    private static String appLabel(String pkg) {
        try { PackageManager pm = ctx.getPackageManager(); return String.valueOf(pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0))); } catch (Exception e) { return pkg; }
    }
    private static JSONObject usageStats(JSONObject r) throws Exception {
        needUsage();
        String pkg = s(r, "package").trim(); long now = System.currentTimeMillis(); long begin;
        if (s(r, "window").equals("minutes")) { int m = i(r, "minutes", 15); if (m < 1 || m > 10080) throw new Err("D011", "Minutes must be between 1 and 10080."); begin = now - m * 60000L; }
        else { java.util.Calendar c = java.util.Calendar.getInstance(); c.set(java.util.Calendar.HOUR_OF_DAY, 0); c.set(java.util.Calendar.MINUTE, 0); c.set(java.util.Calendar.SECOND, 0); c.set(java.util.Calendar.MILLISECOND, 0); begin = c.getTimeInMillis(); }
        android.app.usage.UsageStatsManager um = (android.app.usage.UsageStatsManager) ctx.getSystemService("usagestats");
        android.app.usage.UsageEvents ev = um.queryEvents(begin, now);
        java.util.HashMap<String, Long> open = new java.util.HashMap<String, Long>(), total = new java.util.HashMap<String, Long>(); java.util.HashMap<String, Integer> sessions = new java.util.HashMap<String, Integer>();
        java.util.HashMap<String, Long> lastBg = new java.util.HashMap<String, Long>(), lastUsed = new java.util.HashMap<String, Long>();
        android.app.usage.UsageEvents.Event e = new android.app.usage.UsageEvents.Event();
        // An app is "in front" while at least one of its screens (activities) is resumed. Tracking each screen avoids
        // counting hours when an app with several screens reports a stray "went to background" event.
        java.util.HashMap<String, java.util.HashSet<String>> live = new java.util.HashMap<String, java.util.HashSet<String>>(); java.util.HashSet<String> seen = new java.util.HashSet<String>();
        while (ev.hasNextEvent()) {
            ev.getNextEvent(e); String p = e.getPackageName(); int t = e.getEventType(); long ts = e.getTimeStamp(); String cls = String.valueOf(e.getClassName());
            if (t != 1 && t != 2) continue;
            java.util.HashSet<String> set = live.get(p); if (set == null) { set = new java.util.HashSet<String>(); live.put(p, set); }
            boolean first = seen.add(p);
            if (t == 1) {
                if (set.isEmpty()) { open.put(p, ts); Long lb = lastBg.get(p); if (lb == null || ts - lb > 30000L) sessions.put(p, (sessions.containsKey(p) ? sessions.get(p) : 0) + 1); }
                set.add(cls);
            } else {
                if (first && set.isEmpty()) { open.put(p, begin); set.add(cls); } // it was already open when the window began
                set.remove(cls);
                if (set.isEmpty() && open.containsKey(p)) { long st = open.remove(p); long d = Math.max(0, ts - st); total.put(p, (total.containsKey(p) ? total.get(p) : 0L) + d); lastBg.put(p, ts); lastUsed.put(p, ts); }
            }
        }
        for (java.util.Map.Entry<String, Long> en : open.entrySet()) { long d = Math.max(0, now - en.getValue()); total.put(en.getKey(), (total.containsKey(en.getKey()) ? total.get(en.getKey()) : 0L) + d); lastUsed.put(en.getKey(), now); }
        if (pkg.length() > 0) {
            long ms = total.containsKey(pkg) ? total.get(pkg) : 0L;
            return j().put("package", pkg).put("name", appLabel(pkg)).put("seconds", ms / 1000).put("minutes", Math.round(ms / 600.0) / 100.0).put("sessions", sessions.containsKey(pkg) ? sessions.get(pkg) : 0).put("inFront", open.containsKey(pkg)).put("lastUsedMs", lastUsed.containsKey(pkg) ? lastUsed.get(pkg) : 0L).put("sinceMs", begin);
        }
        java.util.List<java.util.Map.Entry<String, Long>> list = new java.util.ArrayList<java.util.Map.Entry<String, Long>>(total.entrySet());
        Collections.sort(list, new java.util.Comparator<java.util.Map.Entry<String, Long>>() { public int compare(java.util.Map.Entry<String, Long> a, java.util.Map.Entry<String, Long> b) { return Long.compare(b.getValue(), a.getValue()); } });
        JSONArray out = arr(); int n = 0;
        for (java.util.Map.Entry<String, Long> en : list) { if (en.getValue() < 1000 || n >= 30) continue; n++; out.put(j().put("package", en.getKey()).put("name", appLabel(en.getKey())).put("seconds", en.getValue() / 1000).put("minutes", Math.round(en.getValue() / 600.0) / 100.0)); }
        return j().put("items", out).put("count", out.length()).put("sinceMs", begin);
    }
    private static JSONObject appCurrent() throws Exception {
        needUsage();
        long now = System.currentTimeMillis();
        android.app.usage.UsageStatsManager um = (android.app.usage.UsageStatsManager) ctx.getSystemService("usagestats");
        android.app.usage.UsageEvents ev = um.queryEvents(now - 6 * 3600000L, now);
        android.app.usage.UsageEvents.Event e = new android.app.usage.UsageEvents.Event(); String cur = "";
        java.util.HashMap<String, java.util.HashSet<String>> live = new java.util.HashMap<String, java.util.HashSet<String>>();
        while (ev.hasNextEvent()) {
            ev.getNextEvent(e); int t = e.getEventType(); String p = e.getPackageName(); String cls = String.valueOf(e.getClassName());
            java.util.HashSet<String> set = live.get(p); if (set == null) { set = new java.util.HashSet<String>(); live.put(p, set); }
            if (t == 1) { set.add(cls); cur = p; }
            else if (t == 2) { set.remove(cls); if (set.isEmpty() && p.equals(cur)) cur = ""; }
        }
        return j().put("package", cur).put("name", cur.length() > 0 ? appLabel(cur) : "").put("none", cur.length() == 0);
    }

    /* ---------- Message over other apps (needs "Display over other apps") ---------- */
    private static volatile android.view.View overlayView;
    private static void overlayRemove() {
        final android.view.View v = overlayView; overlayView = null; if (v == null) return;
        try { ((android.view.WindowManager) ctx.getSystemService(Context.WINDOW_SERVICE)).removeView(v); } catch (Exception e) { /* already gone */ }
    }
    private static JSONObject overlayHide() throws Exception { onMain(new Callable<Object>() { public Object call() { overlayRemove(); return null; } }); return j(); }
    private static int dp(float v) { return Math.round(v * ctx.getResources().getDisplayMetrics().density); }
    private static JSONObject overlayShow(JSONObject r) throws Exception {
        if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(ctx)) throw new Err("D001", "Showing a message over other apps needs “Display over other apps” for Flow.", "Allow it in Flow → Settings → Connections and access, then run again.", "overlay");
        final String title = s(r, "title"), msg = req(r, "message", "Message");
        String bs = s(r, "buttons").trim(); final String[] btn = bs.length() == 0 ? new String[]{"OK"} : bs.split("\\s*,\\s*");
        if (btn.length > 3) throw new Err("D011", "At most 3 buttons.", "Shorten the list.");
        final boolean full = s(r, "style").equals("full"), wait = !"no".equals(s(r, "wait"));
        int to = i(r, "timeout", 0); if (to < 0 || to > 600) throw new Err("D011", "Time must be between 0 and 600 seconds."); final int timeout = to;
        final java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(1); final int[] chosen = {-1};
        onMain(new Callable<Object>() { public Object call() {
            overlayRemove();
            android.widget.LinearLayout box = new android.widget.LinearLayout(ctx); box.setOrientation(android.widget.LinearLayout.VERTICAL); box.setGravity(android.view.Gravity.CENTER_HORIZONTAL);
            box.setPadding(dp(24), dp(24), dp(24), dp(20));
            if (full) box.setBackgroundColor(0xF2111111); else { android.graphics.drawable.GradientDrawable g = new android.graphics.drawable.GradientDrawable(); g.setColor(0xFF1E1E1E); g.setCornerRadius(dp(18)); box.setBackground(g); }
            if (full) box.setGravity(android.view.Gravity.CENTER);
            if (title.length() > 0) { android.widget.TextView t = new android.widget.TextView(ctx); t.setText(title); t.setTextColor(0xFFFFFFFF); t.setTextSize(full ? 26 : 19); t.setTypeface(null, android.graphics.Typeface.BOLD); t.setGravity(android.view.Gravity.CENTER); t.setPadding(0, 0, 0, dp(10)); box.addView(t); }
            android.widget.TextView m = new android.widget.TextView(ctx); m.setText(msg); m.setTextColor(0xFFE6E6E6); m.setTextSize(full ? 18 : 16); m.setGravity(android.view.Gravity.CENTER); m.setPadding(0, 0, 0, dp(18)); box.addView(m);
            android.widget.LinearLayout row = new android.widget.LinearLayout(ctx); row.setOrientation(android.widget.LinearLayout.HORIZONTAL); row.setGravity(android.view.Gravity.CENTER);
            for (int k = 0; k < btn.length; k++) {
                final int idx = k; android.widget.Button b = new android.widget.Button(ctx); b.setText(btn[k]); b.setAllCaps(false);
                b.setOnClickListener(new android.view.View.OnClickListener() { public void onClick(android.view.View v) { chosen[0] = idx; overlayRemove(); latch.countDown(); } });
                android.widget.LinearLayout.LayoutParams lp = new android.widget.LinearLayout.LayoutParams(0, android.widget.LinearLayout.LayoutParams.WRAP_CONTENT, 1f); lp.setMargins(dp(4), 0, dp(4), 0); row.addView(b, lp);
            }
            box.addView(row, new android.widget.LinearLayout.LayoutParams(android.widget.LinearLayout.LayoutParams.MATCH_PARENT, android.widget.LinearLayout.LayoutParams.WRAP_CONTENT));
            int type = Build.VERSION.SDK_INT >= 26 ? 2038 : 2002; // TYPE_APPLICATION_OVERLAY / TYPE_PHONE
            android.view.WindowManager.LayoutParams lp = new android.view.WindowManager.LayoutParams(full ? android.view.WindowManager.LayoutParams.MATCH_PARENT : dp(320), full ? android.view.WindowManager.LayoutParams.MATCH_PARENT : android.view.WindowManager.LayoutParams.WRAP_CONTENT, type,
                android.view.WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | android.view.WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN, android.graphics.PixelFormat.TRANSLUCENT);
            lp.gravity = android.view.Gravity.CENTER;
            ((android.view.WindowManager) ctx.getSystemService(Context.WINDOW_SERVICE)).addView(box, lp); overlayView = box; return null;
        } });
        if (!wait) return j().put("shown", true).put("button", "").put("index", -1).put("timedOut", false);
        boolean ok = latch.await(timeout > 0 ? timeout : 300, TimeUnit.SECONDS);
        if (!ok) { onMain(new Callable<Object>() { public Object call() { overlayRemove(); return null; } }); }
        return j().put("shown", true).put("button", ok && chosen[0] >= 0 ? btn[chosen[0]] : "").put("index", ok ? chosen[0] : -1).put("timedOut", !ok);
    }
    private static JSONObject appInfo(JSONObject r) throws Exception {
        String pkg = req(r, "package", "App");
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(pkg, 0);
            return j().put("installed", true).put("name", String.valueOf(pi.applicationInfo.loadLabel(ctx.getPackageManager()))).put("version", String.valueOf(pi.versionName)).put("installedAt", pi.firstInstallTime).put("updatedAt", pi.lastUpdateTime).put("enabled", pi.applicationInfo.enabled);
        } catch (PackageManager.NameNotFoundException e) { return j().put("installed", false); }
    }
    private static JSONObject settingsOpen(JSONObject r) throws Exception {
        String p = s(r, "page"), act;
        switch (p) {
            case "wifi": act = Settings.ACTION_WIFI_SETTINGS; break;
            case "internet": act = Build.VERSION.SDK_INT >= 29 ? "android.settings.panel.action.INTERNET_CONNECTIVITY" : Settings.ACTION_WIRELESS_SETTINGS; break;
            case "bluetooth": act = Settings.ACTION_BLUETOOTH_SETTINGS; break;
            case "airplane": act = Settings.ACTION_AIRPLANE_MODE_SETTINGS; break;
            case "location": act = Settings.ACTION_LOCATION_SOURCE_SETTINGS; break;
            case "display": act = Settings.ACTION_DISPLAY_SETTINGS; break;
            case "sound": act = Settings.ACTION_SOUND_SETTINGS; break;
            case "battery": act = Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS; break;
            case "battery_saver": act = "android.settings.BATTERY_SAVER_SETTINGS"; break;
            case "apps": act = Settings.ACTION_APPLICATION_SETTINGS; break;
            case "storage": act = Settings.ACTION_INTERNAL_STORAGE_SETTINGS; break;
            case "data_usage": act = Settings.ACTION_DATA_ROAMING_SETTINGS; break;
            case "accessibility": act = Settings.ACTION_ACCESSIBILITY_SETTINGS; break;
            case "notification_access": act = "android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS"; break;
            case "dnd_access": act = Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS; break;
            case "date": act = Settings.ACTION_DATE_SETTINGS; break;
            case "language": act = Settings.ACTION_LOCALE_SETTINGS; break;
            case "nfc": act = Settings.ACTION_NFC_SETTINGS; break;
            case "security": act = Settings.ACTION_SECURITY_SETTINGS; break;
            case "developer": act = Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS; break;
            case "vpn": act = "android.net.vpn.SETTINGS"; break;
            case "cast": act = Settings.ACTION_CAST_SETTINGS; break;
            case "hotspot": { Intent in = new Intent(); in.setClassName("com.android.settings", "com.android.settings.TetherSettings"); start(in); return j(); }
            case "usage_access": { start(new Intent("android.settings.USAGE_ACCESS_SETTINGS")); return j(); }
            case "overlay": { start(new Intent("android.settings.action.MANAGE_OVERLAY_PERMISSION", Uri.parse("package:" + ctx.getPackageName()))); return j(); }
            case "write_settings": { start(new Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, Uri.parse("package:" + ctx.getPackageName()))); return j(); }
            case "app_details": { start(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + (s(r, "package").length() > 0 ? s(r, "package") : ctx.getPackageName())))); return j(); }
            default: act = Settings.ACTION_SETTINGS;
        }
        start(new Intent(act)); return j().put("page", p);
    }
    private static JSONObject intentSend(JSONObject r) throws Exception {
        String action = req(r, "intentAction", "Action"), kind = s(r, "kind");
        Intent in = new Intent(action);
        String data = s(r, "data"), type = s(r, "mime"), pkg = s(r, "package"), comp = s(r, "component");
        if (data.length() > 0 && type.length() > 0) in.setDataAndType(Uri.parse(data), type); else if (data.length() > 0) in.setData(Uri.parse(data)); else if (type.length() > 0) in.setType(type);
        if (pkg.length() > 0) in.setPackage(pkg);
        if (comp.length() > 0) { String[] c = comp.split("/", 2); if (c.length != 2) throw new Err("D011", "A component looks like com.example.app/com.example.app.Screen."); in.setComponent(new ComponentName(c[0], c[1].startsWith(".") ? c[0] + c[1] : c[1])); }
        JSONObject ex = r.optJSONObject("extras");
        if (ex != null) { java.util.Iterator<String> it = ex.keys(); while (it.hasNext()) { String key = it.next(); String raw = ex.optString(key, ""); String name = key, ty = "string"; int k = key.indexOf(':'); if (k > 0) { name = key.substring(0, k); ty = key.substring(k + 1); }
            try { if (ty.equals("int")) in.putExtra(name, Integer.parseInt(raw.trim())); else if (ty.equals("long")) in.putExtra(name, Long.parseLong(raw.trim())); else if (ty.equals("bool")) in.putExtra(name, Boolean.parseBoolean(raw.trim())); else if (ty.equals("double")) in.putExtra(name, Double.parseDouble(raw.trim())); else in.putExtra(name, raw); }
            catch (NumberFormatException e) { throw new Err("D011", "Extra “" + name + "” is not a valid " + ty + "."); } } }
        if (kind.equals("broadcast")) { ctx.sendBroadcast(in); }
        else if (kind.equals("service")) { ctx.startService(in); }
        else start(in);
        return j().put("sent", true);
    }
    private static JSONObject alarmSet(JSONObject r) throws Exception {
        int h = i(r, "hour", 7), m = i(r, "minute", 0); if (h < 0 || h > 23 || m < 0 || m > 59) throw new Err("D011", "Hour must be 0–23 and minute 0–59.");
        Intent in = new Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, h).putExtra(AlarmClock.EXTRA_MINUTES, m).putExtra(AlarmClock.EXTRA_MESSAGE, s(r, "label")).putExtra(AlarmClock.EXTRA_SKIP_UI, true);
        String days = s(r, "days");
        if (days.length() > 0) { ArrayList<Integer> d = new ArrayList<Integer>(); String[] names = {"sun", "mon", "tue", "wed", "thu", "fri", "sat"}; for (String p : days.toLowerCase(Locale.US).split("[ ,]+")) for (int k = 0; k < 7; k++) if (p.startsWith(names[k])) d.add(Calendar.SUNDAY + k); if (!d.isEmpty()) in.putIntegerArrayListExtra(AlarmClock.EXTRA_DAYS, d); }
        start(in); return j().put("time", String.format(Locale.US, "%02d:%02d", h, m));
    }

    /* ------------------------------------------------------------------ calendar */
    private static JSONObject calendarEvents(JSONObject r) throws Exception {
        need("android.permission.READ_CALENDAR", "calendar", "Reading the calendar");
        long from = System.currentTimeMillis(), to = from + Math.max(1, Math.min(365, i(r, "days", 7))) * 86400000L; int lim = Math.max(1, Math.min(100, i(r, "limit", 20))); JSONArray out = arr();
        Uri.Builder b = CalendarContract.Instances.CONTENT_URI.buildUpon(); android.content.ContentUris.appendId(b, from); android.content.ContentUris.appendId(b, to);
        Cursor c = ctx.getContentResolver().query(b.build(), new String[]{CalendarContract.Instances.TITLE, CalendarContract.Instances.BEGIN, CalendarContract.Instances.END, CalendarContract.Instances.EVENT_LOCATION, CalendarContract.Instances.ALL_DAY}, null, null, CalendarContract.Instances.BEGIN + " ASC");
        if (c != null) try { while (c.moveToNext() && out.length() < lim) out.put(j().put("title", String.valueOf(c.getString(0))).put("start", c.getLong(1)).put("end", c.getLong(2)).put("location", c.getString(3) == null ? "" : c.getString(3)).put("allDay", c.getInt(4) == 1)); } finally { c.close(); }
        JSONObject o = j().put("items", out).put("count", out.length()); if (out.length() > 0) o.put("next", out.get(0)); return o;
    }
    private static JSONObject calendarAdd(JSONObject r) throws Exception {
        need("android.permission.WRITE_CALENDAR", "calendar", "Adding a calendar event");
        String title = req(r, "title", "Title"); long start = (long) dbl(r, "start", 0); if (start <= 0) throw new Err("D011", "The start time is missing.");
        long end = start + Math.max(1, Math.min(1440, i(r, "minutes", 60))) * 60000L; long cal = -1;
        Cursor c = ctx.getContentResolver().query(CalendarContract.Calendars.CONTENT_URI, new String[]{CalendarContract.Calendars._ID}, CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL + ">=500 AND " + CalendarContract.Calendars.VISIBLE + "=1", null, CalendarContract.Calendars.IS_PRIMARY + " DESC");
        if (c != null) try { if (c.moveToFirst()) cal = c.getLong(0); } finally { c.close(); }
        if (cal < 0) throw new Err("D056", "No calendar on this phone can take new events.", "Sign in to a calendar account in Android settings first.");
        ContentValues v = new ContentValues(); v.put(CalendarContract.Events.CALENDAR_ID, cal); v.put(CalendarContract.Events.TITLE, title); v.put(CalendarContract.Events.DTSTART, start); v.put(CalendarContract.Events.DTEND, end);
        v.put(CalendarContract.Events.EVENT_TIMEZONE, TimeZone.getDefault().getID()); v.put(CalendarContract.Events.DESCRIPTION, s(r, "notes")); v.put(CalendarContract.Events.EVENT_LOCATION, s(r, "location"));
        Uri u = ctx.getContentResolver().insert(CalendarContract.Events.CONTENT_URI, v); if (u == null) throw new Err("D056", "The calendar refused the event.");
        long id = Long.parseLong(u.getLastPathSegment()); int rem = i(r, "reminderMinutes", -1);
        if (rem >= 0) { ContentValues rv = new ContentValues(); rv.put(CalendarContract.Reminders.EVENT_ID, id); rv.put(CalendarContract.Reminders.MINUTES, rem); rv.put(CalendarContract.Reminders.METHOD, CalendarContract.Reminders.METHOD_ALERT); ctx.getContentResolver().insert(CalendarContract.Reminders.CONTENT_URI, rv); }
        return j().put("id", id);
    }

    /* ------------------------------------------------------------------ files and wallpaper */
    private static JSONObject fileDownload(JSONObject r) throws Exception {
        String url = req(r, "url", "Address"); String path = req(r, "path", "File");
        if (!url.matches("^https?://.*")) throw new Err("D011", "The address must start with http:// or https://.");
        URL u = new URL(url);
        if (!r.optBoolean("allowPrivate")) for (InetAddress a : InetAddress.getAllByName(u.getHost())) if (Http.isPrivate(a)) throw new Err("D012", "That address is on your private network.", "Turn on “Allow private network addresses” in Settings.");
        File tmp = File.createTempFile("dl", ".tmp", ctx.getCacheDir());
        HttpURLConnection c = (HttpURLConnection) u.openConnection(); c.setConnectTimeout(15000); c.setReadTimeout(60000); c.setInstanceFollowRedirects(true);
        long max = 50L * 1024 * 1024, n = 0;
        try {
            if (c.getResponseCode() / 100 != 2) throw new Err("D013", "The server answered " + c.getResponseCode() + ".");
            try (InputStream in = c.getInputStream(); FileOutputStream fo = new FileOutputStream(tmp)) { byte[] b = new byte[16384]; int k; while ((k = in.read(b)) > 0) { n += k; if (n > max) throw new Err("D014", "The file is bigger than 50 MB."); fo.write(b, 0, k); } }
            byte[] data = new byte[(int) n]; try (java.io.FileInputStream fi = new java.io.FileInputStream(tmp)) { int off = 0, k; while (off < data.length && (k = fi.read(data, off, data.length - off)) > 0) off += k; }
            JSONObject w = new JSONObject(r.toString()); w.put("mime", guessMime(path));
            JSONObject o = Storage.write(ctx, w, data, false); o.put("bytes", n); return o;
        } finally { c.disconnect(); tmp.delete(); }
    }
    private static String guessMime(String name) {
        String e = name.indexOf('.') >= 0 ? name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.US) : "";
        String m = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(e); return m == null ? "application/octet-stream" : m;
    }
    /** Save data the workflow built (text, CSV, Markdown, JSON, or a PDF from blocks) to Flow's folder, Downloads, Documents or a chosen folder. */
    private static JSONObject fileSave(JSONObject r) throws Exception {
        String fmt = s(r, "format"); byte[] data;
        if (fmt.equals("pdf")) {
            JSONArray blocks = r.optJSONArray("blocks"); if (blocks == null) throw new Err("D070", "There was nothing to put in the PDF.");
            data = PdfMaker.build(blocks);
        } else if (fmt.equals("bytes")) {
            try { data = android.util.Base64.decode(s(r, "base64"), android.util.Base64.DEFAULT); } catch (IllegalArgumentException x) { throw new Err("D070", "That is not valid base64 data."); }
        } else data = s(r, "text").getBytes(java.nio.charset.Charset.forName("UTF-8"));
        if (!r.has("mime") || s(r, "mime").length() == 0) r.put("mime", guessMime(s(r, "path")));
        JSONObject o = Storage.write(ctx, r, data, false); o.put("bytes", (long) data.length); return o;
    }
    private static JSONObject wallpaper(JSONObject r) throws Exception {
        byte[] raw;
        { JSONObject q = new JSONObject(r.toString()); raw = Storage.readAll(Storage.open(ctx, q), 40L * 1024 * 1024); }
        BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true; BitmapFactory.decodeByteArray(raw, 0, raw.length, o);
        int sample = 1; while (o.outWidth / sample > 3000 || o.outHeight / sample > 3000) sample *= 2;
        o = new BitmapFactory.Options(); o.inSampleSize = sample; Bitmap bm = BitmapFactory.decodeByteArray(raw, 0, raw.length, o);
        if (bm == null) throw new Err("D057", "That file is not an image Android can read.", "Pick a .jpg or .png image.");
        WallpaperManager wm = WallpaperManager.getInstance(ctx); String which = s(r, "which");
        if (Build.VERSION.SDK_INT >= 24 && !which.equals("both") && which.length() > 0) {
            wm.getClass().getMethod("setBitmap", Bitmap.class, android.graphics.Rect.class, boolean.class, int.class).invoke(wm, bm, null, true, which.equals("lock") ? 2 : 1);
        } else wm.setBitmap(bm);
        return j().put("set", true);
    }

    /* ------------------------------------------------------------------ other apps' notifications */
    private static JSONObject notifList(JSONObject r) throws Exception { return FlowNotificationListener.list(s(r, "package"), i(r, "limit", 20)); }
    private static JSONObject notifOp(String op, JSONObject r) throws Exception { return FlowNotificationListener.operate(op, r); }
}

package app.flow;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.Charset;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * Minimal read-only IMAP client for the "email received" trigger. It never changes the mailbox
 * (EXAMINE + BODY.PEEK) and tracks progress by UID, so the same mail is never reported twice.
 */
final class Mail {
    private static final Charset LATIN1 = Charset.forName("ISO-8859-1");
    private static final Charset UTF8 = Charset.forName("UTF-8");
    static final int MAX_MESSAGES = 25;
    static final int PART_BYTES = 65536, FILE_BYTES = 14 * 1024 * 1024;

    static final class Msg {
        long uid; String from = "", fromName = "", subject = "", date = "", text = "", messageId = ""; boolean attachments; final List<JSONObject> files = new ArrayList<JSONObject>();
    }
    static final class Result {
        long uidValidity, uidNext, cursor; final List<Msg> messages = new ArrayList<Msg>();
    }
    static final class MailError extends Exception {
        final String code; MailError(String code, String msg) { super(msg); this.code = code; }
    }

    /* ---------------- bridge entry ---------------- */
    static String request(JSONObject req, Secrets secrets, android.content.Context ctx) {
        try {
            String pass = secrets.get(req.getString("passwordSecret"));
            if (pass == null) return Http.error("HSECRET", "The secret \"" + req.optString("passwordSecret") + "\" is not stored on this phone. Add it in Settings → Secrets.", null);
            Result r = fetch(req.getString("host"), req.optInt("port", 993), req.optBoolean("ssl", true), req.optBoolean("allowPrivate", false),
                    req.getString("user"), pass, req.optString("folder", "INBOX"), req.optBoolean("baseline", false),
                    req.optLong("afterUid", 0), req.optString("from", ""), req.optString("subject", ""), req.optLong("uidValidity", 0), req.optBoolean("saveFiles", false), ctx);
            JSONObject o = new JSONObject();
            o.put("ok", true); o.put("uidValidity", r.uidValidity); o.put("uidNext", r.uidNext); o.put("cursor", r.cursor);
            JSONArray a = new JSONArray();
            for (Msg m : r.messages) {
                JSONObject j = new JSONObject();
                j.put("uid", m.uid); j.put("from", m.from); j.put("fromName", m.fromName); j.put("subject", m.subject);
                j.put("date", m.date); j.put("text", m.text); j.put("messageId", m.messageId); j.put("attachments", m.attachments); JSONArray fa = new JSONArray(); for (JSONObject fo : m.files) fa.put(fo); j.put("files", fa);
                a.put(j);
            }
            o.put("messages", a);
            return o.toString();
        } catch (MailError e) { return Http.error(e.code, e.getMessage(), null);
        } catch (Exception e) { return Http.error("MNET", "Mail error: " + e.getClass().getSimpleName() + (e.getMessage() != null ? " - " + e.getMessage() : ""), null); }
    }

    /* ---------------- IMAP ---------------- */
    private static final class Conn {
        final Socket sock; final InputStream in; final OutputStream out; int tag = 0;
        Conn(Socket s) throws Exception { sock = s; in = s.getInputStream(); out = s.getOutputStream(); }
        String line() throws Exception {
            ByteArrayOutputStream b = new ByteArrayOutputStream(); int c;
            while ((c = in.read()) >= 0) { if (c == '\n') break; if (c != '\r') b.write(c); if (b.size() > 1 << 20) throw new MailError("M500", "The mail server sent an unreasonably long line."); }
            if (c < 0 && b.size() == 0) throw new MailError("M501", "The mail server closed the connection.");
            return new String(b.toByteArray(), LATIN1);
        }
        byte[] literal(int n) throws Exception {
            if (n > 4 << 20) throw new MailError("M502", "The mail server sent a message part that is too large.");
            byte[] buf = new byte[n]; int off = 0; while (off < n) { int k = in.read(buf, off, n - off); if (k < 0) throw new MailError("M501", "The mail server closed the connection."); off += k; }
            return buf;
        }
        /** Sends a command and returns untagged text (literals inlined as ISO-8859-1) until the tagged answer. */
        String cmd(String text) throws Exception {
            String t = "A" + (++tag);
            out.write((t + " " + text + "\r\n").getBytes(LATIN1)); out.flush();
            StringBuilder all = new StringBuilder();
            while (true) {
                String l = line();
                Matcher lit = Pattern.compile("\\{(\\d+)\\}$").matcher(l);
                if (lit.find()) { all.append(l).append('\n'); all.append(new String(literal(Integer.parseInt(lit.group(1))), LATIN1)); l = line(); all.append(l).append('\n'); if (!l.startsWith(t + " ")) continue; }
                if (l.startsWith(t + " ")) {
                    String rest = l.substring(t.length() + 1);
                    if (!rest.toUpperCase(Locale.US).startsWith("OK")) throw new MailError(rest.toUpperCase(Locale.US).startsWith("NO") && text.startsWith("LOGIN") ? "M401" : "M400", text.startsWith("LOGIN") ? "The mail server refused the login: " + rest.replaceFirst("^(NO|BAD)\\s*", "") : "The mail server said: " + rest);
                    return all.toString();
                }
                all.append(l).append('\n');
            }
        }
    }

    static String q(String s) throws MailError {
        if (s.indexOf('\r') >= 0 || s.indexOf('\n') >= 0 || s.indexOf('\0') >= 0) throw new MailError("M003", "Mail settings cannot contain line breaks.");
        return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
    }

    static Result fetch(String host, int port, boolean ssl, boolean allowPrivate, String user, String pass, String folder, boolean baseline,
                        long afterUid, String fromF, String subjF, long knownValidity, boolean saveFiles, android.content.Context ctx) throws Exception {
        boolean loop = false;
        InetAddress[] addrs = InetAddress.getAllByName(host);
        for (InetAddress a : addrs) { if (a.isLoopbackAddress()) loop = true; if (Http.isPrivate(a) && !allowPrivate) throw new MailError("M403", host + " is a private or local network address. Allow private networks in Settings to use it."); }
        if (!ssl && !(loop && allowPrivate)) throw new MailError("M004", "Unencrypted mail connections are not allowed. Use SSL (port 993).");
        Socket raw = new Socket(); raw.connect(new InetSocketAddress(host, port), 15000); raw.setSoTimeout(25000);
        Socket s = raw;
        if (ssl) {
            SSLSocket ss = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault()).createSocket(raw, host, port, true);
            ss.startHandshake();
            HostnameVerifier hv = HttpsURLConnection.getDefaultHostnameVerifier();
            if (!hv.verify(host, ss.getSession())) { ss.close(); throw new MailError("M402", "The mail server's certificate does not match " + host + "."); }
            s = ss;
        }
        Conn c = new Conn(s);
        try {
            c.line(); // greeting
            c.cmd("LOGIN " + q(user) + " " + q(pass));
            String sel = c.cmd("EXAMINE " + q(folder));
            Result r = new Result();
            r.uidValidity = firstLong(sel, "UIDVALIDITY (\\d+)"); r.uidNext = firstLong(sel, "UIDNEXT (\\d+)");
            if (r.uidNext <= 0) throw new MailError("M404", "The mail server did not report UIDNEXT for \"" + folder + "\".");
            r.cursor = r.uidNext;
            if (baseline || (knownValidity != 0 && r.uidValidity != knownValidity)) { c.cmd("LOGOUT"); return r; }
            if (afterUid + 1 >= r.uidNext) { c.cmd("LOGOUT"); return r; }
            String found = c.cmd("UID SEARCH UID " + (afterUid + 1) + ":" + (r.uidNext - 1));
            List<Long> uids = new ArrayList<Long>();
            Matcher m = Pattern.compile("\\* SEARCH([\\d ]*)").matcher(found);
            if (m.find()) for (String t : m.group(1).trim().split("\\s+")) if (t.length() > 0) { long u = Long.parseLong(t); if (u > afterUid && u < r.uidNext) uids.add(u); }
            java.util.Collections.sort(uids);
            boolean more = uids.size() > MAX_MESSAGES;
            for (int i = 0; i < uids.size() && i < MAX_MESSAGES; i++) {
                long u = uids.get(i);
                String resp = c.cmd("UID FETCH " + u + " (BODY.PEEK[]<0." + (saveFiles ? FILE_BYTES : PART_BYTES) + ">)");
                int nl = resp.indexOf('\n'); int lastBrace = resp.indexOf('}'); if (nl < 0 || lastBrace < 0) continue;
                String body = resp.substring(lastBrace + 2); int endParen = body.lastIndexOf("\n)"); if (endParen > 0) body = body.substring(0, endParen);
                Msg msg = parseMessage(body); msg.uid = u;
                if (matches(msg, fromF, subjF)) { attach(msg, body, saveFiles, ctx); r.messages.add(msg); }
                if (more && i == MAX_MESSAGES - 1) r.cursor = u + 1;
            }
            c.cmd("LOGOUT");
            return r;
        } finally { try { s.close(); } catch (Exception e) { /* ignore */ } }
    }

    private static boolean matches(Msg m, String from, String subj) {
        if (from != null && from.trim().length() > 0 && !(m.from + " " + m.fromName).toLowerCase(Locale.ROOT).contains(from.trim().toLowerCase(Locale.ROOT))) return false;
        if (subj != null && subj.trim().length() > 0 && !m.subject.toLowerCase(Locale.ROOT).contains(subj.trim().toLowerCase(Locale.ROOT))) return false;
        return true;
    }
    private static long firstLong(String s, String re) { Matcher m = Pattern.compile(re).matcher(s); return m.find() ? Long.parseLong(m.group(1)) : 0; }

    /* ---------------- attachments ---------------- */
    static final class Att { String name = "attachment", mime = "application/octet-stream", cte = "7bit", body = ""; }

    private static void collect(String entity, int depth, List<Att> out) {
        if (depth > 6) return;
        int split = indexOfBlank(entity);
        Map<String, String> h = headers(split < 0 ? entity : entity.substring(0, split));
        String body = afterBlank(entity);
        String ct = h.containsKey("content-type") ? h.get("content-type") : "text/plain", lct = ct.toLowerCase(Locale.ROOT);
        String disp = h.containsKey("content-disposition") ? h.get("content-disposition") : "";
        if (lct.startsWith("multipart/")) {
            String b = param(ct, "boundary"); if (b == null) return;
            String[] parts = body.split("(?m)^--" + Pattern.quote(b) + "(--)?[ \\t]*\\r?$");
            for (int i = 1; i < parts.length; i++) collect(parts[i].replaceFirst("^\\r?\\n", ""), depth + 1, out);
            return;
        }
        String name = param(disp, "filename"); if (name == null) name = param(ct, "name");
        boolean isAtt = disp.toLowerCase(Locale.ROOT).startsWith("attachment") || name != null || !lct.startsWith("text/");
        if (!isAtt) return;
        Att a = new Att();
        a.name = name != null ? decodeWords(name).trim() : "attachment-" + (out.size() + 1);
        a.name = a.name.replace('\\', '_').replace('/', '_').replaceAll("[\\p{Cntrl}\"]", "_"); if (a.name.length() == 0) a.name = "attachment";
        int sc = lct.indexOf(';'); a.mime = (sc >= 0 ? lct.substring(0, sc) : lct).trim();
        a.cte = h.containsKey("content-transfer-encoding") ? h.get("content-transfer-encoding").trim().toLowerCase(Locale.ROOT) : "7bit";
        a.body = body; out.add(a);
    }

    /** Lists the attachments of a message and, when asked, saves each one in Flow's folder under mail/<uid>/. */
    private static void attach(Msg msg, String raw, boolean save, android.content.Context ctx) {
        List<Att> atts = new ArrayList<Att>(); collect(raw, 0, atts);
        if (!atts.isEmpty()) msg.attachments = true;
        for (Att a : atts) {
            JSONObject o = new JSONObject();
            try {
                o.put("name", a.name).put("mime", a.mime).put("saved", false);
                if (save && ctx != null) {
                    byte[] data = a.cte.equals("base64") ? b64(a.body) : a.cte.equals("quoted-printable") ? qp(a.body, false) : a.body.getBytes(LATIN1);
                    if (data.length > 15L * 1024 * 1024) { o.put("error", "Larger than 15 MB, not saved."); }
                    else {
                        JSONObject w = Storage.write(ctx, new JSONObject().put("where", "flow").put("path", "mail/" + msg.uid + "/" + a.name).put("exists", "number"), data, false);
                        o.put("saved", true).put("path", w.optString("path")).put("where", "flow").put("bytes", data.length);
                    }
                }
            } catch (Throwable e) { try { o.put("error", "Could not be saved: " + e.getMessage()); } catch (Exception x) { /* ignore */ } }
            msg.files.add(o);
        }
    }

    /* ---------------- message parsing ---------------- */
    static Msg parseMessage(String raw) {
        Msg m = new Msg();
        int split = indexOfBlank(raw);
        String head = split < 0 ? raw : raw.substring(0, split);
        Map<String, String> h = headers(head);
        m.subject = decodeWords(h.get("subject")).trim();
        String from = decodeWords(h.get("from"));
        Matcher fm = Pattern.compile("^\\s*\"?([^\"<]*?)\"?\\s*<([^>]+)>\\s*$").matcher(from);
        if (fm.find()) { m.fromName = fm.group(1).trim(); m.from = fm.group(2).trim(); } else { m.from = from.trim(); }
        m.messageId = h.containsKey("message-id") ? h.get("message-id").trim() : "";
        m.date = isoDate(h.get("date"));
        boolean[] att = new boolean[1];
        String text = bodyText(raw, att, 0);
        text = text.replaceAll("[ \\t\\u00a0]+", " ").replaceAll("\\s*\\n\\s*", "\n").trim();
        if (text.length() > 4000) text = text.substring(0, 4000);
        m.text = text; m.attachments = att[0];
        return m;
    }
    private static int indexOfBlank(String s) {
        int a = s.indexOf("\r\n\r\n"), b = s.indexOf("\n\n");
        if (a < 0) return b; if (b < 0) return a; return Math.min(a, b);
    }
    private static String afterBlank(String s) {
        int a = s.indexOf("\r\n\r\n"), b = s.indexOf("\n\n");
        if (a >= 0 && (b < 0 || a < b)) return s.substring(a + 4);
        if (b >= 0) return s.substring(b + 2);
        return "";
    }
    static Map<String, String> headers(String head) {
        Map<String, String> h = new HashMap<String, String>();
        String[] lines = head.split("\r?\n"); String key = null; StringBuilder val = new StringBuilder();
        for (String l : lines) {
            if ((l.startsWith(" ") || l.startsWith("\t")) && key != null) { val.append(' ').append(l.trim()); continue; }
            if (key != null && !h.containsKey(key)) h.put(key, val.toString());
            int i = l.indexOf(':'); if (i <= 0) { key = null; continue; }
            key = l.substring(0, i).trim().toLowerCase(Locale.ROOT); val = new StringBuilder(l.substring(i + 1).trim());
        }
        if (key != null && !h.containsKey(key)) h.put(key, val.toString());
        return h;
    }
    private static final Pattern WORD = Pattern.compile("=\\?([^?]+)\\?([BbQq])\\?([^?]*)\\?=");
    static String decodeWords(String s) {
        if (s == null) return "";
        s = s.replaceAll("(\\?=)\\s+(=\\?)", "$1$2");
        Matcher m = WORD.matcher(s); StringBuffer sb = new StringBuffer();
        while (m.find()) {
            String out;
            try {
                byte[] bytes = m.group(2).equalsIgnoreCase("B") ? b64(m.group(3)) : qp(m.group(3).replace('_', ' '), true);
                out = new String(bytes, charset(m.group(1)));
            } catch (Exception e) { out = m.group(0); }
            m.appendReplacement(sb, Matcher.quoteReplacement(out));
        }
        m.appendTail(sb); return sb.toString();
    }
    /** Own base64 decoder: android.util.Base64 is not available when the tests run on a desktop JVM. */
    static byte[] b64(String in) {
        ByteArrayOutputStream o = new ByteArrayOutputStream(); int acc = 0, bits = 0;
        for (int i = 0; i < in.length(); i++) {
            char c = in.charAt(i); int v;
            if (c >= 'A' && c <= 'Z') v = c - 'A'; else if (c >= 'a' && c <= 'z') v = c - 'a' + 26; else if (c >= '0' && c <= '9') v = c - '0' + 52; else if (c == '+' || c == '-') v = 62; else if (c == '/' || c == '_') v = 63; else continue;
            acc = (acc << 6) | v; bits += 6; if (bits >= 8) { bits -= 8; o.write((acc >> bits) & 0xff); }
        }
        return o.toByteArray();
    }
    private static Charset charset(String n) { try { return Charset.forName(n.trim().replace("\"", "")); } catch (Exception e) { return UTF8; } }
    static byte[] qp(String s, boolean header) {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch == '=' && i + 2 < s.length() + 0 && isHex(s.charAt(i + 1)) && isHex(s.charAt(i + 2))) { o.write(Integer.parseInt(s.substring(i + 1, i + 3), 16)); i += 2; }
            else if (ch == '=' && !header && i + 1 < s.length() && (s.charAt(i + 1) == '\n' || s.charAt(i + 1) == '\r')) { i += (s.charAt(i + 1) == '\r' && i + 2 < s.length() && s.charAt(i + 2) == '\n') ? 2 : 1; }
            else if (ch == '=' && !header && i + 1 == s.length()) { /* trailing soft break */ }
            else o.write(ch < 256 ? ch : '?');
        }
        return o.toByteArray();
    }
    private static boolean isHex(char c) { return (c >= '0' && c <= '9') || (c >= 'A' && c <= 'F') || (c >= 'a' && c <= 'f'); }

    private static String param(String ct, String name) {
        Matcher m = Pattern.compile(name + "\\s*=\\s*(?:\"([^\"]*)\"|([^;\\s]+))", Pattern.CASE_INSENSITIVE).matcher(ct == null ? "" : ct);
        return m.find() ? (m.group(1) != null ? m.group(1) : m.group(2)) : null;
    }

    /** Returns the readable text of an entity: text/plain when present, otherwise text/html with tags removed. */
    private static String bodyText(String entity, boolean[] att, int depth) {
        if (depth > 6) return "";
        int split = indexOfBlank(entity);
        Map<String, String> h = headers(split < 0 ? entity : entity.substring(0, split));
        String body = afterBlank(entity);
        String ct = h.containsKey("content-type") ? h.get("content-type") : "text/plain";
        String lct = ct.toLowerCase(Locale.ROOT);
        String disp = h.containsKey("content-disposition") ? h.get("content-disposition").toLowerCase(Locale.ROOT) : "";
        if (disp.startsWith("attachment")) { att[0] = true; return ""; }
        if (lct.startsWith("multipart/")) {
            String b = param(ct, "boundary"); if (b == null) return "";
            String[] parts = body.split("(?m)^--" + Pattern.quote(b) + "(--)?[ \\t]*\\r?$");
            String plain = null, html = null;
            for (int i = 1; i < parts.length; i++) {
                String p = parts[i].replaceFirst("^\\r?\\n", "");
                int sp = indexOfBlank(p); Map<String, String> ph = headers(sp < 0 ? p : p.substring(0, sp));
                String pct = (ph.containsKey("content-type") ? ph.get("content-type") : "text/plain").toLowerCase(Locale.ROOT);
                String pd = ph.containsKey("content-disposition") ? ph.get("content-disposition").toLowerCase(Locale.ROOT) : "";
                if (pd.startsWith("attachment") || (!pct.startsWith("text/") && !pct.startsWith("multipart/"))) { att[0] = true; continue; }
                String t = bodyText(p, att, depth + 1);
                if (t.length() == 0) continue;
                if (pct.startsWith("text/html")) { if (html == null) html = t; } else if (plain == null) plain = t;
            }
            return plain != null ? plain : html != null ? html : "";
        }
        if (!lct.startsWith("text/")) { att[0] = true; return ""; }
        String cte = h.containsKey("content-transfer-encoding") ? h.get("content-transfer-encoding").trim().toLowerCase(Locale.ROOT) : "7bit";
        byte[] bytes;
        try {
            if (cte.equals("base64")) bytes = b64(body);
            else if (cte.equals("quoted-printable")) bytes = qp(body, false);
            else bytes = body.getBytes(LATIN1);
        } catch (Exception e) { bytes = body.getBytes(LATIN1); }
        String cs = param(ct, "charset");
        String text = new String(bytes, cs != null ? charset(cs) : UTF8);
        if (cs == null && text.indexOf('\ufffd') >= 0) text = new String(bytes, LATIN1);
        if (lct.startsWith("text/html")) {
            text = text.replaceAll("(?is)<(script|style)[^>]*>.*?</\\1>", " ").replaceAll("(?i)<br\\s*/?>|</p>|</div>|</tr>|</li>", "\n").replaceAll("(?s)<[^>]+>", " ")
                    .replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'");
        }
        return text;
    }

    private static String isoDate(String s) {
        if (s == null) return "";
        String t = s.replaceAll("\\s*\\(.*\\)\\s*$", "").trim();
        String[] fmts = { "EEE, d MMM yyyy HH:mm:ss Z", "d MMM yyyy HH:mm:ss Z", "EEE, d MMM yyyy HH:mm Z" };
        for (String f : fmts) {
            try { SimpleDateFormat in = new SimpleDateFormat(f, Locale.US); Date d = in.parse(t);
                SimpleDateFormat out = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US); out.setTimeZone(TimeZone.getTimeZone("UTC")); return out.format(d); } catch (Exception e) { /* next */ }
        }
        return s.trim();
    }
}

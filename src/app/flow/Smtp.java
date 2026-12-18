package app.flow;

import org.json.JSONObject;

import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;
import java.io.*;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.Charset;
import java.text.SimpleDateFormat;
import java.util.*;

/** Sends one email over SMTP with a password login. Encrypted only: port 465 (SSL) or port 587 (STARTTLS). */
final class Smtp {
    private Smtp() {}
    private static final Charset UTF8 = Charset.forName("UTF-8"), LATIN1 = Charset.forName("ISO-8859-1");

    static final class SmtpError extends Exception { final String code; SmtpError(String c, String m) { super(m); code = c; } }

    static String request(JSONObject r, Secrets secrets, android.content.Context ctx) {
        try {
            String pass = secrets.get(r.getString("passwordSecret"));
            if (pass == null) return Http.error("HSECRET", "The secret \"" + r.optString("passwordSecret") + "\" is not stored on this phone. Add it in Settings → Secrets.", null);
            int n = send(r.getString("host"), r.optInt("port", 465), r.optString("security", "ssl"), r.optBoolean("allowPrivate", false), r.getString("user"), pass,
                    r.getString("from"), r.optString("fromName", ""), r.getString("to"), r.optString("cc", ""), r.optString("bcc", ""), r.optString("subject", ""), r.optString("text", ""), r.optString("html", ""), r.optJSONArray("files"), ctx);
            return new JSONObject().put("ok", true).put("recipients", n).toString();
        } catch (SmtpError e) { return Http.error(e.code, e.getMessage(), null);
        } catch (Exception e) { return Http.error("E_NET", "Mail error: " + e.getClass().getSimpleName() + (e.getMessage() != null ? " - " + e.getMessage() : ""), null); }
    }

    private static String clean(String v, String what) throws SmtpError {
        String s = v == null ? "" : v.trim();
        if (s.indexOf('\r') >= 0 || s.indexOf('\n') >= 0 || s.indexOf('\0') >= 0) throw new SmtpError("E_ARG", "“" + what + "” may not contain line breaks.");
        return s;
    }
    private static String addr(String a) throws SmtpError {
        String s = clean(a, "Address");
        int lt = s.lastIndexOf('<'), gt = s.lastIndexOf('>'); if (lt >= 0 && gt > lt) s = s.substring(lt + 1, gt).trim();
        if (!s.matches("^[^\\s<>@,;\"]+@[^\\s<>@,;\"]+\\.[^\\s<>@,;\"]+$")) throw new SmtpError("E_ARG", "“" + a.trim() + "” is not an email address.");
        return s;
    }
    private static List<String> list(String csv) throws SmtpError { List<String> o = new ArrayList<String>(); for (String p : csv.split("[,;]")) if (p.trim().length() > 0) o.add(addr(p)); return o; }
    private static final char[] B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".toCharArray();
    /** Own base64 encoder: java.util.Base64 needs Android 8 and this app supports Android 6. */
    static String enc(byte[] d) {
        StringBuilder o = new StringBuilder();
        for (int i = 0; i < d.length; i += 3) { int b = (d[i] & 255) << 16 | (i + 1 < d.length ? (d[i + 1] & 255) << 8 : 0) | (i + 2 < d.length ? d[i + 2] & 255 : 0); o.append(B64[b >> 18 & 63]).append(B64[b >> 12 & 63]).append(i + 1 < d.length ? B64[b >> 6 & 63] : '=').append(i + 2 < d.length ? B64[b & 63] : '='); }
        return o.toString();
    }
    static String word(String s) { boolean ascii = true; for (char c : s.toCharArray()) if (c > 126 || c < 32) ascii = false; if (ascii) return s; return "=?UTF-8?B?" + enc(s.getBytes(UTF8)) + "?="; }
    private static String b64lines(String s) { String e = enc(s.getBytes(UTF8)); StringBuilder b = new StringBuilder(); for (int i = 0; i < e.length(); i += 76) b.append(e, i, Math.min(e.length(), i + 76)).append("\r\n"); return b.toString(); }

    static String build(String from, String fromName, List<String> to, List<String> cc, String subject, String text, String html, String domain, List<String[]> atts) {
        StringBuilder m = new StringBuilder();
        SimpleDateFormat f = new SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss Z", Locale.US);
        m.append("From: ").append(fromName.length() > 0 ? word(fromName) + " <" + from + ">" : from).append("\r\n");
        m.append("To: ").append(join(to)).append("\r\n");
        if (!cc.isEmpty()) m.append("Cc: ").append(join(cc)).append("\r\n");
        m.append("Subject: ").append(word(subject)).append("\r\n");
        m.append("Date: ").append(f.format(new Date())).append("\r\n");
        m.append("Message-ID: <").append(UUID.randomUUID()).append('@').append(domain).append(">\r\n");
        m.append("MIME-Version: 1.0\r\n");
        String outer = null;
        if (!atts.isEmpty()) { outer = "flow-m" + UUID.randomUUID().toString().replace("-", ""); m.append("Content-Type: multipart/mixed; boundary=\"").append(outer).append("\"\r\n\r\n--").append(outer).append("\r\n"); }
        if (html.length() > 0) {
            String bd = "flow-" + UUID.randomUUID().toString().replace("-", "");
            m.append("Content-Type: multipart/alternative; boundary=\"").append(bd).append("\"\r\n\r\n");
            m.append("--").append(bd).append("\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n").append(b64lines(text.length() > 0 ? text : html.replaceAll("<[^>]*>", " ")));
            m.append("--").append(bd).append("\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n").append(b64lines(html));
            m.append("--").append(bd).append("--\r\n");
        } else {
            m.append("Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n").append(b64lines(text));
        }
        if (outer != null) {
            for (String[] a : atts) {
                m.append("\r\n--").append(outer).append("\r\nContent-Type: ").append(a[1]).append("; name=\"").append(word(a[0])).append("\"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename=\"").append(word(a[0])).append("\"\r\n\r\n");
                for (int i = 0; i < a[2].length(); i += 76) m.append(a[2], i, Math.min(a[2].length(), i + 76)).append("\r\n");
            }
            m.append("--").append(outer).append("--\r\n");
        }
        return m.toString();
    }
    private static String join(List<String> l) { StringBuilder b = new StringBuilder(); for (String s : l) { if (b.length() > 0) b.append(", "); b.append(s); } return b.toString(); }

    private static final class Io {
        Socket s; InputStream in; OutputStream out;
        Io(Socket s) throws IOException { set(s); }
        void set(Socket x) throws IOException { s = x; in = x.getInputStream(); out = x.getOutputStream(); }
        String line() throws Exception {
            ByteArrayOutputStream b = new ByteArrayOutputStream(); int c;
            while ((c = in.read()) >= 0) { if (c == '\n') break; if (c != '\r') b.write(c); if (b.size() > 8192) throw new SmtpError("E_PROTO", "The mail server sent an unreasonably long line."); }
            if (c < 0 && b.size() == 0) throw new SmtpError("E_PROTO", "The mail server closed the connection.");
            return new String(b.toByteArray(), LATIN1);
        }
        /** Reads one (possibly multi-line) reply; returns all its lines joined by \n, and throws unless the code is one of the wanted prefixes. */
        String reply(String... ok) throws Exception {
            StringBuilder all = new StringBuilder(); String l;
            do { l = line(); all.append(l).append('\n'); } while (l.length() >= 4 && l.charAt(3) == '-');
            for (String p : ok) if (all.toString().startsWith(p)) return all.toString();
            String code = all.substring(0, Math.min(3, all.length()));
            String why = all.toString().trim().replace('\n', ' ');
            if (code.equals("535") || code.equals("534") || code.equals("530") || code.equals("538")) throw new SmtpError("E_AUTH", "The mail server refused the login: " + why + " (Gmail and Outlook need an app password, not your normal one.)");
            throw new SmtpError("E_SMTP", "The mail server said: " + why);
        }
        String cmd(String c, String... ok) throws Exception { out.write((c + "\r\n").getBytes(LATIN1)); out.flush(); return reply(ok); }
    }

    static int send(String host, int port, String security, boolean allowPrivate, String user, String pass, String from, String fromName, String to, String cc, String bcc,
                    String subject, String text, String html, org.json.JSONArray files, android.content.Context ctx) throws Exception {
        from = addr(from); fromName = clean(fromName, "From name"); subject = clean(subject, "Subject");
        List<String> tos = list(to), ccs = list(cc), bccs = list(bcc);
        if (tos.isEmpty()) throw new SmtpError("E_ARG", "Add at least one address in “To”.");
        if (tos.size() + ccs.size() + bccs.size() > 50) throw new SmtpError("E_ARG", "Too many recipients (50 at most).");
        boolean loop = false;
        for (InetAddress a : InetAddress.getAllByName(host)) { if (a.isLoopbackAddress()) loop = true; if (Http.isPrivate(a) && !allowPrivate) throw new SmtpError("E_PRIVATE", host + " is a private or local network address. Allow private network addresses in Settings if that is intended."); }
        boolean plain = security.equals("none");
        if (plain && !(loop && allowPrivate)) throw new SmtpError("E_TLS", "Unencrypted mail is not allowed. Use SSL (port 465) or STARTTLS (port 587).");
        Socket raw = new Socket(); raw.connect(new InetSocketAddress(host, port), 15000); raw.setSoTimeout(30000);
        Io io = new Io(raw);
        try {
            if (security.equals("ssl")) io.set(tls(raw, host, port));
            io.reply("220");
            String ehlo = io.cmd("EHLO flow.local", "250");
            if (security.equals("starttls")) {
                if (!ehlo.toUpperCase(Locale.US).contains("STARTTLS")) throw new SmtpError("E_TLS", "This server does not offer STARTTLS. Try SSL on port 465.");
                io.cmd("STARTTLS", "220"); io.set(tls(io.s, host, port)); ehlo = io.cmd("EHLO flow.local", "250");
            }
            if (user.length() > 0) {
                String up = ehlo.toUpperCase(Locale.US);
                if (up.contains("AUTH") && up.contains("PLAIN") || !up.contains("LOGIN")) io.cmd("AUTH PLAIN " + enc(("\0" + user + "\0" + pass).getBytes(UTF8)), "235");
                else { io.cmd("AUTH LOGIN", "334"); io.cmd(enc(user.getBytes(UTF8)), "334"); io.cmd(enc(pass.getBytes(UTF8)), "235"); }
            }
            io.cmd("MAIL FROM:<" + from + ">", "250");
            List<String> all = new ArrayList<String>(tos); all.addAll(ccs); all.addAll(bccs);
            for (String rcpt : all) io.cmd("RCPT TO:<" + rcpt + ">", "250", "251");
            io.cmd("DATA", "354");
            List<String[]> atts = new ArrayList<String[]>(); long size = 0;
            for (int i = 0; files != null && i < files.length(); i++) {
                JSONObject fo = files.getJSONObject(i); String nm = fo.optString("path"); nm = nm.replace('\\', '/'); nm = nm.substring(nm.lastIndexOf('/') + 1); if (nm.length() == 0) nm = "attachment-" + (i + 1);
                java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
                try (InputStream fin = Storage.open(ctx, fo)) { byte[] bf = new byte[65536]; int k; while ((k = fin.read(bf)) > 0) { size += k; if (size > 20L * 1024 * 1024) throw new SmtpError("E_ARG", "The attachments are larger than 20 MB in total. Most mail servers refuse more than that."); bo.write(bf, 0, k); } }
                atts.add(new String[] { nm.replaceAll("[\\r\\n\"]", "_"), ShareProvider.mimeOf(nm), enc(bo.toByteArray()) });
            }
            String msg = build(from, fromName, tos, ccs, subject, text, html, from.substring(from.indexOf('@') + 1), atts);
            io.out.write(msg.getBytes(LATIN1)); io.out.write("\r\n.\r\n".getBytes(LATIN1)); io.out.flush(); io.reply("250");
            try { io.cmd("QUIT", "221"); } catch (Exception e) { /* already sent */ }
            return all.size();
        } finally { try { io.s.close(); } catch (Exception e) { /* ignore */ } }
    }
    private static Socket tls(Socket under, String host, int port) throws Exception {
        SSLSocket ss = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault()).createSocket(under, host, port, true);
        ss.startHandshake();
        HostnameVerifier hv = HttpsURLConnection.getDefaultHostnameVerifier();
        if (!hv.verify(host, ss.getSession())) { ss.close(); throw new SmtpError("E_TLS", "The mail server's certificate does not match " + host + "."); }
        return ss;
    }
}

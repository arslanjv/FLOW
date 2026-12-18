package app.flow;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.charset.Charset;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.net.ssl.SSLException;

/** HTTP connector. Blocks local/private/metadata addresses unless the user allows them. */
final class Http {
    static final int MAX_BODY = 1024 * 1024;
    private static final Charset UTF8 = Charset.forName("UTF-8");

    static final class Call {
        final AtomicBoolean cancelled = new AtomicBoolean(false);
        volatile HttpURLConnection conn;
        void cancel() { cancelled.set(true); HttpURLConnection c = conn; if (c != null) c.disconnect(); }
    }

    static String error(String code, String msg, String hint) {
        try {
            JSONObject o = new JSONObject();
            o.put("ok", false); o.put("code", code); o.put("error", msg);
            if (hint != null) o.put("hint", hint);
            return o.toString();
        } catch (Exception e) { return "{\"ok\":false,\"error\":\"error\"}"; }
    }

    static boolean isPrivate(InetAddress a) {
        if (a.isLoopbackAddress() || a.isAnyLocalAddress() || a.isLinkLocalAddress() || a.isSiteLocalAddress() || a.isMulticastAddress()) return true;
        byte[] b = a.getAddress();
        if (b.length == 4) {
            int b0 = b[0] & 0xff, b1 = b[1] & 0xff;
            if (b0 == 100 && b1 >= 64 && b1 <= 127) return true; // carrier-grade NAT
            if (b0 == 0) return true;
        } else if (b.length == 16) {
            if ((b[0] & 0xfe) == 0xfc) return true; // fc00::/7 unique local
        }
        return false;
    }

    /* True when the request carries something secret: a secret substituted into the URL, body or a header, or a credential header. */
    private static boolean sendsSecret(JSONObject req, JSONObject hdr, String url, String body, Secrets secrets) {
        try {
            if (!url.equals(req.getString("url"))) return true;
            if (body != null && !body.equals(req.optString("body", null))) return true;
            if (hdr != null) {
                java.util.Iterator<String> it = hdr.keys();
                while (it.hasNext()) { String k = it.next(); String v = hdr.optString(k); if (!secrets.substitute(v).equals(v)) return true; String lk = k.toLowerCase(); if (lk.equals("authorization") || lk.equals("cookie") || lk.equals("x-api-key") || lk.equals("proxy-authorization")) return true; }
            }
        } catch (Exception e) { return false; }
        return false;
    }
    static String request(JSONObject req, Secrets secrets, Call call) {
        try {
            String method = req.optString("method", "GET").toUpperCase();
            String url = secrets.substitute(req.getString("url"));
            int timeout = (int) Math.min(60000, Math.max(1000, req.optLong("timeoutMs", 15000)));
            boolean allowPrivate = req.optBoolean("allowPrivate", false);
            String body = req.isNull("body") ? null : secrets.substitute(req.optString("body", null));
            JSONObject hdr = req.optJSONObject("headers");

            for (int hop = 0; hop < 6; hop++) {
                if (call.cancelled.get()) return error("HCANCEL", "Cancelled.", null);
                URL u = new URL(url);
                String proto = u.getProtocol();
                if (!"http".equals(proto) && !"https".equals(proto)) return error("H400", "Only http:// and https:// are allowed.", null);
                if ("http".equals(proto) && sendsSecret(req, hdr, url, body, secrets)) {
                    boolean local = false;
                    try { for (InetAddress a : InetAddress.getAllByName(u.getHost())) if (isPrivate(a)) local = true; } catch (Exception e) { /* resolved below */ }
                    if (!local) return error("H405", "Flow will not send a secret or login over plain http://.", "Use https:// for " + u.getHost() + ". Plain http is only allowed for devices on your own network.");
                }
                if (!allowPrivate) {
                    InetAddress[] addrs = InetAddress.getAllByName(u.getHost());
                    for (InetAddress a : addrs) if (isPrivate(a))
                        return error("H403", "Blocked: " + u.getHost() + " is a private or local network address.", "Flow blocks this by default so imported workflows cannot probe your network. You can allow it in Settings → Network.");
                }
                HttpURLConnection c = (HttpURLConnection) u.openConnection();
                call.conn = c;
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(timeout); c.setReadTimeout(timeout);
                c.setRequestMethod(method);
                c.setRequestProperty("User-Agent", "Flow/1.0 (Android)");
                c.setRequestProperty("Accept", "*/*");
                if (hdr != null) {
                    Iterator<String> it = hdr.keys();
                    while (it.hasNext()) { String k = it.next(); c.setRequestProperty(k, secrets.substitute(hdr.optString(k))); }
                }
                if (body != null && !"GET".equals(method) && !"HEAD".equals(method)) {
                    byte[] bytes = body.getBytes(UTF8);
                    c.setDoOutput(true);
                    c.setFixedLengthStreamingMode(bytes.length);
                    OutputStream os = c.getOutputStream(); os.write(bytes); os.close();
                }
                int status = c.getResponseCode();
                if (status >= 300 && status < 400 && status != 304) {
                    String loc = c.getHeaderField("Location");
                    c.disconnect();
                    if (loc == null) return error("H302", "The server redirected without a destination.", null);
                    url = new URL(u, loc).toString();
                    if (status == 303 || ((status == 301 || status == 302) && "POST".equals(method))) { method = "GET"; body = null; }
                    continue;
                }
                InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                boolean truncated = false;
                if (in != null && !"HEAD".equals(method)) {
                    byte[] buf = new byte[8192]; int n;
                    while ((n = in.read(buf)) > 0) {
                        if (call.cancelled.get()) { c.disconnect(); return error("HCANCEL", "Cancelled.", null); }
                        if (out.size() + n > MAX_BODY) { out.write(buf, 0, MAX_BODY - out.size()); truncated = true; break; }
                        out.write(buf, 0, n);
                    }
                    in.close();
                }
                JSONObject h = new JSONObject();
                for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) {
                    if (e.getKey() != null && e.getValue() != null && !e.getValue().isEmpty()) h.put(e.getKey().toLowerCase(), e.getValue().get(0));
                }
                c.disconnect();
                JSONObject res = new JSONObject();
                res.put("ok", true); res.put("status", status); res.put("headers", h);
                res.put("body", new String(out.toByteArray(), UTF8)); res.put("truncated", truncated);
                return res.toString();
            }
            return error("H310", "Too many redirects.", null);
        } catch (SocketTimeoutException e) {
            return error("HTIMEOUT", "The server did not answer in time.", "Increase the timeout or check the server.");
        } catch (UnknownHostException e) {
            return error("HDNS", "Could not find that server. Check the address and your internet connection.", null);
        } catch (SSLException e) {
            return error("HTLS", "Secure connection failed: " + e.getMessage(), "The certificate may be invalid or the phone clock may be wrong.");
        } catch (IllegalStateException e) {
            return error("HSECRET", e.getMessage(), null);
        } catch (Exception e) {
            if (call.cancelled.get()) return error("HCANCEL", "Cancelled.", null);
            return error("HNET", "Network error: " + e.getClass().getSimpleName() + (e.getMessage() != null ? " - " + e.getMessage() : ""), null);
        }
    }
}

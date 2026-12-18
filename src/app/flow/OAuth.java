package app.flow;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.Charset;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HashMap;
import java.util.Map;

/**
 * "Sign in with Google / Microsoft / any OAuth2 service" for the owner's own accounts.
 * The browser signs in, the answer comes back to a one-time listener on 127.0.0.1 (or is pasted by hand), Flow swaps the code for tokens
 * (PKCE) and stores them encrypted as one secret. Workflows only ever hold the placeholder oauth("name"); the real access token is
 * swapped in inside the HTTP step and refreshed automatically. Tokens are never returned to the screen code.
 */
final class OAuth {
    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final Map<String, JSONObject> pending = new HashMap<String, JSONObject>(); // connection name -> start parameters
    private static final Map<String, JSONObject> result = new HashMap<String, JSONObject>();  // connection name -> {ok, error, at}
    private static ServerSocket server;

    private static String enc(String s) throws Exception { return URLEncoder.encode(s, "UTF-8"); }
    private static String rnd(int n) { byte[] b = new byte[n]; new SecureRandom().nextBytes(b); return Google.b64url(b); }

    private static void setResult(String name, boolean ok, String err) {
        try { JSONObject o = new JSONObject(); o.put("ok", ok); o.put("error", err == null ? "" : err); o.put("at", System.currentTimeMillis()); synchronized (result) { result.put(name, o); } } catch (Exception e) { /* ignore */ }
    }

    /** Opens the browser sign-in page. p: name, authUrl, tokenUrl, clientId, clientSecret?, scope, extra? (query string), host? (127.0.0.1 or localhost). */
    static synchronized JSONObject start(Context c, JSONObject p) throws Exception {
        String name = p.optString("name");
        if (!Secrets.validName(name)) throw new IllegalArgumentException("The connection name may use letters, digits, _ . - (max 64).");
        for (String k : new String[]{"authUrl", "tokenUrl", "clientId", "scope"}) if (p.optString(k).trim().length() == 0) throw new IllegalArgumentException("Fill in: " + k);
        if (!p.optString("authUrl").startsWith("https://") || !p.optString("tokenUrl").startsWith("https://")) throw new IllegalArgumentException("Sign-in addresses must start with https://");
        if (server != null) { try { server.close(); } catch (Exception e) { /* old one */ } }
        server = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"));
        final ServerSocket ss = server; int port = ss.getLocalPort();
        String host = p.optString("host", "127.0.0.1").equals("localhost") ? "localhost" : "127.0.0.1";
        String redirect = "http://" + host + ":" + port + "/cb";
        String verifier = rnd(48), state = rnd(16);
        String challenge = Google.b64url(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(UTF8)));
        JSONObject st = new JSONObject(p.toString()); st.put("verifier", verifier); st.put("state", state); st.put("redirect", redirect); st.put("at", System.currentTimeMillis());
        pending.put(name, st); setResult(name, false, "waiting");
        String url = p.optString("authUrl") + (p.optString("authUrl").contains("?") ? "&" : "?") + "response_type=code&client_id=" + enc(p.optString("clientId"))
                + "&redirect_uri=" + enc(redirect) + "&scope=" + enc(p.optString("scope")) + "&state=" + state + "&code_challenge=" + challenge + "&code_challenge_method=S256"
                + (p.optString("extra").length() > 0 ? "&" + p.optString("extra") : "");
        final Context app = c.getApplicationContext(); final String nm = name;
        new Thread(new Runnable() { @Override public void run() { listen(app, ss, nm); } }, "flow-oauth").start();
        Intent in = new Intent(Intent.ACTION_VIEW, Uri.parse(url)); in.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); c.startActivity(in);
        return new JSONObject().put("port", port).put("redirect", redirect);
    }

    private static void listen(Context c, ServerSocket ss, String name) {
        try {
            ss.setSoTimeout(300000);
            while (true) {
                Socket s = ss.accept();
                try {
                    s.setSoTimeout(5000);
                    java.io.BufferedReader r = new java.io.BufferedReader(new java.io.InputStreamReader(s.getInputStream(), UTF8)); String line = r.readLine();
                    String msg; boolean done = false;
                    if (line != null && line.startsWith("GET /cb")) {
                        String target = line.split(" ")[1];
                        try { complete(c, name, "http://127.0.0.1" + target); msg = "Signed in. You can go back to Flow."; } catch (Exception e) { setResult(name, false, e.getMessage()); msg = "Sign-in failed: " + e.getMessage(); }
                        done = true;
                    } else msg = "Flow is waiting for the sign-in.";
                    byte[] body = ("<html><head><meta name=viewport content='width=device-width,initial-scale=1'></head><body style='font-family:sans-serif;padding:32px;background:#141820;color:#fff'><h2>Flow</h2><p>" + msg.replace("<", "&lt;") + "</p></body></html>").getBytes(UTF8);
                    OutputStream o = s.getOutputStream(); o.write(("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " + body.length + "\r\nConnection: close\r\n\r\n").getBytes(UTF8)); o.write(body); o.flush();
                    if (done) { s.close(); break; }
                } finally { try { s.close(); } catch (Exception e) { /* closed */ } }
            }
        } catch (Exception e) { if (pending.containsKey(name)) setResult(name, false, "Timed out waiting for the browser. Try again, or paste the address from the browser."); }
        finally { try { ss.close(); } catch (Exception e) { /* closed */ } }
    }

    /** Called with the address the browser ended up on (works for the listener and for pasting by hand; a bare code is accepted too). */
    static void complete(Context c, String name, String pasted) throws Exception {
        JSONObject p = pending.get(name);
        if (p == null) throw new IllegalStateException("No sign-in is waiting for \"" + name + "\". Press Sign in again.");
        String code = null, state = null, error = null; String q = pasted.trim();
        if (q.indexOf('?') >= 0) q = q.substring(q.indexOf('?') + 1); if (q.indexOf('#') >= 0) q = q.substring(0, q.indexOf('#'));
        if (q.indexOf('=') < 0) code = q;
        else for (String kv : q.split("&")) { int i = kv.indexOf('='); if (i < 0) continue; String k = kv.substring(0, i), v = URLDecoder.decode(kv.substring(i + 1), "UTF-8"); if (k.equals("code")) code = v; else if (k.equals("state")) state = v; else if (k.equals("error")) error = v; }
        if (error != null) throw new IllegalStateException("The service said: " + error);
        if (code == null || code.length() == 0) throw new IllegalStateException("No sign-in code found in that address.");
        if (state != null && !state.equals(p.optString("state"))) throw new IllegalStateException("The sign-in answer does not belong to this request.");
        String form = "grant_type=authorization_code&code=" + enc(code) + "&redirect_uri=" + enc(p.optString("redirect")) + "&client_id=" + enc(p.optString("clientId")) + "&code_verifier=" + enc(p.optString("verifier"))
                + (p.optString("clientSecret").length() > 0 ? "&client_secret=" + enc(p.optString("clientSecret")) : "");
        JSONObject j = post(p.optString("tokenUrl"), form);
        if (!j.has("access_token")) throw new IllegalStateException("The service refused: " + j.optString("error_description", j.optString("error", "no token")));
        JSONObject sec = new JSONObject();
        sec.put("oauth", 1).put("client_id", p.optString("clientId")).put("client_secret", p.optString("clientSecret")).put("token_url", p.optString("tokenUrl")).put("scope", j.optString("scope", p.optString("scope")))
           .put("refresh_token", j.optString("refresh_token", "")).put("access_token", j.getString("access_token")).put("expires_at", System.currentTimeMillis() + j.optLong("expires_in", 3600) * 1000)
           .put("connected_at", System.currentTimeMillis());
        new Secrets(c).set(name, sec.toString());
        pending.remove(name); setResult(name, true, "");
    }

    private static JSONObject post(String url, String form) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(15000); h.setReadTimeout(20000); h.setRequestMethod("POST"); h.setDoOutput(true);
        h.setRequestProperty("Content-Type", "application/x-www-form-urlencoded"); h.setRequestProperty("Accept", "application/json");
        OutputStream os = h.getOutputStream(); os.write(form.getBytes(UTF8)); os.close();
        int status = h.getResponseCode(); InputStream in = status >= 400 ? h.getErrorStream() : h.getInputStream();
        ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] buf = new byte[4096]; int n; while (in != null && (n = in.read(buf)) > 0) out.write(buf, 0, n);
        String txt = new String(out.toByteArray(), UTF8).trim();
        if (txt.startsWith("{")) return new JSONObject(txt);
        JSONObject o = new JSONObject(); // GitHub answers in form encoding unless asked for JSON
        for (String kv : txt.split("&")) { int i = kv.indexOf('='); if (i > 0) o.put(kv.substring(0, i), URLDecoder.decode(kv.substring(i + 1), "UTF-8")); }
        if (o.length() == 0) o.put("error", "HTTP " + status);
        return o;
    }

    /** A valid access token for the stored connection, refreshed when it is about to expire. */
    static synchronized String token(Secrets secrets, String name) throws Exception {
        String raw = secrets.get(name);
        if (raw == null) throw new IllegalStateException("The sign-in \"" + name + "\" is not set up on this phone. Add it in Settings → Sign-in connections.");
        JSONObject s; try { s = new JSONObject(raw); } catch (Exception e) { throw new IllegalStateException("\"" + name + "\" is not a sign-in connection."); }
        if (s.optInt("oauth") != 1) throw new IllegalStateException("\"" + name + "\" is not a sign-in connection.");
        if (s.optLong("expires_at") > System.currentTimeMillis() + 60000 && s.optString("access_token").length() > 0) return s.getString("access_token");
        if (s.optString("refresh_token").length() == 0) throw new IllegalStateException("The sign-in \"" + name + "\" has expired and cannot renew itself. Sign in again in Settings → Sign-in connections.");
        String form = "grant_type=refresh_token&refresh_token=" + enc(s.getString("refresh_token")) + "&client_id=" + enc(s.getString("client_id")) + (s.optString("client_secret").length() > 0 ? "&client_secret=" + enc(s.getString("client_secret")) : "");
        JSONObject j = post(s.getString("token_url"), form);
        if (!j.has("access_token")) throw new IllegalStateException("Could not renew the sign-in \"" + name + "\": " + j.optString("error_description", j.optString("error", "refused")) + ". Sign in again in Settings → Sign-in connections.");
        s.put("access_token", j.getString("access_token")).put("expires_at", System.currentTimeMillis() + j.optLong("expires_in", 3600) * 1000);
        if (j.optString("refresh_token").length() > 0) s.put("refresh_token", j.getString("refresh_token"));
        secrets.set(name, s.toString());
        return s.getString("access_token");
    }

    /** Names and facts only. Never tokens. */
    static JSONArray list(Secrets secrets) throws Exception {
        JSONArray out = new JSONArray();
        for (String n : secrets.names()) {
            try { String raw = secrets.get(n); if (raw == null || !raw.startsWith("{")) continue; JSONObject s = new JSONObject(raw); if (s.optInt("oauth") != 1) continue;
                out.put(new JSONObject().put("name", n).put("scope", s.optString("scope")).put("canRenew", s.optString("refresh_token").length() > 0).put("expiresAt", s.optLong("expires_at")).put("connectedAt", s.optLong("connected_at")));
            } catch (Exception e) { /* not JSON */ }
        }
        return out;
    }

    static JSONObject status(String name) { synchronized (result) { JSONObject o = result.get(name); try { return o == null ? new JSONObject().put("ok", false).put("error", "") : o; } catch (Exception e) { return new JSONObject(); } } }
}

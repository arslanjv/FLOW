package app.flow;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.security.KeyFactory;
import java.security.Signature;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.HashMap;
import java.util.Map;

/**
 * Google service-account sign-in. The person stores the downloaded key file (JSON) as one secret.
 * Flow signs a short-lived token with it on the phone and swaps it in only inside HTTP requests.
 */
final class Google {
    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final Map<String, Object[]> cache = new HashMap<String, Object[]>(); // key -> {token, expiresAtMs}

    static String scope(String key) {
        if ("sheets".equals(key)) return "https://www.googleapis.com/auth/spreadsheets";
        if ("calendar".equals(key)) return "https://www.googleapis.com/auth/calendar";
        if ("drive".equals(key)) return "https://www.googleapis.com/auth/drive";
        throw new IllegalStateException("Unknown Google scope \"" + key + "\".");
    }

    static String b64url(byte[] in) {
        final String T = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
        StringBuilder sb = new StringBuilder(); int i = 0;
        for (; i + 2 < in.length; i += 3) { int v = ((in[i] & 255) << 16) | ((in[i + 1] & 255) << 8) | (in[i + 2] & 255); sb.append(T.charAt(v >> 18 & 63)).append(T.charAt(v >> 12 & 63)).append(T.charAt(v >> 6 & 63)).append(T.charAt(v & 63)); }
        if (in.length - i == 1) { int v = (in[i] & 255) << 16; sb.append(T.charAt(v >> 18 & 63)).append(T.charAt(v >> 12 & 63)); }
        else if (in.length - i == 2) { int v = ((in[i] & 255) << 16) | ((in[i + 1] & 255) << 8); sb.append(T.charAt(v >> 18 & 63)).append(T.charAt(v >> 12 & 63)).append(T.charAt(v >> 6 & 63)); }
        return sb.toString();
    }

    private static String jq(String s) { return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\""; }

    static byte[] pemToDer(String pem) {
        String body = pem.replace("-----BEGIN PRIVATE KEY-----", "").replace("-----END PRIVATE KEY-----", "").replaceAll("\\s", "");
        return Mail.b64(body);
    }

    /** Builds the signed assertion. Pure Java so it can be tested on a desktop JVM. */
    static String buildJwt(String clientEmail, String privateKeyPem, String scope, String audience, long issuedAtSec) throws Exception {
        String header = b64url("{\"alg\":\"RS256\",\"typ\":\"JWT\"}".getBytes(UTF8));
        String claim = b64url(("{\"iss\":" + jq(clientEmail) + ",\"scope\":" + jq(scope) + ",\"aud\":" + jq(audience)
                + ",\"iat\":" + issuedAtSec + ",\"exp\":" + (issuedAtSec + 3600) + "}").getBytes(UTF8));
        Signature sig = Signature.getInstance("SHA256withRSA");
        sig.initSign(KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(pemToDer(privateKeyPem))));
        sig.update((header + "." + claim).getBytes(UTF8));
        return header + "." + claim + "." + b64url(sig.sign());
    }

    static synchronized String token(Secrets secrets, String name, String scopeKey) throws Exception {
        String ck = name + "|" + scopeKey; Object[] hit = cache.get(ck);
        if (hit != null && (Long) hit[1] > System.currentTimeMillis() + 60000) return (String) hit[0];
        String raw = secrets.get(name);
        if (raw == null) throw new IllegalStateException("The secret \"" + name + "\" is not stored on this phone. Add it in Settings → Secrets.");
        JSONObject key;
        try { key = new JSONObject(raw); } catch (Exception e) { throw new IllegalStateException("The secret \"" + name + "\" should contain the whole Google service-account key file (JSON)."); }
        String email = key.optString("client_email"), pem = key.optString("private_key"), uri = key.optString("token_uri", "https://oauth2.googleapis.com/token");
        if (email.length() == 0 || pem.length() == 0) throw new IllegalStateException("That key file has no client_email or private_key. Download a JSON key for a service account.");
        if (!uri.startsWith("https://oauth2.googleapis.com/")) throw new IllegalStateException("The key file points at an unexpected token address.");
        String jwt = buildJwt(email, pem, scope(scopeKey), uri, System.currentTimeMillis() / 1000);
        String form = "grant_type=" + java.net.URLEncoder.encode("urn:ietf:params:oauth:grant-type:jwt-bearer", "UTF-8") + "&assertion=" + jwt;
        HttpURLConnection c = (HttpURLConnection) new URL(uri).openConnection();
        c.setConnectTimeout(15000); c.setReadTimeout(15000); c.setRequestMethod("POST"); c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
        OutputStream os = c.getOutputStream(); os.write(form.getBytes(UTF8)); os.close();
        int status = c.getResponseCode(); InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
        ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] buf = new byte[4096]; int n; while (in != null && (n = in.read(buf)) > 0) out.write(buf, 0, n);
        JSONObject j = new JSONObject(new String(out.toByteArray(), UTF8));
        if (status != 200 || !j.has("access_token")) throw new IllegalStateException("Google refused the service account: " + j.optString("error_description", j.optString("error", "HTTP " + status)));
        String t = j.getString("access_token"); cache.put(ck, new Object[]{t, System.currentTimeMillis() + j.optLong("expires_in", 3600) * 1000});
        return t;
    }
}

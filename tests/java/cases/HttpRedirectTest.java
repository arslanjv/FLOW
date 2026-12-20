package app.flow;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;

/** Runs the real Http.java against two local servers. Port A is "the site you called", port B is "another site" (different origin). */
public class HttpRedirectTest {
    static final String SECRET = "S3CR3T-VALUE-123";
    static final String PH = "\u0001SECRET:tok\u0001";
    static int failures = 0, checks = 0;

    static final class Seen { String path; Map<String, String> headers = new HashMap<String, String>(); String body; }
    static final List<Seen> seenA = new CopyOnWriteArrayList<Seen>(), seenB = new CopyOnWriteArrayList<Seen>();
    static int portA, portB;

    static void ok(boolean cond, String what) { checks++; if (!cond) { failures++; System.out.println("FAIL: " + what); } else System.out.println("ok:   " + what); }

    static Seen record(HttpExchange x, List<Seen> into) throws Exception {
        Seen s = new Seen(); s.path = x.getRequestURI().toString();
        for (Map.Entry<String, List<String>> e : x.getRequestHeaders().entrySet()) s.headers.put(e.getKey().toLowerCase(), e.getValue().get(0));
        InputStream in = x.getRequestBody(); ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[512]; int n; while ((n = in.read(b)) > 0) o.write(b, 0, n);
        s.body = o.toString("UTF-8"); into.add(s); return s;
    }
    static void reply(HttpExchange x, int code, String loc, String text) throws Exception {
        if (loc != null) x.getResponseHeaders().add("Location", loc);
        byte[] b = text.getBytes("UTF-8"); x.sendResponseHeaders(code, b.length == 0 ? -1 : b.length); if (b.length > 0) x.getResponseBody().write(b); x.close();
    }
    static HttpServer serve(final boolean isA) throws Exception {
        HttpServer s = HttpServer.create(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), 0), 0);
        s.createContext("/", new com.sun.net.httpserver.HttpHandler() { public void handle(HttpExchange x) throws java.io.IOException {
            try {
                Seen seen = record(x, isA ? seenA : seenB); String p = x.getRequestURI().getPath();
                if (p.startsWith("/redir-")) { int code = Integer.parseInt(p.substring(7)); reply(x, code, "http://127.0.0.1:" + portB + "/landing", ""); }   // A -> B (different origin)
                else if (p.equals("/same")) reply(x, 302, "http://127.0.0.1:" + portA + "/landing", "");                                                        // A -> A (same origin)
                else if (p.equals("/same307")) reply(x, 307, "/landing", "");
                else if (p.equals("/bounce")) reply(x, 302, "http://127.0.0.1:" + portB + "/back", "");                                                          // A -> B ...
                else if (p.equals("/back")) reply(x, 302, "http://127.0.0.1:" + portA + "/landing", "");                                                         // ... B -> A
                else reply(x, 200, null, "landed");
            } catch (Exception e) { throw new java.io.IOException(e); }
        } });
        s.start(); return s;
    }

    static JSONObject req(String url, String method, String body, JSONObject headers) throws Exception {
        JSONObject r = new JSONObject().put("url", url).put("method", method).put("allowPrivate", true).put("timeoutMs", 5000);
        if (body != null) r.put("body", body);
        if (headers != null) r.put("headers", headers);
        return r;
    }
    static JSONObject loginHeaders() throws Exception {
        return new JSONObject().put("Authorization", "Bearer " + PH).put("Cookie", "sid=abc").put("X-Api-Key", "k-literal").put("X-Custom-Token", "t-literal")
                .put("PROXY-AUTHORIZATION", "Basic eA==").put("X-Trace", "id:" + PH).put("X-Plain", "hello");
    }
    static String run(JSONObject r) { return Http.request(r, new Secrets(java.util.Collections.singletonMap("tok", SECRET)), new Http.Call()); }
    static void clear() { seenA.clear(); seenB.clear(); }
    static boolean anySecret(List<Seen> l) { for (Seen s : l) { if (s.path.contains(SECRET) || s.body.contains(SECRET)) return true; for (String v : s.headers.values()) if (v.contains(SECRET)) return true; } return false; }

    public static void main(String[] a) throws Exception {
        HttpServer A = serve(true), B = serve(false); portA = A.getAddress().getPort(); portB = B.getAddress().getPort();
        try {
            // 1. Logins and secret-bearing headers do not follow a redirect to another origin, for every redirect status.
            for (int code : new int[]{301, 302, 303, 307, 308}) {
                clear(); String res = run(req("http://127.0.0.1:" + portA + "/redir-" + code, "GET", null, loginHeaders()));
                ok(res.contains("\"ok\":true") && res.contains("landed"), code + ": the redirect is still followed");
                ok(seenA.size() == 1 && "Bearer " .length() > 0 && seenA.get(0).headers.containsKey("authorization") && seenA.get(0).headers.get("authorization").equals("Bearer " + SECRET), code + ": the first site still gets its login");
                Seen b = seenB.get(0);
                ok(!b.headers.containsKey("authorization"), code + ": Authorization not forwarded");
                ok(!b.headers.containsKey("cookie"), code + ": Cookie not forwarded");
                ok(!b.headers.containsKey("x-api-key"), code + ": X-Api-Key not forwarded");
                ok(!b.headers.containsKey("x-custom-token"), code + ": X-Custom-Token not forwarded");
                ok(!b.headers.containsKey("proxy-authorization"), code + ": Proxy-Authorization (any case) not forwarded");
                ok(!b.headers.containsKey("x-trace"), code + ": a header that held a secret is not forwarded");
                ok("hello".equals(b.headers.get("x-plain")), code + ": harmless headers still are");
                ok(!anySecret(seenB) && !res.contains(SECRET), code + ": the secret value never reaches the other site or the result");
            }
            // 2. Same-origin redirects keep working exactly as before.
            clear(); run(req("http://127.0.0.1:" + portA + "/same", "GET", null, loginHeaders()));
            ok(seenA.size() == 2 && ("Bearer " + SECRET).equals(seenA.get(1).headers.get("authorization")) && "sid=abc".equals(seenA.get(1).headers.get("cookie")), "same-origin redirect keeps the login headers");
            // 3. A secret in the body is never re-sent to another origin by 307/308.
            for (int code : new int[]{307, 308}) {
                clear(); String res = run(req("http://127.0.0.1:" + portA + "/redir-" + code, "POST", "{\"key\":\"" + PH + "\"}", null));
                ok(res.contains("\"code\":\"H311\"") && seenB.isEmpty(), code + ": a body with a secret is refused, nothing reaches the other site");
                ok(!res.contains(SECRET), code + ": the refusal does not echo the secret");
            }
            // 4. A body without secrets still follows a 307, but still without logins.
            clear(); String r4 = run(req("http://127.0.0.1:" + portA + "/redir-307", "POST", "{\"a\":1}", loginHeaders()));
            ok(r4.contains("landed") && seenB.size() == 1 && "{\"a\":1}".equals(seenB.get(0).body) && !seenB.get(0).headers.containsKey("authorization"), "plain body follows a 307 but the login does not");
            // 5. Once a redirect has left the first site, coming back does not restore the logins.
            clear(); run(req("http://127.0.0.1:" + portA + "/bounce", "GET", null, loginHeaders()));
            Seen last = seenA.get(seenA.size() - 1);
            ok(last.path.equals("/landing") && !last.headers.containsKey("authorization") && !last.headers.containsKey("cookie"), "A -> B -> A does not bring the login back");
            // 6. localhost vs 127.0.0.1 is a different origin too.
            clear(); run(req("http://localhost:" + portA + "/same", "GET", null, loginHeaders()));
            ok(seenA.size() == 2 && !seenA.get(1).headers.containsKey("authorization"), "a different host name for the same machine counts as another site");
            // 7. No redirect: headers are sent untouched.
            clear(); run(req("http://127.0.0.1:" + portA + "/landing", "GET", null, loginHeaders()));
            ok(("Bearer " + SECRET).equals(seenA.get(0).headers.get("authorization")) && "id:" .length() > 0 && ("id:" + SECRET).equals(seenA.get(0).headers.get("x-trace")), "without a redirect nothing is dropped");
        } finally { A.stop(0); B.stop(0); }
        System.out.println(checks + " checks, " + failures + " failed");
        System.exit(failures == 0 ? 0 : 1);
    }
}

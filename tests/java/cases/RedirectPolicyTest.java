package app.flow;

import java.net.URL;

public class RedirectPolicyTest {
    static int failures = 0, checks = 0;
    static void ok(boolean c, String w) { checks++; if (!c) { failures++; System.out.println("FAIL: " + w); } else System.out.println("ok:   " + w); }
    public static void main(String[] a) throws Exception {
        URL base = new URL("https://api.example.com/x");
        ok(RedirectPolicy.sameOrigin(base, new URL("https://API.example.com:443/y?z=1")), "same host, default port, any case = same origin");
        ok(!RedirectPolicy.sameOrigin(base, new URL("http://api.example.com/x")), "https -> http (downgrade) = other origin");
        ok(!RedirectPolicy.sameOrigin(base, new URL("https://api.example.com:8443/x")), "other port = other origin");
        ok(!RedirectPolicy.sameOrigin(base, new URL("https://evil.example.org/x")), "other host = other origin");
        ok(!RedirectPolicy.sameOrigin(base, new URL("https://example.com/x")), "parent domain = other origin");
        ok(!RedirectPolicy.sameOrigin(base, new URL("https://api.example.com.evil.org/x")), "look-alike suffix = other origin");
        for (String h : new String[]{"Authorization", "authorization", "PROXY-AUTHORIZATION", "Cookie", "X-Api-Key", "X-API-KEY", "apikey", "X-Auth-Token", "X-Access-Token", "X-Secret", "X-Session-Id", "X-Signature", "Client-Password"})
            ok(RedirectPolicy.isSensitiveHeader(h), h + " is sensitive");
        for (String h : new String[]{"Accept", "Content-Type", "User-Agent", "X-Plain", "If-None-Match", "Accept-Language"})
            ok(!RedirectPolicy.isSensitiveHeader(h), h + " is not sensitive");
        ok(!RedirectPolicy.isSensitiveHeader(null), "null name is not sensitive");
        System.out.println(checks + " checks, " + failures + " failed");
        System.exit(failures == 0 ? 0 : 1);
    }
}

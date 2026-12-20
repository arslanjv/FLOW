package app.flow;

import java.net.URL;
import java.util.Locale;

/** Rules for what may follow an HTTP redirect to a different site. No Android or JSON dependencies, so it is unit-tested on the JVM. */
final class RedirectPolicy {
    private RedirectPolicy() {}

    /** scheme://host:port in lower case, with the default port filled in. */
    static String origin(URL u) {
        int port = u.getPort() == -1 ? u.getDefaultPort() : u.getPort();
        return u.getProtocol().toLowerCase(Locale.ROOT) + "://" + u.getHost().toLowerCase(Locale.ROOT) + ":" + port;
    }

    static boolean sameOrigin(URL a, URL b) { return origin(a).equals(origin(b)); }

    /** Headers that carry a login or key. They are never forwarded to a different origin. */
    static boolean isSensitiveHeader(String name) {
        if (name == null) return false;
        String n = name.toLowerCase(Locale.ROOT);
        return n.equals("authorization") || n.equals("proxy-authorization") || n.equals("cookie") || n.equals("cookie2")
                || n.contains("token") || n.contains("secret") || n.contains("password") || n.contains("passwd") || n.contains("credential")
                || n.contains("api-key") || n.contains("api_key") || n.contains("apikey") || n.contains("auth") || n.contains("session") || n.contains("signature");
    }

    /** True for the headers that count as "the request carries a login" when deciding about plain http. */
    static boolean isCredentialHeader(String name) {
        if (name == null) return false;
        String n = name.toLowerCase(Locale.ROOT);
        return n.equals("authorization") || n.equals("cookie") || n.equals("x-api-key") || n.equals("proxy-authorization");
    }
}

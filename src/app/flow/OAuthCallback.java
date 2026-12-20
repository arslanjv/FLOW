package app.flow;

import java.net.URLDecoder;
import java.nio.charset.Charset;
import java.security.MessageDigest;

/** Reads the browser's sign-in answer. No Android dependencies, so it is unit-tested on the JVM. */
final class OAuthCallback {
    private OAuthCallback() {}
    private static final Charset UTF8 = Charset.forName("UTF-8");

    /** Thrown when the answer is not for the sign-in that is waiting (missing or different state). */
    static final class StateException extends IllegalStateException { StateException(String m) { super(m); } }

    /** Returns the authorization code from a callback address. The state value must be present and must equal the expected one. */
    static String codeFromCallback(String pasted, String expectedState) throws Exception {
        if (pasted == null) throw new IllegalStateException("No sign-in address found.");
        String q = pasted.trim();
        if (q.indexOf('#') >= 0) q = q.substring(0, q.indexOf('#'));
        if (q.indexOf('?') >= 0) q = q.substring(q.indexOf('?') + 1);
        if (q.indexOf('=') < 0) throw new IllegalStateException("That is not a sign-in address. To enter only the code, use \"Enter the code instead\".");
        String code = null, state = null, error = null;
        for (String kv : q.split("&")) {
            int i = kv.indexOf('='); if (i < 0) continue;
            String k = kv.substring(0, i), v = URLDecoder.decode(kv.substring(i + 1), "UTF-8");
            if (k.equals("code")) code = v; else if (k.equals("state")) state = v; else if (k.equals("error")) error = v;
        }
        if (state == null || state.length() == 0) throw new StateException("The sign-in answer has no state value, so Flow cannot tell it belongs to this request. Press Sign in again.");
        if (expectedState == null || !MessageDigest.isEqual(state.getBytes(UTF8), expectedState.getBytes(UTF8))) throw new StateException("The sign-in answer does not belong to this request.");
        if (error != null) throw new IllegalStateException("The service said: " + error);
        if (code == null || code.length() == 0) throw new IllegalStateException("No sign-in code found in that address.");
        return code;
    }

    /** A code typed or pasted on its own. This is the separate, explicit manual flow: PKCE protects it, there is no state to check. */
    static String manualCode(String typed) {
        String c = typed == null ? "" : typed.trim();
        if (c.length() == 0) throw new IllegalStateException("Enter the sign-in code.");
        if (c.contains("://") || c.indexOf('?') >= 0 || c.indexOf('&') >= 0 || c.indexOf('#') >= 0 || c.matches(".*\\s.*"))
            throw new IllegalStateException("That looks like an address, not a code. Paste an address in the address box instead.");
        return c;
    }
}

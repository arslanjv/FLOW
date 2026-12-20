package app.flow;

import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Test stand-in for Secrets (the real one needs Android Keystore). Same placeholder format and same substitute() contract. */
final class Secrets {
    private static final Pattern PLACEHOLDER = Pattern.compile("\u0001SECRET:([A-Za-z0-9_.-]+)\u0001");
    private final Map<String, String> values;
    Secrets(Map<String, String> values) { this.values = values; }
    String substitute(String in) throws Exception {
        Matcher m = PLACEHOLDER.matcher(in); StringBuffer out = new StringBuffer();
        while (m.find()) { String v = values.get(m.group(1)); if (v == null) throw new IllegalStateException("no secret " + m.group(1)); m.appendReplacement(out, Matcher.quoteReplacement(v)); }
        m.appendTail(out); return out.toString();
    }
}

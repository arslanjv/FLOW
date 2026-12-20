package app.flow;

public class OAuthCallbackTest {
    static int failures = 0, checks = 0;
    static void ok(boolean c, String w) { checks++; if (!c) { failures++; System.out.println("FAIL: " + w); } else System.out.println("ok:   " + w); }
    interface Run { Object go() throws Exception; }
    static Throwable thrown(Run r) { try { r.go(); return null; } catch (Throwable t) { return t; } }
    static final String S = "st4te-abc_123";
    public static void main(String[] x) throws Exception {
        ok("C0DE".equals(OAuthCallback.codeFromCallback("http://127.0.0.1:5/cb?code=C0DE&state=" + S, S)), "matching state returns the code");
        ok("a b".equals(OAuthCallback.codeFromCallback("/cb?state=" + S + "&code=a%20b", S)), "parameters in any order, percent-decoded");
        ok("C0DE".equals(OAuthCallback.codeFromCallback("http://127.0.0.1:5/cb?code=C0DE&state=" + S + "#frag", S)), "fragment is ignored");
        ok("C0DE".equals(OAuthCallback.codeFromCallback("code=C0DE&state=" + S, S)), "bare query string with state is accepted");
        Throwable t;
        t = thrown(new Run() { public Object go() throws Exception { return OAuthCallback.codeFromCallback("http://127.0.0.1:5/cb?code=C0DE", S); } });
        ok(t instanceof OAuthCallback.StateException, "missing state is rejected");
        t = thrown(new Run() { public Object go() throws Exception { return OAuthCallback.codeFromCallback("http://127.0.0.1:5/cb?code=C0DE&state=", S); } });
        ok(t instanceof OAuthCallback.StateException, "empty state is rejected");
        t = thrown(new Run() { public Object go() throws Exception { return OAuthCallback.codeFromCallback("http://127.0.0.1:5/cb?code=C0DE&state=other", S); } });
        ok(t instanceof OAuthCallback.StateException, "different state is rejected");
        t = thrown(new Run() { public Object go() throws Exception { return OAuthCallback.codeFromCallback("http://127.0.0.1:5/cb?code=C0DE&state=" + S + "x", S); } });
        ok(t instanceof OAuthCallback.StateException, "state that only starts the same is rejected");
        t = thrown(new Run() { public Object go() throws Exception { return OAuthCallback.codeFromCallback("http://127.0.0.1:5/cb?code=C0DE&state=" + S.toUpperCase(), S); } });
        ok(t instanceof OAuthCallback.StateException, "state comparison is case-sensitive");
        t = thrown(new Run() { public Object go() throws Exception { return OAuthCallback.codeFromCallback("http://127.0.0.1:5/cb?code=C0DE&state=" + S, null); } });
        ok(t instanceof OAuthCallback.StateException, "no expected state (nothing waiting) rejects everything");
        t = thrown(new Run() { public Object go() throws Exception { return OAuthCallback.codeFromCallback("C0DE", S); } });
        ok(t instanceof IllegalStateException && !(t instanceof OAuthCallback.StateException) && t.getMessage().contains("code instead"), "a bare code is not accepted on the address path");
        t = thrown(new Run() { public Object go() throws Exception { return OAuthCallback.codeFromCallback("/cb?error=access_denied&state=" + S, S); } });
        ok(t != null && t.getMessage().contains("access_denied") && !(t instanceof OAuthCallback.StateException), "an error answer with the right state reports the service's error");
        t = thrown(new Run() { public Object go() throws Exception { return OAuthCallback.codeFromCallback("/cb?error=access_denied", S); } });
        ok(t instanceof OAuthCallback.StateException, "an error answer without state is still rejected as not ours");
        t = thrown(new Run() { public Object go() throws Exception { return OAuthCallback.codeFromCallback("/cb?state=" + S, S); } });
        ok(t != null && t.getMessage().contains("No sign-in code"), "right state but no code is an error");
        // Manual code flow: separate and explicit.
        ok("4/0AbC-d_e.f".equals(OAuthCallback.manualCode("  4/0AbC-d_e.f \n")), "manual code: trimmed, slashes and dots kept");
        for (final String bad : new String[]{"", "   ", "http://127.0.0.1:5/cb?code=C0DE&state=" + S, "code=C0DE&state=x", "a b", "abc#def", "?code=x"}) {
            t = thrown(new Run() { public Object go() { return OAuthCallback.manualCode(bad); } });
            ok(t instanceof IllegalStateException, "manual code rejects: '" + bad + "'");
        }
        System.out.println(checks + " checks, " + failures + " failed");
        System.exit(failures == 0 ? 0 : 1);
    }
}

package app.flow;

import org.json.JSONObject;
import java.io.*;
import java.net.*;

public class NetTest {
    static int fails = 0;
    static void check(String n, boolean ok) { System.out.println((ok ? "PASS " : "FAIL ") + n); if (!ok) fails++; }
    static String http(int port, String req) throws Exception {
        Socket s = new Socket("127.0.0.1", port); s.setSoTimeout(8000);
        s.getOutputStream().write(req.getBytes("UTF-8")); s.getOutputStream().flush();
        ByteArrayOutputStream b = new ByteArrayOutputStream(); byte[] buf = new byte[4096]; int n;
        while ((n = s.getInputStream().read(buf)) > 0) b.write(buf, 0, n);
        s.close(); return b.toString("UTF-8");
    }
    public static void main(String[] a) throws Exception {
        JSONObject r = new JSONObject(Shell.request(new JSONObject().put("command", "echo hi; echo err 1>&2; exit 3")));
        check("shell stdout", r.getString("stdout").equals("hi\n")); check("shell stderr+code", r.getString("stderr").equals("err\n") && r.getInt("code") == 3);
        r = new JSONObject(Shell.request(new JSONObject().put("command", "sleep 5").put("timeoutMs", 1000)));
        check("shell timeout", r.getBoolean("timedOut"));
        r = new JSONObject(Shell.request(new JSONObject().put("command", "id").put("as", "root")));
        check("root without su is a clear error or runs", r.optBoolean("ok") || r.optString("code").equals("S002"));
        r = new JSONObject(Shell.request(new JSONObject().put("command", "  ")));
        check("empty command refused", !r.getBoolean("ok"));

        final WebhookServer[] ref = new WebhookServer[1];
        ref[0] = new WebhookServer(new WebhookServer.Sink() { public void deliver(JSONObject ev) {
            try {
                if (ev.getString("name").equals("quick")) ref[0].respond(ev.getString("requestId"), 200, "application/json", "{\"got\":" + JSONObject.quote(ev.getString("body")) + ",\"q\":" + JSONObject.quote(ev.getJSONObject("query").optString("x")) + "}");
            } catch (Exception e) { e.printStackTrace(); }
        } }, "tok123");
        ref[0].start(0, false); int port = ref[0].port();
        String ok = http(port, "POST /hook/quick?x=a%20b HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer tok123\r\nContent-Length: 5\r\n\r\nhello");
        check("webhook answers with workflow body", ok.startsWith("HTTP/1.1 200") && ok.contains("\"got\":\"hello\"") && ok.contains("\"q\":\"a b\""));
        check("wrong token is 401", http(port, "GET /hook/quick HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer nope\r\n\r\n").startsWith("HTTP/1.1 401"));
        check("no token is 401", http(port, "GET /hook/quick HTTP/1.1\r\nHost: x\r\n\r\n").startsWith("HTTP/1.1 401"));
        check("token in query works", http(port, "GET /hook/quick?token=tok123 HTTP/1.1\r\nHost: x\r\n\r\n").startsWith("HTTP/1.1 200"));
        check("other path is 404", http(port, "GET /admin HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer tok123\r\n\r\n").startsWith("HTTP/1.1 404"));
        check("oversized body refused", http(port, "POST /hook/quick HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer tok123\r\nContent-Length: 99999999\r\n\r\n").startsWith("HTTP/1.1 413"));
        ref[0].stop();
        Thread.sleep(200); boolean closed; try { new Socket("127.0.0.1", port).close(); closed = false; } catch (Exception e) { closed = true; }
        check("stopped server refuses connections", closed);
        System.exit(fails == 0 ? 0 : 1);
    }
}

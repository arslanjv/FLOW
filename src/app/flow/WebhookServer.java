package app.flow;

import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** A small web server inside Flow so other things (your computer, Termux, Tasker, a home server, another phone) can start
 *  workflows:  POST http://PHONE:PORT/hook/NAME  with  Authorization: Bearer TOKEN.
 *  It only answers requests that carry the token. By default it listens on this phone only. */
final class WebhookServer {
    interface Sink { void deliver(JSONObject ev); }
    private static final int MAX_BODY = 1 << 20;
    private final Sink sink; private final String token; volatile String mcpToken = "";
    private ServerSocket server; private Thread thread; volatile boolean running;
    private final Map<String, Pending> waiting = new ConcurrentHashMap<String, Pending>();
    private int seq = 0;

    private static final class Pending { volatile boolean done; final CountDownLatch latch = new CountDownLatch(1); volatile int status = 200; volatile String type = "application/json"; volatile String body = "{\"ok\":true}"; }

    WebhookServer(Sink sink, String token, String mcpToken) { this.sink = sink; this.token = token; this.mcpToken = mcpToken == null ? "" : mcpToken; }

    synchronized void start(int port, boolean all) throws Exception {
        stop();
        server = new ServerSocket(port, 20, all ? null : InetAddress.getByName("127.0.0.1"));
        running = true;
        thread = new Thread(new Runnable() { public void run() {
            while (running) {
                try { final Socket s = server.accept(); new Thread(new Runnable() { public void run() { handle(s); } }, "flow-hook").start(); }
                catch (Exception e) { if (!running) return; }
            }
        } }, "flow-hook-accept");
        thread.start();
    }
    synchronized void stop() {
        running = false;
        try { if (server != null) server.close(); } catch (Exception e) { /* ignore */ }
        server = null;
    }
    int port() { return server == null ? 0 : server.getLocalPort(); }

    void respond(String id, int status, String type, String body) {
        Pending p = waiting.get(id);
        if (p == null || p.done) return;
        p.done = true;
        p.status = status; p.type = type == null || type.length() == 0 ? "application/json" : type; p.body = body == null ? "" : body; p.latch.countDown();
    }

    private static boolean same(String a, String b) {
        try { return MessageDigest.isEqual(a.getBytes("UTF-8"), b.getBytes("UTF-8")); } catch (Exception e) { return false; }
    }

    private void handle(Socket s) {
        try {
            s.setSoTimeout(15000);
            InputStream in = s.getInputStream(); OutputStream out = s.getOutputStream();
            String line = readLine(in);
            if (line == null) { s.close(); return; }
            String[] rl = line.split(" ");
            if (rl.length < 2) { send(out, 400, "text/plain", "bad request"); s.close(); return; }
            String method = rl[0], target = rl[1];
            Map<String, String> hdr = new HashMap<String, String>(); String h; int count = 0;
            while ((h = readLine(in)) != null && h.length() > 0 && count++ < 60) { int i = h.indexOf(':'); if (i > 0) hdr.put(h.substring(0, i).trim().toLowerCase(), h.substring(i + 1).trim()); }
            int len = 0; try { len = Integer.parseInt(hdr.containsKey("content-length") ? hdr.get("content-length") : "0"); } catch (Exception e) { len = 0; }
            if (len > MAX_BODY) { send(out, 413, "text/plain", "too large"); s.close(); return; }
            byte[] body = new byte[Math.max(0, len)]; int off = 0;
            while (off < len) { int k = in.read(body, off, len - off); if (k < 0) break; off += k; }
            String path = target, query = ""; int q = target.indexOf('?');
            if (q >= 0) { path = target.substring(0, q); query = target.substring(q + 1); }
            JSONObject qs = new JSONObject();
            for (String kv : query.split("&")) { if (kv.length() == 0) continue; int e = kv.indexOf('='); String k = dec(e < 0 ? kv : kv.substring(0, e)), v = e < 0 ? "" : dec(kv.substring(e + 1)); qs.put(k, v); }
            String auth = hdr.containsKey("authorization") ? hdr.get("authorization") : "";
            String given = auth.startsWith("Bearer ") ? auth.substring(7).trim() : qs.optString("token", "");
            if (path.equals("/mcp") || path.equals("/mcp/")) { handleMcp(s, out, method, given, hdr, body, off); return; }
            if (!same(given, token)) { send(out, 401, "application/json", "{\"ok\":false,\"error\":\"missing or wrong token\"}"); s.close(); return; }
            if (!path.startsWith("/hook/") || path.length() < 7) { send(out, 404, "application/json", "{\"ok\":false,\"error\":\"use /hook/NAME\"}"); s.close(); return; }
            String name = dec(path.substring(6)); qs.remove("token");
            String id = "w" + (++seq) + "_" + System.nanoTime();
            Pending p = new Pending(); waiting.put(id, p);
            JSONObject ev = new JSONObject();
            ev.put("type", "webhook"); ev.put("requestId", id); ev.put("name", name); ev.put("method", method); ev.put("query", qs);
            JSONObject hj = new JSONObject(); for (Map.Entry<String, String> e : hdr.entrySet()) if (!e.getKey().equals("authorization")) hj.put(e.getKey(), e.getValue());
            ev.put("headers", hj); ev.put("body", new String(body, 0, off, "UTF-8"));
            sink.deliver(ev);
            boolean answered = p.latch.await(25, TimeUnit.SECONDS);
            waiting.remove(id);
            if (answered) send(out, p.status, p.type, p.body); else send(out, 202, "application/json", "{\"ok\":true,\"queued\":true}");
            s.close();
        } catch (Exception e) { try { s.close(); } catch (Exception x) { /* ignore */ } }
    }
    /** MCP (Model Context Protocol) over plain HTTP: POST /mcp carries one JSON-RPC message or a batch. The page answers it. */
    private void handleMcp(Socket s, OutputStream out, String method, String given, Map<String, String> hdr, byte[] body, int len) throws Exception {
        String mt = mcpToken;
        if (mt.length() == 0 || !same(given, mt)) { send(out, 401, "application/json", "{\"jsonrpc\":\"2.0\",\"id\":null,\"error\":{\"code\":-32001,\"message\":\"Missing or wrong Flow AI token.\"}}"); s.close(); return; }
        if (method.equals("GET")) { send(out, 405, "application/json", "{\"error\":\"Use POST. This server has no event stream.\"}"); s.close(); return; }
        if (method.equals("DELETE")) { send(out, 200, "application/json", "{}"); s.close(); return; }
        if (!method.equals("POST")) { send(out, 405, "application/json", "{\"error\":\"Use POST.\"}"); s.close(); return; }
        String id = "m" + (++seq) + "_" + System.nanoTime();
        Pending p = new Pending(); waiting.put(id, p);
        JSONObject ev = new JSONObject();
        ev.put("type", "mcp"); ev.put("requestId", id); ev.put("body", new String(body, 0, len, "UTF-8"));
        sink.deliver(ev);
        boolean answered = p.latch.await(55, TimeUnit.SECONDS);
        waiting.remove(id);
        if (answered) send(out, p.status, p.type, p.body);
        else send(out, 200, "application/json", "{\"jsonrpc\":\"2.0\",\"id\":null,\"error\":{\"code\":-32000,\"message\":\"Flow did not answer in time. Open the Flow app, or turn on Keep running in its settings.\"}}");
        s.close();
    }
    private static String dec(String v) { try { return URLDecoder.decode(v, "UTF-8"); } catch (Exception e) { return v; } }
    private static String readLine(InputStream in) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream(); int c;
        while ((c = in.read()) >= 0) { if (c == '\n') break; if (c != '\r') b.write(c); if (b.size() > 16384) return null; }
        if (c < 0 && b.size() == 0) return null;
        return b.toString("UTF-8");
    }
    private static void send(OutputStream out, int status, String type, String body) throws Exception {
        byte[] b = body.getBytes("UTF-8");
        String head = "HTTP/1.1 " + status + " " + (status == 200 ? "OK" : status == 202 ? "Accepted" : status == 401 ? "Unauthorized" : status == 404 ? "Not Found" : status == 405 ? "Method Not Allowed" : "Status") + "\r\nContent-Type: " + type + "; charset=utf-8\r\nContent-Length: " + b.length + "\r\nConnection: close\r\n\r\n";
        out.write(head.getBytes("UTF-8")); out.write(b); out.flush();
    }
}

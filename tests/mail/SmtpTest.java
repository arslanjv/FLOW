package app.flow;

import java.io.*;
import java.net.*;
import java.util.*;

public class SmtpTest {
    static int fails = 0;
    static void check(String n, boolean ok) { System.out.println((ok ? "PASS " : "FAIL ") + n); if (!ok) fails++; }
    static final List<String> got = Collections.synchronizedList(new ArrayList<String>());
    static String data = "";

    public static void main(String[] a) throws Exception {
        final ServerSocket ss = new ServerSocket(0, 5, InetAddress.getByName("127.0.0.1"));
        Thread t = new Thread(new Runnable() { public void run() {
            try { while (true) { final Socket s = ss.accept(); serve(s); } } catch (Exception e) { /* closed */ }
        } }); t.setDaemon(true); t.start();
        int port = ss.getLocalPort();
        check("base64 encoder matches the standard vector", Smtp.enc("foobar".getBytes("UTF-8")).equals("Zm9vYmFy") && Smtp.enc("fooba".getBytes("UTF-8")).equals("Zm9vYmE=") && Smtp.enc("f".getBytes("UTF-8")).equals("Zg=="));
        check("non-ASCII subject is encoded", Smtp.word("Café").startsWith("=?UTF-8?B?") && Smtp.word("Plain").equals("Plain"));
        int n = Smtp.send("127.0.0.1", port, "none", true, "me@x.com", "pw", "me@x.com", "Me Ü", "a@y.com, B <b@y.com>", "c@y.com", "d@y.com", "Hello Wörld", "Line one\n.\nLine three", "");
        check("sends to to, cc and bcc", n == 4);
        check("login uses AUTH PLAIN", got.contains("AUTH PLAIN " + Smtp.enc("\0me@x.com\0pw".getBytes("UTF-8"))));
        check("envelope addresses are bare", got.contains("MAIL FROM:<me@x.com>") && got.contains("RCPT TO:<b@y.com>") && got.contains("RCPT TO:<d@y.com>"));
        check("bcc is not in the headers", !data.contains("d@y.com") && data.contains("To: a@y.com, b@y.com") && data.contains("Cc: c@y.com"));
        check("body is base64 and survives a lone dot line", data.contains("Content-Transfer-Encoding: base64") && data.contains(Smtp.enc("Line one\n.\nLine three".getBytes("UTF-8")).substring(0, 20)));
        try { Smtp.send("127.0.0.1", port, "none", true, "", "", "bad", "", "a@y.com", "", "", "s", "t", ""); check("bad sender refused", false); } catch (Smtp.SmtpError e) { check("bad sender refused", e.code.equals("E_ARG")); }
        try { Smtp.send("127.0.0.1", port, "none", true, "", "", "me@x.com", "", "a@y.com", "", "", "s\r\nBcc: evil@z.com", "t", ""); check("header injection refused", false); } catch (Smtp.SmtpError e) { check("header injection refused", e.code.equals("E_ARG")); }
        try { Smtp.send("127.0.0.1", port, "none", false, "", "", "me@x.com", "", "a@y.com", "", "", "s", "t", ""); check("private address refused by default", false); } catch (Smtp.SmtpError e) { check("private address refused by default", e.code.equals("E_PRIVATE")); }
        try { Smtp.send("localhost", port, "none", false, "", "", "me@x.com", "", "a@y.com", "", "", "s", "t", ""); } catch (Smtp.SmtpError e) { /* private first */ }
        try { Smtp.send("127.0.0.1", port, "none", true, "me@x.com", "WRONG", "me@x.com", "", "a@y.com", "", "", "s", "t", ""); check("wrong password gives a clear message", false); } catch (Smtp.SmtpError e) { check("wrong password gives a clear message", e.code.equals("E_AUTH") && e.getMessage().contains("app password")); }
        System.exit(fails);
    }

    static void serve(Socket s) throws Exception {
        BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), "ISO-8859-1")); OutputStream o = s.getOutputStream();
        w(o, "220 fake ESMTP"); String l; boolean body = false; StringBuilder d = new StringBuilder();
        while ((l = in.readLine()) != null) {
            if (body) { if (l.equals(".")) { body = false; data = d.toString(); w(o, "250 queued"); } else d.append(l).append("\r\n"); continue; }
            got.add(l);
            if (l.startsWith("EHLO")) { o.write("250-fake\r\n250 AUTH PLAIN LOGIN\r\n".getBytes()); o.flush(); }
            else if (l.startsWith("AUTH PLAIN")) w(o, l.endsWith(Smtp.enc("\0me@x.com\0pw".getBytes("UTF-8"))) ? "235 ok" : "535 5.7.8 bad credentials");
            else if (l.startsWith("DATA")) { body = true; d.setLength(0); w(o, "354 go"); }
            else if (l.startsWith("QUIT")) { w(o, "221 bye"); break; }
            else w(o, "250 ok");
        }
        s.close();
    }
    static void w(OutputStream o, String s) throws IOException { o.write((s + "\r\n").getBytes("ISO-8859-1")); o.flush(); }
}

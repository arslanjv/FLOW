package app.flow;
public class MailTest {
    static int bad = 0;
    static void ok(boolean c, String m) { System.out.println((c ? "PASS " : "FAIL ") + m); if (!c) bad++; }
    public static void main(String[] a) throws Exception {
        int port = Integer.parseInt(a[0]);
        Mail.Result base = Mail.fetch("127.0.0.1", port, false, true, "sam", "secret-pass", "INBOX", true, 0, "", "", 0);
        ok(base.uidNext == 14 && base.uidValidity == 777 && base.messages.isEmpty(), "baseline returns UIDNEXT without messages");
        Mail.Result r = Mail.fetch("127.0.0.1", port, false, true, "sam", "secret-pass", "INBOX", false, 10, "", "", 777);
        ok(r.messages.size() == 3, "three new messages after uid 10 (got " + r.messages.size() + ")");
        Mail.Msg m = r.messages.get(0);
        ok(m.uid == 11 && m.from.equals("hr@acme.example") && m.fromName.equals("Priya Nair"), "sender parsed: " + m.fromName + " <" + m.from + ">");
        ok(m.subject.equals("Interview scheduled – Backend engineer"), "base64 UTF-8 subject decoded: " + m.subject);
        ok(m.text.startsWith("Hi Sam, your interview is on Monday 9 Dec at 3:30 PM with the platform team."), "quoted-printable text with soft break: " + m.text);
        ok(m.date.equals("2026-12-04T05:15:00Z"), "date converted to UTC: " + m.date);
        ok(r.messages.get(1).text.equals("Order\nArrives Thursday") || r.messages.get(1).text.replace("\n", " ").contains("Arrives Thursday"), "HTML-only base64 body turned into text: " + r.messages.get(1).text.replace("\n", "|"));
        ok(r.messages.get(2).attachments && r.messages.get(2).text.equals("See file."), "attachment flagged, body kept");
        ok(r.cursor == 14, "cursor moves to UIDNEXT");
        Mail.Result f = Mail.fetch("127.0.0.1", port, false, true, "sam", "secret-pass", "INBOX", false, 10, "ACME", "interview", 777);
        ok(f.messages.size() == 1 && f.messages.get(0).uid == 11, "from + subject filters are case-insensitive and on decoded text");
        Mail.Result none = Mail.fetch("127.0.0.1", port, false, true, "sam", "secret-pass", "INBOX", false, 13, "", "", 777);
        ok(none.messages.isEmpty() && none.cursor == 14, "nothing new after the last uid");
        Mail.Result reset = Mail.fetch("127.0.0.1", port, false, true, "sam", "secret-pass", "INBOX", false, 10, "", "", 123);
        ok(reset.messages.isEmpty() && reset.uidValidity == 777, "changed UIDVALIDITY resets instead of replaying");
        try { Mail.fetch("127.0.0.1", port, false, true, "sam", "wrong", "INBOX", true, 0, "", "", 0); ok(false, "wrong password must fail"); }
        catch (Mail.MailError e) { ok(e.code.equals("M401") && e.getMessage().contains("refused the login"), "wrong password: " + e.getMessage()); }
        try { Mail.fetch("127.0.0.1", port, false, false, "sam", "x", "INBOX", true, 0, "", "", 0); ok(false, "private host must be blocked"); }
        catch (Mail.MailError e) { ok(e.code.equals("M403"), "loopback blocked unless private networks are allowed"); }
        try { Mail.fetch("example.com", 143, false, false, "sam", "x", "INBOX", true, 0, "", "", 0); ok(false, "plain must be refused"); }
        catch (Exception e) { ok(true, "unencrypted remote connection refused or unreachable: " + e.getMessage().substring(0, Math.min(60, e.getMessage().length()))); }
        try { Mail.q("a\r\nb"); ok(false, "CRLF must be rejected"); } catch (Mail.MailError e) { ok(true, "line breaks in settings rejected"); }
        System.exit(bad);
    }
}

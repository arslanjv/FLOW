"""A tiny IMAP server for testing Mail.java. Usage: python3 fake_imap.py <port>. Plain TCP, loopback only."""
import socketserver, sys, re
MSGS = {
 11: b"From: \"Priya Nair\" <hr@acme.example>\r\nSubject: =?UTF-8?B?SW50ZXJ2aWV3IHNjaGVkdWxlZCDigJMgQmFja2VuZCBlbmdpbmVlcg==?=\r\nDate: Fri, 04 Dec 2026 10:15:00 +0500\r\nMessage-ID: <a1@acme.example>\r\nContent-Type: multipart/alternative; boundary=\"BND\"\r\n\r\n--BND\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nHi Sam,=20your interview is on Monday 9 Dec at 3:30 PM with the =\r\nplatform team.\r\n--BND\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>html version</p>\r\n--BND--\r\n",
 12: b"From: shop@example.com\r\nSubject: Your order shipped\r\nDate: Fri, 04 Dec 2026 11:00:00 +0000\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\nPGgxPk9yZGVyPC9oMT48cD5BcnJpdmVzIDxiPlRodXJzZGF5PC9iPjwvcD4=\r\n",
 13: b"From: Boss <boss@corp.example>\r\nSubject: Report attached\r\nDate: Fri, 04 Dec 2026 12:00:00 +0000\r\nContent-Type: multipart/mixed; boundary=\"X\"\r\n\r\n--X\r\nContent-Type: text/plain\r\n\r\nSee file.\r\n--X\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename=a.pdf\r\nContent-Transfer-Encoding: base64\r\n\r\nJVBERi0=\r\n--X--\r\n",
}
UIDNEXT = 14
class H(socketserver.StreamRequestHandler):
    def w(self, s): self.wfile.write(s if isinstance(s, bytes) else s.encode('latin1')); self.wfile.flush()
    def handle(self):
        self.w("* OK fake imap ready\r\n")
        while True:
            line = self.rfile.readline()
            if not line: return
            t, _, rest = line.decode('latin1').strip().partition(' ')
            cmd = rest.split(' ', 1)[0].upper()
            if cmd == 'LOGIN':
                ok = '"sam" "secret-pass"' in rest
                self.w(t + (" OK logged in\r\n" if ok else " NO [AUTHENTICATIONFAILED] Invalid credentials\r\n"))
            elif cmd == 'EXAMINE': self.w("* 3 EXISTS\r\n* OK [UIDVALIDITY 777] ok\r\n* OK [UIDNEXT %d] next\r\n%s OK [READ-ONLY] done\r\n" % (UIDNEXT, t))
            elif cmd == 'UID' and rest.upper().startswith('UID SEARCH'):
                m = re.search(r'UID (\d+):(\d+)', rest); a, b = int(m.group(1)), int(m.group(2))
                u = [str(k) for k in sorted(MSGS) if a <= k <= b]
                self.w("* SEARCH %s\r\n%s OK done\r\n" % (' '.join(u), t))
            elif cmd == 'UID' and rest.upper().startswith('UID FETCH'):
                u = int(re.search(r'FETCH (\d+)', rest).group(1)); body = MSGS[u]
                self.w(b"* 1 FETCH (UID %d BODY[]<0> {%d}\r\n" % (u, len(body)) + body + (")\r\n%s OK done\r\n" % t).encode())
            elif cmd == 'LOGOUT': self.w("* BYE\r\n%s OK bye\r\n" % t); return
            else: self.w(t + " BAD unknown\r\n")
class S(socketserver.ThreadingTCPServer): allow_reuse_address = True
S(('127.0.0.1', int(sys.argv[1])), H).serve_forever()

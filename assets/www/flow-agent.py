#!/usr/bin/env python3
"""Flow Agent: lets the Flow Android app run commands on this computer, Raspberry Pi, server or Termux.

  python3 flow-agent.py                 # listens on 0.0.0.0:8787, prints the address and a token
  python3 flow-agent.py --port 9000 --token MY_SECRET --files ~/work

Only Python 3 is needed (no packages). Every request must carry the token:  Authorization: Bearer TOKEN
The agent runs anything you tell Flow to run, with YOUR user's rights. Keep the token private, and run it only on networks you trust.

Endpoints
  GET  /health                 -> {"ok": true, "host": "...", "user": "..."}
  POST /run   {command, cwd?, timeout?}  -> {stdout, stderr, code, timedOut}
  POST /mcp   MCP over HTTP (tools: run_command, read_file, write_file, list_dir) for the Flow "Call MCP tool" node
"""
import argparse, hmac, json, os, secrets, socket, subprocess, sys, getpass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

CAP = 200_000
ARGS = None


def run_command(command, cwd=None, timeout=30):
    timeout = max(1, min(int(timeout or 30), 600))
    cwd = os.path.expanduser(cwd) if cwd else None
    if cwd and not os.path.isdir(cwd):
        return {"stdout": "", "stderr": "folder not found: " + cwd, "code": 127, "timedOut": False}
    try:
        p = subprocess.run(command, shell=True, cwd=cwd, capture_output=True, timeout=timeout)
        return {"stdout": p.stdout.decode("utf-8", "replace")[:CAP], "stderr": p.stderr.decode("utf-8", "replace")[:CAP], "code": p.returncode, "timedOut": False}
    except subprocess.TimeoutExpired as e:
        return {"stdout": (e.stdout or b"").decode("utf-8", "replace")[:CAP], "stderr": (e.stderr or b"").decode("utf-8", "replace")[:CAP], "code": -1, "timedOut": True}


def safe_path(p):
    root = os.path.realpath(os.path.expanduser(ARGS.files))
    full = os.path.realpath(os.path.join(root, os.path.expanduser(p)) if not os.path.isabs(os.path.expanduser(p)) else os.path.expanduser(p))
    if full != root and not full.startswith(root + os.sep):
        raise PermissionError("outside the allowed folder (%s). Start the agent with --files to change it." % root)
    return full


TOOLS = [
    {"name": "run_command", "description": "Run a shell command on this computer and return its output.",
     "inputSchema": {"type": "object", "properties": {"command": {"type": "string"}, "cwd": {"type": "string"}, "timeout": {"type": "number"}}, "required": ["command"]}},
    {"name": "read_file", "description": "Read a text file inside the allowed folder.",
     "inputSchema": {"type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"]}},
    {"name": "write_file", "description": "Write (replace) a text file inside the allowed folder.",
     "inputSchema": {"type": "object", "properties": {"path": {"type": "string"}, "content": {"type": "string"}}, "required": ["path", "content"]}},
    {"name": "list_dir", "description": "List a folder inside the allowed folder.",
     "inputSchema": {"type": "object", "properties": {"path": {"type": "string"}}}},
]


def call_tool(name, a):
    if name == "run_command":
        r = run_command(a.get("command", ""), a.get("cwd"), a.get("timeout", 30))
        text = r["stdout"] + (("\n[stderr]\n" + r["stderr"]) if r["stderr"] else "") + "\n[exit code %s%s]" % (r["code"], ", timed out" if r["timedOut"] else "")
        return {"content": [{"type": "text", "text": text}], "isError": r["code"] != 0}
    if name == "read_file":
        with open(safe_path(a["path"]), "r", encoding="utf-8", errors="replace") as f:
            return {"content": [{"type": "text", "text": f.read(CAP)}]}
    if name == "write_file":
        with open(safe_path(a["path"]), "w", encoding="utf-8") as f:
            f.write(a.get("content", ""))
        return {"content": [{"type": "text", "text": "written"}]}
    if name == "list_dir":
        d = safe_path(a.get("path", "."))
        names = sorted(n + ("/" if os.path.isdir(os.path.join(d, n)) else "") for n in os.listdir(d))
        return {"content": [{"type": "text", "text": "\n".join(names[:2000])}]}
    raise KeyError(name)


def mcp(msg):
    m, i = msg.get("method"), msg.get("id")
    if i is None:
        return None
    if m == "initialize":
        res = {"protocolVersion": "2025-03-26", "capabilities": {"tools": {}}, "serverInfo": {"name": "flow-agent", "version": "1.3"}}
    elif m == "tools/list":
        res = {"tools": TOOLS}
    elif m == "tools/call":
        p = msg.get("params") or {}
        try:
            res = call_tool(p.get("name"), p.get("arguments") or {})
        except KeyError:
            return {"jsonrpc": "2.0", "id": i, "error": {"code": -32602, "message": "unknown tool " + str(p.get("name"))}}
        except Exception as e:
            res = {"content": [{"type": "text", "text": str(e)}], "isError": True}
    elif m == "ping":
        res = {}
    else:
        return {"jsonrpc": "2.0", "id": i, "error": {"code": -32601, "message": "method not found"}}
    return {"jsonrpc": "2.0", "id": i, "result": res}


class H(BaseHTTPRequestHandler):
    server_version = "FlowAgent/1.3"

    def log_message(self, fmt, *a):
        sys.stderr.write("%s %s\n" % (self.address_string(), fmt % a))

    def send_json(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def authed(self):
        got = self.headers.get("Authorization", "")
        got = got[7:] if got.startswith("Bearer ") else ""
        return hmac.compare_digest(got.encode(), ARGS.token.encode())

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 5_000_000:
            raise ValueError("body too large")
        return json.loads(self.rfile.read(n) or b"{}")

    def do_GET(self):
        if not self.authed():
            return self.send_json(401, {"ok": False, "error": "missing or wrong token"})
        if self.path == "/health":
            return self.send_json(200, {"ok": True, "host": socket.gethostname(), "user": getpass.getuser()})
        self.send_json(404, {"ok": False, "error": "not found"})

    def do_POST(self):
        if not self.authed():
            return self.send_json(401, {"ok": False, "error": "missing or wrong token"})
        try:
            data = self.body()
        except Exception as e:
            return self.send_json(400, {"ok": False, "error": str(e)})
        if self.path == "/run":
            cmd = data.get("command")
            if not isinstance(cmd, str) or not cmd.strip():
                return self.send_json(400, {"ok": False, "error": "command is empty"})
            return self.send_json(200, dict(run_command(cmd, data.get("cwd"), data.get("timeout")), ok=True))
        if self.path == "/mcp":
            out = mcp(data)
            if out is None:
                self.send_response(202); self.send_header("Content-Length", "0"); self.end_headers(); return
            return self.send_json(200, out)
        self.send_json(404, {"ok": False, "error": "not found"})


def lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.connect(("10.255.255.255", 1)); ip = s.getsockname()[0]; s.close(); return ip
    except Exception:
        return "127.0.0.1"


def main():
    global ARGS
    ap = argparse.ArgumentParser(description="Flow Agent")
    ap.add_argument("--port", type=int, default=8787)
    ap.add_argument("--host", default="0.0.0.0", help="use 127.0.0.1 to accept this machine only")
    ap.add_argument("--token", default=os.environ.get("FLOW_AGENT_TOKEN"), help="default: generated once and kept in ~/.flow-agent-token")
    ap.add_argument("--files", default="~", help="folder the file tools may touch (default: your home)")
    ARGS = ap.parse_args()
    if not ARGS.token:
        tf = os.path.expanduser("~/.flow-agent-token")
        if os.path.exists(tf):
            ARGS.token = open(tf).read().strip()
        else:
            ARGS.token = secrets.token_urlsafe(24)
            with open(tf, "w") as f:
                f.write(ARGS.token)
            os.chmod(tf, 0o600)
    srv = ThreadingHTTPServer((ARGS.host, ARGS.port), H)
    print("Flow Agent is running.\n  Address in Flow : http://%s:%d\n  MCP address     : http://%s:%d/mcp\n  Token           : %s\n  File tools      : %s\nStore the token in Flow (Settings -> Secrets). Stop with Ctrl+C." % (lan_ip(), ARGS.port, lan_ip(), ARGS.port, ARGS.token, os.path.realpath(os.path.expanduser(ARGS.files))))
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()

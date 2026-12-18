#!/usr/bin/env python3
"""Flow MCP bridge: lets MCP apps that only speak stdio (Claude Desktop, Cursor, Windsurf, ...)
talk to Flow on your phone. No packages needed.

Set two environment variables in the app's MCP config:
  FLOW_URL    e.g. http://127.0.0.1:8765/mcp   (from Flow > Settings > AI assistants)
  FLOW_TOKEN  the token shown on that page
"""
import json, os, sys, urllib.request, urllib.error

URL = os.environ.get("FLOW_URL", "http://127.0.0.1:8765/mcp")
TOKEN = os.environ.get("FLOW_TOKEN", "")


def send(obj):
    sys.stdout.write(json.dumps(obj, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def forward(body):
    req = urllib.request.Request(
        URL, data=body.encode("utf-8"), method="POST",
        headers={"Content-Type": "application/json", "Accept": "application/json, text/event-stream",
                 "Authorization": "Bearer " + TOKEN})
    try:
        with urllib.request.urlopen(req, timeout=70) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except ValueError:
            send({"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}})
            continue
        mid = msg.get("id") if isinstance(msg, dict) else None
        try:
            status, text = forward(line)
        except Exception as e:  # phone asleep, wrong address, adb forward missing...
            if mid is not None:
                send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32000, "message": "Cannot reach Flow at %s (%s). Is Flow open on the phone, and is the address right?" % (URL, e)}})
            continue
        if status == 202 or not text.strip():
            continue
        try:
            send(json.loads(text))
        except ValueError:
            if mid is not None:
                send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32000, "message": "Flow answered with HTTP %s: %s" % (status, text[:200])}})


if __name__ == "__main__":
    main()

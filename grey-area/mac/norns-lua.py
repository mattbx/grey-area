#!/usr/bin/env python3
"""Send one line of Lua to matron's REPL and print what comes back.

run-norns-mac.sh uses it to save norns' state before it stops matron (matron has no
handler for SIGTERM, so a plain kill would lose it). The REPL is ws-wrapper's nanomsg
bus socket, the same one maiden talks to; the WebSocket client is the parity kit's.

  norns-lua.py [--url ws://127.0.0.1:5555] [--until TEXT] [--timeout 5] 'print(1+1)'

--until waits for TEXT to appear in matron's output (up to --timeout seconds), so a slow
cleanup still finishes before the caller moves on. Exits 1 if matron can't be reached,
2 if TEXT never appeared.
"""
import argparse
import os
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "phase0"))
from parity import WebSocket  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("lua")
    ap.add_argument("--url", default=os.environ.get("GA_WS_URL", "ws://127.0.0.1:5555"))
    ap.add_argument("--until", default=None)
    ap.add_argument("--timeout", type=float, default=5.0)
    a = ap.parse_args()

    hostport = a.url.split("://", 1)[-1].rstrip("/")
    host, _, port = hostport.rpartition(":")
    if host in ("", "*", "0.0.0.0"):
        host = "127.0.0.1"
    try:
        ws = WebSocket(host, int(port), timeout=2.0)
    except OSError as e:
        print(f"norns-lua: can't reach matron at {a.url}: {e}", file=sys.stderr)
        return 1
    ws.recv_all(quiet=0.2, limit=1.0)  # whatever matron printed before we joined
    ws.send(a.lua + "\n")
    out = ""
    end = time.time() + a.timeout
    while time.time() < end:
        try:
            out += ws.recv_all(quiet=0.2, limit=max(0.2, end - time.time()))
        except (OSError, ConnectionError):
            break
        if a.until is None or a.until in out:
            break
    sys.stdout.write(out)
    if a.until is not None and a.until not in out:
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())

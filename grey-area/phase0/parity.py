#!/usr/bin/env python3
"""Parity driver for the norns emulator project (phase 0).

Runs the same scripted scenario against a norns (the real device, or a build of
the norns code elsewhere) through matron's websocket REPL, the one maiden uses,
and collects screenshots and REPL output. Then compares two runs.

Standard library only, so it runs on the Mac with the system python3.

  python3 parity.py run scenarios/menu.json --host norns.local --out runs/device
  python3 parity.py run scenarios/menu.json --host localhost --local-dust ~/we/dust --out runs/cloud
  python3 parity.py compare runs/device runs/cloud

How screenshots travel: the scenario asks matron to write
`screen.export_screenshot`-style PNGs (640x384, the screen at 4x with a 64 px
black border) under dust/data/parity/. With --local-dust they are copied from
that folder; otherwise they are read back through the REPL as hex (no password
needed), or with --fetch scp from we@<host>.
"""

import argparse
import base64
import json
import os
import random
import shutil
import socket
import struct
import subprocess
import sys
import time
import zlib

# ---------------------------------------------------------------------------
# A minimal websocket client (RFC 6455), enough for matron's REPL.
# matron's REPL is wrapped by ws-wrapper, a nanomsg BUS socket, so the client
# must ask for the "bus.sp.nanomsg.org" subprotocol, as maiden does.


class WebSocket:
    def __init__(self, host, port, timeout=5.0):
        self.sock = socket.create_connection((host, port), timeout=timeout)
        key = base64.b64encode(os.urandom(16)).decode()
        req = (
            "GET / HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            "Sec-WebSocket-Version: 13\r\n"
            "Sec-WebSocket-Protocol: bus.sp.nanomsg.org\r\n\r\n"
        )
        self.sock.sendall(req.encode())
        resp = b""
        while b"\r\n\r\n" not in resp:
            chunk = self.sock.recv(1024)
            if not chunk:
                raise ConnectionError("websocket handshake: connection closed")
            resp += chunk
        head, self.buf = resp.split(b"\r\n\r\n", 1)
        if b" 101 " not in head.split(b"\r\n")[0]:
            raise ConnectionError("websocket handshake failed: " + head.decode(errors="replace"))

    def send(self, text):
        data = text.encode()
        mask = os.urandom(4)
        n = len(data)
        if n < 126:
            hdr = struct.pack("!BB", 0x81, 0x80 | n)
        elif n < 65536:
            hdr = struct.pack("!BBH", 0x81, 0x80 | 126, n)
        else:
            hdr = struct.pack("!BBQ", 0x81, 0x80 | 127, n)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
        self.sock.sendall(hdr + mask + masked)

    def _read(self, n):
        while len(self.buf) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise ConnectionError("websocket closed")
            self.buf += chunk
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def recv_all(self, quiet=0.3, limit=5.0):
        """Collect text frames until nothing arrives for `quiet` seconds."""
        msgs = []
        end = time.time() + limit
        while time.time() < end:
            self.sock.settimeout(quiet)
            try:
                if not self.buf:
                    chunk = self.sock.recv(65536)
                    if not chunk:
                        break
                    self.buf += chunk
            except socket.timeout:
                break
            b0, b1 = self._read(2)
            n = b1 & 0x7F
            if n == 126:
                n = struct.unpack("!H", self._read(2))[0]
            elif n == 127:
                n = struct.unpack("!Q", self._read(8))[0]
            if b1 & 0x80:
                mask = self._read(4)
                payload = bytes(b ^ mask[i % 4] for i, b in enumerate(self._read(n)))
            else:
                payload = self._read(n)
            if b0 & 0x0F in (0x1, 0x2, 0x0):
                msgs.append(payload.decode(errors="replace"))
            elif b0 & 0x0F == 0x8:
                break
        return "".join(msgs)


# ---------------------------------------------------------------------------
# PNG read and write (8-bit, non-interlaced), so no Pillow is needed.


def png_read(path):
    data = open(path, "rb").read()
    assert data[:8] == b"\x89PNG\r\n\x1a\n", path
    pos, idat, w = 8, b"", 0
    while pos < len(data):
        n, typ = struct.unpack("!I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + n]
        if typ == b"IHDR":
            w, h, depth, ctype, _, _, interlace = struct.unpack("!IIBBBBB", body)
            assert depth == 8 and interlace == 0, "only 8-bit non-interlaced PNGs"
            bpp = {0: 1, 2: 3, 4: 2, 6: 4}[ctype]
        elif typ == b"IDAT":
            idat += body
        pos += 12 + n
    raw = zlib.decompress(idat)
    stride = w * bpp
    rows, prev, i = [], bytearray(stride), 0
    for _ in range(h):
        f = raw[i]
        line = bytearray(raw[i + 1:i + 1 + stride])
        i += 1 + stride
        for x in range(stride):
            a = line[x - bpp] if x >= bpp else 0
            b = prev[x]
            c = prev[x - bpp] if x >= bpp else 0
            if f == 1:
                line[x] = (line[x] + a) & 255
            elif f == 2:
                line[x] = (line[x] + b) & 255
            elif f == 3:
                line[x] = (line[x] + ((a + b) >> 1)) & 255
            elif f == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[x] = (line[x] + pr) & 255
        rows.append(line)
        prev = line
    return w, h, bpp, rows


def png_write_grey(path, w, h, pixels):
    raw = b"".join(b"\x00" + bytes(pixels[y * w:(y + 1) * w]) for y in range(h))

    def chunk(t, b):
        return struct.pack("!I", len(b)) + t + b + struct.pack("!I", zlib.crc32(t + b) & 0xFFFFFFFF)

    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(chunk(b"IHDR", struct.pack("!IIBBBBB", w, h, 8, 0, 0, 0, 0)))
        f.write(chunk(b"IDAT", zlib.compress(raw, 9)))
        f.write(chunk(b"IEND", b""))


def decode_capture(path):
    """640x384 export -> 128x64 list of Cairo surface values (green channel).

    Same layout as weft's tools/norns-harness/decode_capture.py: 4x pixels,
    64 px black border. Checks every 4x4 block is uniform."""
    w, h, bpp, rows = png_read(path)
    assert (w, h) == (640, 384), f"{path}: expected 640x384, got {w}x{h}"
    g = 1 if bpp >= 3 else 0
    out = []
    for y in range(64):
        for x in range(128):
            v = rows[64 + y * 4][(64 + x * 4) * bpp + g]
            for dy in range(4):
                for dx in range(4):
                    if rows[64 + y * 4 + dy][(64 + x * 4 + dx) * bpp + g] != v:
                        raise ValueError(f"{path}: block ({x},{y}) not uniform")
            out.append(v)
    return out


# ---------------------------------------------------------------------------
# Scenarios.
#
# A scenario is JSON: {"name", "steps": [...]}. Steps:
#   {"lua": "code"}          send a line of Lua to matron
#   {"key": [n, z]}          a key event, as the hardware sends (_norns.key)
#   {"enc": [n, delta]}      an encoder event (_norns.enc), one per detent
#   {"wait": seconds}
#   {"shot": "name"}         export the screen to dust/data/parity/<name>.png
#   {"print": "expr"}        print(expr); the output is saved in the run log
#   {"put": "local.lua", "as": "code/parity/x.lua"}
#                            upload a file from the kit into dust/
#   {"until": "expr", "timeout": s}
#                            poll until the Lua expression is true
#   {"fetch": "name.ext"}    after the run, copy dust/data/parity/name.ext into
#                            <out>/files/
# A scenario may also have "cleanup": [steps], run at the end even when a step
# fails, so a test never leaves the device in its test state.

PRELUDE = [
    # deterministic encoders: acceleration is time-based, so turn it off
    "for i=1,3 do norns.encoders.set_accel(i,false) norns.encoders.set_sens(i,1) end",
    "util.make_dir(_path.dust..'data/parity')",
]


def lua_string(text):
    """Quote text as a one-line Lua string literal."""
    out = []
    for ch in text:
        c = ord(ch)
        if ch in '"\\':
            out.append('\\' + ch)
        elif 32 <= c < 127:
            out.append(ch)
        else:
            out.extend('\\%03d' % b for b in ch.encode())
    return '"' + "".join(out) + '"'


def fetch_over_repl(host, port, rel, timeout=180.0):
    """Read dust/<rel> back through matron's REPL as hex lines, so no ssh password is needed."""
    ws = WebSocket(host, port)
    ws.recv_all(quiet=0.3)
    ws.send("local f=io.open(_path.dust..'%s','rb') local d=f:read('a') f:close() print('<<FILE '..#d) "
            "for i=1,#d,16384 do print((d:sub(i,i+16383):gsub('.',function(c) return string.format('%%02x',c:byte()) end))) end "
            "print('FILE>>')\n" % rel)
    text, end = "", time.time() + timeout
    while "FILE>>" not in text and time.time() < end:
        text += ws.recv_all(quiet=2.0, limit=10.0)
    ws.sock.close()
    a, b = text.find("<<FILE "), text.find("FILE>>")
    if a < 0 or b < 0:
        raise RuntimeError(f"no data for {rel}: {text[:200]!r}")
    lines = text[a:b].split("\n")
    size = int(lines[0].split()[1])
    hexdata = "".join(l.strip() for l in lines[1:] if l.strip() and all(c in "0123456789abcdef" for c in l.strip()))
    data = bytes.fromhex(hexdata)
    if len(data) != size:
        raise RuntimeError(f"{rel}: got {len(data)} bytes, expected {size}")
    return data


def run(args):
    sc = json.load(open(args.scenario))
    out = args.out
    os.makedirs(os.path.join(out, "shots"), exist_ok=True)
    ws = WebSocket(args.host, args.port)
    ws.recv_all(quiet=0.5)
    log = []
    shots = []

    def send(line, wait=0.2):
        ws.send(line + "\n")
        reply = ws.recv_all(quiet=wait)
        log.append({"sent": line, "reply": reply})
        return reply

    fetches = []

    def step_run(step):
        if "lua" in step:
            send(step["lua"], step.get("settle", 0.3))
        elif "key" in step:
            n, z = step["key"]
            send(f"_norns.key({n},{z})", 0.15)
        elif "enc" in step:
            n, d = step["enc"]
            send(f"_norns.enc({n},{d})", 0.15)
        elif "wait" in step:
            time.sleep(step["wait"])
            log.append({"wait": step["wait"], "reply": ws.recv_all(quiet=0.1)})
        elif "print" in step:
            send(f"print({step['print']})", 0.3)
        elif "shot" in step:
            name = step["shot"]
            time.sleep(step.get("settle", 0.3))
            send(f"_norns.screen_export_screenshot(_path.dust..'data/parity/{name}.png')", 0.3)
            shots.append(name)
        elif "put" in step:
            src = os.path.join(os.path.dirname(os.path.abspath(args.scenario)), step["put"])
            text = open(src).read()
            dst = step["as"]
            send(f"util.make_dir(_path.dust..'{os.path.dirname(dst)}')")
            for i in range(0, max(len(text), 1), 2000):
                mode = "w" if i == 0 else "a"
                send(f"local f=io.open(_path.dust..'{dst}','{mode}') f:write({lua_string(text[i:i + 2000])}) f:close()", 0.1)
        elif "until" in step:
            end = time.time() + step.get("timeout", 30)
            while True:
                reply = send(f"print(({step['until']}) and 'PARITY_YES' or 'PARITY_NO')", 0.3)
                if "PARITY_YES" in reply:
                    break
                if time.time() > end:
                    raise RuntimeError(f"timed out waiting for {step['until']}")
                time.sleep(0.5)
        elif "fetch" in step:
            fetches.append(step["fetch"])
        else:
            raise ValueError(f"unknown step {step}")

    try:
        for line in PRELUDE:
            send(line)
        for step in sc["steps"]:
            step_run(step)
    finally:
        for step in sc.get("cleanup", []):
            step_run(step)
        ws.sock.close()

    time.sleep(0.5)
    for name in shots:
        dst = os.path.join(out, "shots", name + ".png")
        if args.local_dust:
            shutil.copy(os.path.join(os.path.expanduser(args.local_dust), "data", "parity", name + ".png"), dst)
        elif args.fetch == "scp":
            subprocess.run(["scp", "-q", f"{args.user}@{args.host}:/home/we/dust/data/parity/{name}.png", dst], check=True)
        else:
            open(dst, "wb").write(fetch_over_repl(args.host, args.port, f"data/parity/{name}.png"))
        png_write_grey(os.path.join(out, "shots", name + ".surface.png"), 128, 64, decode_capture(dst))
    if fetches:
        os.makedirs(os.path.join(out, "files"), exist_ok=True)
    for name in fetches:
        dst = os.path.join(out, "files", name)
        if args.local_dust:
            shutil.copy(os.path.join(os.path.expanduser(args.local_dust), "data", "parity", name), dst)
        elif args.fetch == "scp":
            subprocess.run(["scp", "-q", f"{args.user}@{args.host}:/home/we/dust/data/parity/{name}", dst], check=True)
        else:
            open(dst, "wb").write(fetch_over_repl(args.host, args.port, "data/parity/" + name))

    json.dump({"scenario": sc["name"], "host": args.host, "time": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
               "shots": shots, "files": fetches, "log": log}, open(os.path.join(out, "run.json"), "w"), indent=1)
    print(f"{len(shots)} shots and {len(fetches)} files written to {out}")


def compare(args):
    a, b = json.load(open(os.path.join(args.a, "run.json"))), json.load(open(os.path.join(args.b, "run.json")))
    names = [n for n in a["shots"] if n in b["shots"]]
    worst = 0
    for name in names:
        pa = decode_capture(os.path.join(args.a, "shots", name + ".png"))
        pb = decode_capture(os.path.join(args.b, "shots", name + ".png"))
        diff_surface = sum(1 for x, y in zip(pa, pb) if x != y)
        diff_level = sum(1 for x, y in zip(pa, pb) if (x >> 4) != (y >> 4))
        worst = max(worst, diff_level)
        status = "same" if diff_surface == 0 else f"{diff_level} px differ in level, {diff_surface} in surface value"
        print(f"{name:24s} {status}")
        if diff_surface:
            os.makedirs(args.diff, exist_ok=True)
            png_write_grey(os.path.join(args.diff, name + ".diff.png"), 128, 64,
                           [255 if x != y else 0 for x, y in zip(pa, pb)])
    missing = set(a["shots"]) ^ set(b["shots"])
    if missing:
        print("only in one run:", ", ".join(sorted(missing)))
    sys.exit(1 if worst or missing else 0)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("scenario")
    r.add_argument("--host", default="norns.local")
    r.add_argument("--port", type=int, default=5555)
    r.add_argument("--user", default="we")
    r.add_argument("--local-dust", help="read shots from this dust folder (a local build)")
    r.add_argument("--fetch", choices=["repl", "scp"], default="repl",
                   help="how to get shots off a remote norns: through the REPL (default) or scp")
    r.add_argument("--out", required=True)
    c = sub.add_parser("compare")
    c.add_argument("a")
    c.add_argument("b")
    c.add_argument("--diff", default="diffs")
    args = p.parse_args()
    random.seed(0)
    {"run": run, "compare": compare}[args.cmd](args)


if __name__ == "__main__":
    main()

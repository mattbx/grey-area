#!/usr/bin/env python3
"""Serve the face window, plus the two things a web page can't do on its own.

run-norns-mac.sh runs it in place of `python3 -m http.server`:

  face-server.py <port> <face folder> <user folder> [audio status file]

It serves the face folder as static files, as before, and adds a small API under /api/
for the page's files bar (grey-area/face/files.js):

  GET  /api/info              {"audio": true, "open": true/false}
  GET  /api/status            {"audio": "stopped", "at": "HH:MM:SS"} once JACK has stopped on
                              its own (grey-area/mac/jack-watch.sh writes the status file),
                              else {"audio": "on"}; the page shows a banner from it (status.js)
  POST /api/audio?name=FILE   the request body is a sound file; it is saved as
                              <user folder>/audio/FILE (never over an existing file: a
                              number is added) and the answer says where, and its sample
                              rate when the header shows it
  POST /api/open?what=WHAT    opens the user folder (WHAT=folder), its audio folder
                              (audio) or tapes (tape) in Finder; macOS only

and the face window's virtual grid (grey-area/face/grid.js):

  GET  /api/grid/events       a live stream (server-sent events) of the grid: whether it is
                              on, its size and its LED level (0-15) per key, sent on change
  POST /api/grid?size=N       turns the virtual grid on as a monome 64, 128 or 256, or off
                              (N=0)
  POST /api/grid/key?x=&y=&z= a key down (z=1) or up (z=0), 0-based as serialosc's

The virtual grid is a serialosc device (serialosc_device.py) that answers /serialosc/list on
UDP 127.0.0.1:12012, where matron asks besides serialosc's own 12002 (platform/monome_shim.c),
so matron opens it like a grid reached through serialosc and has no grid code of its own. It
is listed only while it is on; turning it off makes matron remove it within half a second.

It listens on this Mac only (127.0.0.1). Any web page open in a browser here can still
send requests to 127.0.0.1, so the API answers only requests that come from the face page
itself: the Host must be 127.0.0.1 or localhost (a page on another name pointed at this
Mac by DNS can't pass), an Origin, when the browser sends one, must be this server's own,
and a custom header (X-Grey-Area) must be present, which a page on another origin can't
add without a CORS preflight that this server never approves (it has no OPTIONS handler). File names are reduced to a plain name with a
sound file extension, so nothing can be written outside the audio folder. The grid's event
stream is a GET, which a browser's EventSource can't add a header to; it only reads the LEDs,
and a page on another origin can't read the stream (no CORS headers), so it checks the Host
and Origin only.
"""
import json
import os
import queue
import re
import select
import socket
import struct
import subprocess
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from serialosc_device import Device, osc_msg, parse  # noqa: E402

# what the device's libsndfile (1.0.31 on Raspberry Pi OS bullseye) reads; no mp3 there
SOUND_EXT = {".wav", ".wave", ".aif", ".aiff", ".flac", ".ogg"}
MAX_BYTES = 2 * 1024 ** 3  # 2 GB; softcut's buffer holds about 5.8 minutes anyway
LOCAL_HOSTS = {"127.0.0.1", "localhost"}


def safe_name(name):
    """A plain file name with a sound extension, or None."""
    name = os.path.basename(name.replace("\\", "/")).strip()
    name = re.sub(r"[\x00-\x1f/:]", "", name)
    if not name or name.startswith("."):
        return None
    if os.path.splitext(name)[1].lower() not in SOUND_EXT:
        return None
    return name


def free_path(folder, name):
    """folder/name, or folder/'stem 2.ext' and up if that exists."""
    stem, ext = os.path.splitext(name)
    path, n = os.path.join(folder, name), 2
    while os.path.exists(path):
        path, n = os.path.join(folder, f"{stem} {n}{ext}"), n + 1
    return path


def wav_rate(path):
    """Sample rate and channels from a WAV or AIFF header, or (None, None)."""
    try:
        with open(path, "rb") as f:
            head = f.read(4096)
    except OSError:
        return None, None
    if head[:4] == b"RIFF" and head[8:12] == b"WAVE":
        i = 12
        while i + 8 <= len(head):
            cid, size = head[i:i + 4], struct.unpack("<I", head[i + 4:i + 8])[0]
            if cid == b"fmt " and i + 16 <= len(head):
                ch, rate = struct.unpack("<HI", head[i + 10:i + 16])
                return rate, ch
            i += 8 + size + (size & 1)
    if head[:4] == b"FORM" and head[8:12] in (b"AIFF", b"AIFC"):
        i = 12
        while i + 8 <= len(head):
            cid, size = head[i:i + 4], struct.unpack(">I", head[i + 4:i + 8])[0]
            if cid == b"COMM" and i + 26 <= len(head):
                ch = struct.unpack(">h", head[i + 8:i + 10])[0]
                # 80-bit extended float: sign/exponent, then a 64-bit mantissa
                exp = struct.unpack(">H", head[i + 16:i + 18])[0] & 0x7FFF
                mant = struct.unpack(">Q", head[i + 18:i + 26])[0]
                return int(round(mant * 2.0 ** (exp - 16383 - 63))), ch
            i += 8 + size + (size & 1)
    return None, None


# ---- the virtual grid ----

GRID_LIST_PORT = 12012
GRID_SIZES = {64: (8, 8), 128: (16, 8), 256: (16, 16)}
GRID_ID = "virtual"  # matron shows it as "monome 128 virtual"
FRAME_S = 1 / 60  # LED updates to the page at most this often


class Grid:
    """The virtual grid: a serialosc device listed on 12012 while it is on, and the pages
    watching it."""

    def __init__(self):
        self.lock = threading.Lock()
        self.size = 0  # 0 off, or 64 / 128 / 256
        self.dev = None
        self.watchers = []  # one queue per open event stream
        self.dirty = threading.Event()
        self.list_sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            self.list_sock.bind(("127.0.0.1", GRID_LIST_PORT))
            self.available = True
        except OSError as e:
            sys.stderr.write(f"face-server: no virtual grid, port {GRID_LIST_PORT} is taken ({e})\n")
            self.available = False
        if self.available:
            threading.Thread(target=self.serve, daemon=True).start()
            threading.Thread(target=self.push, daemon=True).start()

    def set_size(self, size):
        with self.lock:
            if size == self.size:
                return
            old, self.dev, self.size = self.dev, None, size
            if size:
                cols, rows = GRID_SIZES[size]
                # a new device (and port) per size, so matron sees the old one go and the new
                # one arrive rather than a grid changing size under a script
                self.dev = Device(GRID_ID, f"monome {size}", cols, rows, on_led=self.dirty.set)
        if old is not None:
            old.close()
        sys.stderr.write(f"face-server: virtual grid {'monome ' + str(size) if size else 'off'}\n")
        self.dirty.set()

    def key(self, x, y, z):
        with self.lock:
            dev = self.dev
        if dev is None:
            return False
        cols, rows = dev.size()
        if not (0 <= x < cols and 0 <= y < rows):
            return False
        dev.key(x, y, 1 if z else 0)
        return True

    def state(self):
        with self.lock:
            dev, size = self.dev, self.size
        if dev is None:
            return {"size": 0}
        cols, rows, intensity, levels = dev.snapshot()
        return {"size": size, "cols": cols, "rows": rows, "intensity": intensity,
                "claimed": dev.claimed, "levels": "".join("0123456789abcdef"[v] for v in levels)}

    def serve(self):
        """answer the list while on, and the device's own messages"""
        while True:
            with self.lock:
                dev = self.dev
            socks = [self.list_sock] + ([dev.sock] if dev is not None else [])
            try:
                ready, _, _ = select.select(socks, [], [], 0.25)
            except (OSError, ValueError):
                continue  # the device was closed under us by set_size
            if self.list_sock in ready:
                data, _ = self.list_sock.recvfrom(2048)
                addr, args = parse(data)
                if addr == "/serialosc/list" and len(args) == 2 and dev is not None and dev is self.dev:
                    try:
                        self.list_sock.sendto(osc_msg("/serialosc/device", dev.id, dev.type, dev.dev_port),
                                              (str(args[0]), int(args[1])))
                    except (OSError, ValueError):
                        pass
            if dev is not None and dev.sock in ready:
                was = dev.claimed
                dev.recv()
                if dev.claimed != was:
                    self.dirty.set()

    def push(self):
        """send the state to every page watching, at most 60 times a second"""
        while True:
            self.dirty.wait()
            self.dirty.clear()
            msg = json.dumps(self.state())
            with self.lock:
                watchers = list(self.watchers)
            for q in watchers:
                q.put(msg)
            time.sleep(FRAME_S)

    def watch(self):
        q = queue.Queue()
        q.put(json.dumps(self.state()))
        with self.lock:
            self.watchers.append(q)
        return q

    def unwatch(self, q):
        with self.lock:
            if q in self.watchers:
                self.watchers.remove(q)


class Handler(SimpleHTTPRequestHandler):
    user_dir = ""
    status_file = ""
    port = 0
    grid = None

    def log_message(self, fmt, *args):
        sys.stderr.write("face-server: " + (fmt % args) + "\n")

    def api_allowed(self, need_header=True):
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0].strip("[]")
        origin = self.headers.get("Origin")
        ok_origins = {f"http://{h}:{self.port}" for h in LOCAL_HOSTS}
        if host not in LOCAL_HOSTS:
            return False
        if origin is not None and origin not in ok_origins:
            return False
        return not need_header or self.headers.get("X-Grey-Area") == "1"

    def reply(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/api/grid/events":
            if not self.api_allowed(need_header=False):
                return self.reply(403, {"error": "not from the face page"})
            return self.grid_events()
        if url.path.startswith("/api/"):
            if not self.api_allowed():
                return self.reply(403, {"error": "not from the face page"})
            if url.path == "/api/info":
                return self.reply(200, {"audio": True, "open": sys.platform == "darwin",
                                        "grid": bool(self.grid and self.grid.available)})
            if url.path == "/api/status":
                return self.reply(200, self.audio_status())
            return self.reply(404, {"error": "no such call"})
        return super().do_GET()

    def do_POST(self):
        url = urlparse(self.path)
        if not self.api_allowed():
            return self.reply(403, {"error": "not from the face page"})
        q = parse_qs(url.query)
        if url.path == "/api/audio":
            return self.save_audio(q.get("name", [""])[0])
        if url.path == "/api/open":
            return self.open_folder(q.get("what", [""])[0])
        if url.path in ("/api/grid", "/api/grid/key"):
            if not (self.grid and self.grid.available):
                return self.reply(503, {"error": f"no virtual grid (port {GRID_LIST_PORT} is taken)"})
            try:
                if url.path == "/api/grid":
                    size = int(q.get("size", ["0"])[0])
                    if size and size not in GRID_SIZES:
                        raise ValueError
                    self.grid.set_size(size)
                    return self.reply(200, {"size": size})
                x, y, z = (int(q.get(k, [""])[0]) for k in ("x", "y", "z"))
            except ValueError:
                return self.reply(400, {"error": "bad numbers"})
            if not self.grid.key(x, y, z):
                return self.reply(409, {"error": "no such key on the virtual grid"})
            return self.reply(200, {})
        return self.reply(404, {"error": "no such call"})

    def grid_events(self):
        if not (self.grid and self.grid.available):
            return self.reply(503, {"error": "no virtual grid"})
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        q = self.grid.watch()
        try:
            while True:
                try:
                    msg = q.get(timeout=15)
                    # several updates queued while a slow page caught up: only the newest matters
                    while not q.empty():
                        msg = q.get_nowait()
                    self.wfile.write(f"data: {msg}\n\n".encode())
                except queue.Empty:
                    self.wfile.write(b": still here\n\n")
                self.wfile.flush()
        except OSError:
            pass  # the page went away
        finally:
            self.grid.unwatch(q)

    def audio_status(self):
        """What jack-watch.sh last wrote, or "on" when it has written nothing."""
        try:
            with open(self.status_file) as f:
                status = json.load(f)
            if isinstance(status, dict) and status.get("audio") == "stopped":
                return {"audio": "stopped", "at": str(status.get("at", ""))}
        except (OSError, ValueError):
            pass
        return {"audio": "on"}

    def save_audio(self, raw_name):
        name = safe_name(raw_name)
        if not name:
            return self.reply(400, {"error": f"not a sound file: {raw_name}"})
        try:
            length = int(self.headers.get("Content-Length") or "-1")
        except ValueError:
            length = -1
        if length <= 0 or length > MAX_BYTES:
            return self.reply(400, {"error": "empty or too big"})
        folder = os.path.join(self.user_dir, "audio")
        os.makedirs(folder, exist_ok=True)
        path = free_path(folder, name)
        part = path + ".part"
        try:
            with open(part, "wb") as f:
                left = length
                while left > 0:
                    chunk = self.rfile.read(min(left, 1 << 20))
                    if not chunk:
                        raise OSError("upload cut short")
                    f.write(chunk)
                    left -= len(chunk)
            os.replace(part, path)
        except OSError as e:
            try:
                os.remove(part)
            except OSError:
                pass
            return self.reply(500, {"error": str(e)})
        rate, ch = wav_rate(path)
        self.log_message("saved %s (%d bytes)", path, length)
        return self.reply(200, {"saved": os.path.relpath(path, self.user_dir), "rate": rate, "channels": ch})

    def open_folder(self, what):
        sub = {"folder": "", "audio": "audio", "tape": os.path.join("audio", "tape")}.get(what)
        if sub is None:
            return self.reply(400, {"error": f"unknown folder: {what}"})
        if sys.platform != "darwin":
            return self.reply(501, {"error": "opening folders works on macOS only"})
        path = os.path.join(self.user_dir, sub)
        os.makedirs(path, exist_ok=True)
        subprocess.Popen(["open", path], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, close_fds=True)
        return self.reply(200, {"opened": path})


def main():
    if len(sys.argv) not in (4, 5):
        sys.exit("usage: face-server.py <port> <face folder> <user folder> [audio status file]")
    port, face_dir, user_dir = int(sys.argv[1]), sys.argv[2], sys.argv[3]
    Handler.user_dir = user_dir
    Handler.status_file = sys.argv[4] if len(sys.argv) == 5 else ""
    Handler.port = port
    Handler.grid = Grid()

    def handler(*a, **kw):
        return Handler(*a, directory=face_dir, **kw)

    ThreadingHTTPServer(("127.0.0.1", port), handler).serve_forever()


if __name__ == "__main__":
    main()

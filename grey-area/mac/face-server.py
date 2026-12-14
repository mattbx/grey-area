#!/usr/bin/env python3
"""Serve the face page, plus what a web page can't do on its own: save files, open Finder,
restart Grey Area, and be the virtual grid and arc.

run-norns-mac.sh runs it in place of `python3 -m http.server`:

  face-server.py <port> <face folder> <user folder> [audio status file]

It serves the face folder (the built page, grey-area/face/dist) as static files, and adds a
small API under /api/ for the page (grey-area/face/src/):

  GET  /api/info              what works here: "audio" (this server is there), "open",
                              "grid", "arc", "restart", "mic" ("on" or "off" for this run,
                              null when there is no Mac audio to change), "device" (the
                              device GA_JACK_DEVICE names, which the input uses instead of
                              Sound settings' input; null when it isn't set), "maiden" (its
                              URL, or null when it isn't built) and "b" (whether norns b is
                              running: its matron asked for devices on 12112 in the last 2 s)
                              and "patch" (the audio patch between a and b, as
                              grey-area/run patch set it; null without the run script)
  GET  /api/status            {"audio": "stopped", "at": "HH:MM:SS"} once JACK has stopped on
                              its own (grey-area/mac/jack-watch.sh writes the status file),
                              else {"audio": "on"}; the page shows a banner from it (status.ts)
  GET  /api/run/events        a live stream (server-sent events) that stays quiet until this
                              server is stopped, then says why, once, as a "run" event:
                              {"run": "stop"} or {"run": "restart"}, from what
                              run-norns-mac.sh wrote to <work dir>/stopping (anything else is
                              a stop). The grid and arc streams below send the same event, so
                              the page opens this one only when it has neither (each open
                              stream holds one of the browser's 6 connections to this server).
                              The link line shows Stopped or Restarting from it (face.ts)
  POST /api/audio?name=FILE   the request body is a sound file; it is saved as
                              <user folder>/audio/FILE (never over an existing file: a
                              number is added) and the answer says where, and its sample
                              rate when the header shows it

and for the control bar (grey-area/face/src/bar/):

  POST /api/open?what=WHAT    opens the user folder (WHAT=folder), its audio folder
                              (audio) or tapes (tape) in Finder; macOS only
  POST /api/restart           restarts Grey Area as run-norns-mac.sh restart does (saving
                              norns' state first), detached, since the restart stops this
                              server too; only when the run script started it (GA_RUN, GA_WE)
  POST /api/quit              stops Grey Area as run-norns-mac.sh stop does (saving norns'
                              state first), detached in the same way
  POST /api/mic?on=1|0        saves the input setting (the bar's Input: macOS's sound input,
                              not only the microphone) in <work dir>/settings/mic, which
                              the run script reads at start, then restarts Grey Area with it
                              (a plain restart keeps the run's GA_MIC)
  POST /api/norns?b=on|off    starts or stops norns b beside this one, as grey-area/run b
                              start or stop does (stop saves its state first), detached; the
                              page sees b come and go through /api/info's "b"

and the face page's virtual grid and arc (grey-area/face/src/grid.ts, arc.ts):

  GET  /api/grid/events       a live stream (server-sent events) of the grid: whether it is
                              on, its size and its LED level (0-15) per key, sent on change
  POST /api/grid?size=N       turns the virtual grid on as a monome 64, 128 or 256, or off
                              (N=0)
  POST /api/grid/key?x=&y=&z= a key down (z=1) or up (z=0), 0-based as serialosc's
  GET  /api/arc/events        the same for the arc: its size and 64 LED levels per ring
  POST /api/arc?size=N        turns the virtual arc on as a monome arc 2 or 4, or off (N=0)
  POST /api/arc/enc?n=&d=     turns encoder n (0-based) by d ticks (1024 to a turn); sent to
                              matron in steps of at most ARC_MAX_STEP ticks
  POST /api/arc/key?n=&z=     encoder n's push key down (z=1) or up (z=0)
  POST /api/patch?name=       switches the audio patch between norns a and b (separate,
                              a-into-b, b-into-a, a-into-b-dry), faded, as grey-area/run patch
  POST /api/assign?kind=&to=  shows the grid or arc (kind) of norns a or b (to) and sends it
                              the keys and turns; kept in <work dir>/settings/devices.json

Each norns gets its own grid and arc, with its own LEDs: two scripts never draw over each
other. The streams carry the owner's LEDs, plus "owner" (a or b) and "b" (whether norns b is
running).

Each is a serialosc device (serialosc_device.py) that answers /serialosc/list on UDP
127.0.0.1:12012 (12112 for norns b), where matron asks besides serialosc's own 12002
(platform/monome_shim.c, GA_DEVICES_PORT),
so matron opens them like devices reached through serialosc and has no code of its own for
them. Each is listed only while it is on; turning it off makes matron remove it within half
a second.

It listens on this Mac only (127.0.0.1). Any web page open in a browser here can still
send requests to 127.0.0.1, so the API answers only requests that come from the face page
itself: the Host must be 127.0.0.1 or localhost (a page on another name pointed at this
Mac by DNS can't pass), an Origin, when the browser sends one, must be this server's own,
and a custom header (X-Grey-Area) must be present, which a page on another origin can't
add without a CORS preflight that this server never approves (it has no OPTIONS handler).
File names are reduced to a plain name with a sound file extension, so nothing can be written
outside the audio folder. The event streams are GETs, which a browser's EventSource can't add
a header to; they only read the LEDs and why the server is going, and a page on another origin
can't read them (no CORS headers), so they check the Host and Origin only.
"""
import json
import os
import queue
import re
import select
import signal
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


# ---- the virtual grid and arc ----

# where each norns' matron asks for Grey Area's own devices: norns a on 12012, norns b (started
# with GA_DEVICES_PORT=12112, grey-area/tabletop/m0-mac.sh) on 12112
VIRTUAL_PORTS = {"a": 12012, "b": 12112}
VIRTUAL_PORT = VIRTUAL_PORTS["a"]
VIRTUAL_ID = "virtual"  # matron shows them as "monome 128 virtual", "monome arc 4 virtual"
GRID_SIZES = {64: (8, 8), 128: (16, 8), 256: (16, 16)}
ARC_SIZES = (2, 4)  # encoders
# a real arc reports small deltas, often, and some scripts act once per message, so a big turn
# from the page goes to matron as several messages of at most this many ticks
ARC_MAX_STEP = 8
FRAME_S = 1 / 60  # LED updates to the page at most this often
SEEN_S = 2.0  # a norns that asked for devices this recently is running (matron asks twice a second)


class Virtual:
    """The virtual grid or arc: while it is on, one serialosc device per norns, each with its
    own LEDs, so two scripts never draw over each other. The page shows the owner's device and
    sends keys and turns to it only, like one cable moved between two norns; the other norns'
    script keeps its device and its lights, so nothing has to reconnect on a switch."""

    def __init__(self, kind, available, owner="a"):
        self.kind = kind  # "grid" or "arc"
        self.available = available
        self.lock = threading.Lock()
        self.size = 0  # 0 off; 64 / 128 / 256 for a grid, 2 / 4 for an arc
        self.devs = {}  # norns letter -> Device, while on
        self.owner = owner if owner in VIRTUAL_PORTS else "a"
        self.seen = None  # set by Virtuals: letter -> whether that norns is running
        self.watchers = []  # one queue per open event stream
        self.dirty = threading.Event()
        if available:
            threading.Thread(target=self.push, daemon=True).start()

    def sizes(self):
        return GRID_SIZES if self.kind == "grid" else ARC_SIZES

    def current(self):
        """the owner's device, or None while off"""
        with self.lock:
            return self.devs.get(self.owner)

    def listed(self, norns):
        """the device norns is shown (its own), or None while off"""
        with self.lock:
            return self.devs.get(norns)

    def all(self):
        with self.lock:
            return list(self.devs.values())

    def make(self, size):
        if self.kind == "grid":
            cols, rows = GRID_SIZES[size]
            return Device(VIRTUAL_ID, f"monome {size}", cols, rows, on_led=self.dirty.set)
        return Device(VIRTUAL_ID, f"monome arc {size}", 0, 0, rings=size, on_led=self.dirty.set)

    def set_size(self, size):
        with self.lock:
            if size == self.size:
                return
            old, self.size = list(self.devs.values()), size
            # new devices (and ports) per size, so matron sees the old one go and the new one
            # arrive rather than a device changing size under a script
            self.devs = {n: self.make(size) for n in VIRTUAL_PORTS} if size else {}
        for d in old:
            d.close()
        name = ("monome " if self.kind == "grid" else "monome arc ") + str(size)
        sys.stderr.write(f"face-server: virtual {self.kind} {name if size else 'off'}\n")
        self.dirty.set()

    def assign(self, owner):
        """show norns <owner>'s device on the page and send it the keys and turns"""
        with self.lock:
            self.owner = owner
        sys.stderr.write(f"face-server: virtual {self.kind} on norns {owner}\n")
        self.dirty.set()

    def key(self, x, y, z):
        """a grid key"""
        dev = self.current()
        if dev is None or self.kind != "grid":
            return False
        cols, rows = dev.size()
        if not (0 <= x < cols and 0 <= y < rows):
            return False
        dev.key(x, y, 1 if z else 0)
        return True

    def enc(self, n, d):
        """an arc encoder turned by d ticks"""
        dev = self.current()
        if dev is None or self.kind != "arc" or not 0 <= n < dev.rings:
            return False
        while d:
            step = max(-ARC_MAX_STEP, min(ARC_MAX_STEP, d))
            dev.enc(n, step)
            d -= step
        return True

    def enc_key(self, n, z):
        """an arc encoder's push key"""
        dev = self.current()
        if dev is None or self.kind != "arc" or not 0 <= n < dev.rings:
            return False
        dev.enc_key(n, 1 if z else 0)
        return True

    def state(self):
        with self.lock:
            dev, size, owner = self.devs.get(self.owner), self.size, self.owner
        # "owner" says whose device this is; "b" whether norns b is running, so a page can
        # offer the switch only when there is something to switch to
        two = {"owner": owner, "b": bool(self.seen and self.seen("b"))}
        if dev is None:
            return {"size": 0, **two}
        cols, rows, intensity, levels = dev.snapshot()
        hexes = "".join("0123456789abcdef"[v] for v in levels)
        if self.kind == "arc":
            return {"size": size, "rings": dev.rings, "intensity": intensity, "claimed": dev.claimed,
                    "levels": hexes, **two}
        return {"size": size, "cols": cols, "rows": rows, "intensity": intensity, "claimed": dev.claimed,
                "levels": hexes, **two}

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


PATCHES = ("separate", "a-into-b", "b-into-a", "a-into-b-dry")


def current_patch():
    """the audio patch between norns a and b (tabletop/patch.sh keeps it in <work dir>/settings/
    patch), or None when the run script didn't start this server"""
    we = os.environ.get("GA_WE")
    if not we:
        return None
    try:
        with open(os.path.join(we, "settings", "patch")) as f:
            p = f.read().strip()
    except OSError:
        p = ""
    return p if p in PATCHES else "separate"


def owners_file():
    """where the owners are kept across restarts: <work dir>/settings/devices.json, when the
    run script started this server"""
    we = os.environ.get("GA_WE")
    return os.path.join(we, "settings", "devices.json") if we else None


class Virtuals:
    """The grid and the arc, listed to norns a on 12012 and to norns b on 12112 (one
    /serialosc/device each while on, each norns its own)."""

    def __init__(self):
        self.socks = {}
        for n, port in VIRTUAL_PORTS.items():
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            try:
                sock.bind(("127.0.0.1", port))
                self.socks[n] = sock
            except OSError as e:
                sys.stderr.write(f"face-server: no virtual grid or arc for norns {n}, port {port} is taken ({e})\n")
        available = "a" in self.socks
        self.available = available
        self.last_list = {}  # norns letter -> when it last asked for devices
        owners = self.load()
        self.grid = Virtual("grid", available, owners.get("grid", "a"))
        self.arc = Virtual("arc", available, owners.get("arc", "a"))
        for v in (self.grid, self.arc):
            v.seen = self.seen
        if available:
            threading.Thread(target=self.serve, daemon=True).start()

    def get(self, kind):
        return self.grid if kind == "grid" else self.arc

    def seen(self, norns):
        return time.monotonic() - self.last_list.get(norns, -1e9) < SEEN_S

    def load(self):
        try:
            with open(owners_file()) as f:
                return {k: v for k, v in json.load(f).items() if v in VIRTUAL_PORTS}
        except (TypeError, OSError, ValueError, AttributeError):
            return {}

    def assign(self, kind, owner):
        self.get(kind).assign(owner)
        path = owners_file()
        if path:
            try:
                os.makedirs(os.path.dirname(path), exist_ok=True)
                with open(path, "w") as f:
                    json.dump({"grid": self.grid.owner, "arc": self.arc.owner}, f)
            except OSError as e:
                sys.stderr.write(f"face-server: couldn't keep the {kind}'s owner ({e})\n")

    def serve(self):
        """answer each norns' list with its own devices, and the devices' own messages"""
        socks = {s: n for n, s in self.socks.items()}
        while True:
            devs = [(v, d) for v in (self.grid, self.arc) for d in v.all()]
            try:
                ready, _, _ = select.select(list(socks) + [d.sock for _, d in devs], [], [], 0.25)
            except (OSError, ValueError):
                continue  # a device was closed under us by set_size
            for sock in ready:
                n = socks.get(sock)
                if n is None:
                    continue
                data, _ = sock.recvfrom(2048)
                addr, args = parse(data)
                if addr == "/serialosc/list" and len(args) == 2:
                    was = self.seen(n)
                    self.last_list[n] = time.monotonic()
                    if not was:
                        for v in (self.grid, self.arc):
                            v.dirty.set()  # norns n came up: pages can offer the switch
                    for v in (self.grid, self.arc):
                        d = v.listed(n)
                        if d is None:
                            continue
                        try:
                            sock.sendto(osc_msg("/serialosc/device", d.id, d.type, d.dev_port),
                                        (str(args[0]), int(args[1])))
                        except (OSError, ValueError):
                            pass
            for v, d in devs:
                if d.sock in ready:
                    was = d.claimed
                    d.recv()
                    if d.claimed != was:
                        v.dirty.set()


class Lifecycle:
    """The pages' streams (/api/run/events, and the grid's and arc's), told once why this
    server is going. A stream's queue gets ("run", message) for it."""

    def __init__(self):
        self.lock = threading.Lock()
        self.watchers = []  # (queue, sent): sent is set once the page has been told

    def watch(self, q=None):
        w = (q or queue.Queue(), threading.Event())
        with self.lock:
            self.watchers.append(w)
        return w

    def unwatch(self, w):
        with self.lock:
            if w in self.watchers:
                self.watchers.remove(w)
        w[1].set()

    def bye(self, why, wait=0.5):
        """tell every page why, and wait (at most `wait` s) until each has been sent it"""
        msg = json.dumps({"run": why})
        with self.lock:
            watchers = list(self.watchers)
        for q, _ in watchers:
            q.put(("run", msg))
        end = time.monotonic() + wait
        for _, sent in watchers:
            sent.wait(max(0.0, end - time.monotonic()))


def stop_reason():
    """what run-norns-mac.sh's stop() wrote to <work dir>/stopping: "restart" when Grey Area
    is coming back, else "stop" (and a stop it is when nothing was written: the server was
    killed some other way, and nothing will start it again)"""
    try:
        with open(os.path.join(os.environ["GA_WE"], "stopping")) as f:
            return "restart" if f.read().strip() == "restart" else "stop"
    except (KeyError, OSError):
        return "stop"


class Handler(SimpleHTTPRequestHandler):
    user_dir = ""
    status_file = ""
    port = 0
    virtual = None  # Virtuals
    lifecycle = None  # Lifecycle

    def end_headers(self):
        if not self.path.startswith("/api/"):
            # the page's own files change with each git pull: the browser asks every time and
            # gets a 304 when nothing changed, rather than keeping an old page for hours
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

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
        if url.path in ("/api/grid/events", "/api/arc/events"):
            if not self.api_allowed(need_header=False):
                return self.reply(403, {"error": "not from the face page"})
            return self.virtual_events(url.path.split("/")[2])
        if url.path == "/api/run/events":
            if not self.api_allowed(need_header=False):
                return self.reply(403, {"error": "not from the face page"})
            return self.run_events()
        if url.path.startswith("/api/"):
            if not self.api_allowed():
                return self.reply(403, {"error": "not from the face page"})
            if url.path == "/api/info":
                restart = can_restart()
                mic = os.environ.get("GA_MIC", "off") if restart and os.environ.get("GA_AUDIO") == "mac" else None
                # with GA_JACK_DEVICE, JACK opens that one device for input and output, and
                # Sound settings' input is ignored: the bar names it instead
                jack_device = os.environ.get("GA_JACK_DEVICE") or None
                device = (os.environ.get("GA_JACK_DEVICE_NAME") or jack_device) if mic and jack_device else None
                return self.reply(200, {"audio": True, "open": sys.platform == "darwin",
                                        "grid": self.has_virtual(), "arc": self.has_virtual(),
                                        "restart": restart, "mic": mic, "device": device,
                                        "maiden": os.environ.get("GA_FACE_MAIDEN") or None,
                                        "b": bool(self.virtual and self.virtual.seen("b")),
                                        # norns b can be started and stopped from the page
                                        "norns": restart,
                                        "patch": current_patch()})
            if url.path == "/api/status":
                return self.reply(200, self.audio_status())
            return self.reply(404, {"error": "no such call"})
        return super().do_GET()

    def set_patch(self, name):
        """switch the audio patch between norns a and b, with its fade (tabletop/patch.sh)"""
        if name not in PATCHES:
            return self.reply(400, {"error": "name is " + ", ".join(PATCHES)})
        if not os.environ.get("GA_WE"):
            return self.reply(503, {"error": "not started by the run script"})
        script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tabletop", "patch.sh")
        try:
            # patch.sh finds the settings and JACK's tools from GA_WE and the rest, as run left them
            subprocess.run(["bash", script, name], stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, timeout=15)
        except subprocess.TimeoutExpired:
            return self.reply(504, {"error": "the patch took too long", "patch": current_patch()})
        return self.reply(200, {"patch": current_patch()})

    def do_POST(self):
        url = urlparse(self.path)
        if not self.api_allowed():
            return self.reply(403, {"error": "not from the face page"})
        q = parse_qs(url.query)
        if url.path == "/api/audio":
            return self.save_audio(q.get("name", [""])[0])
        if url.path == "/api/open":
            return self.open_folder(q.get("what", [""])[0])
        if url.path == "/api/quit":
            if not can_restart():
                return self.reply(503, {"error": "not started by run-norns-mac.sh"})
            return self.run_detached("stop", "quit")
        if url.path == "/api/norns":
            if not can_restart():
                return self.reply(503, {"error": "not started by run-norns-mac.sh"})
            b = q.get("b", [""])[0]
            if b not in ("on", "off"):
                return self.reply(400, {"error": "b is on or off"})
            return self.norns_b(b == "on")
        if url.path in ("/api/restart", "/api/mic"):
            if not can_restart():
                return self.reply(503, {"error": "not started by run-norns-mac.sh"})
            if url.path == "/api/mic":
                on = q.get("on", [""])[0]
                if on not in ("0", "1"):
                    return self.reply(400, {"error": "on is 0 or 1"})
                folder = os.path.join(os.environ["GA_WE"], "settings")
                os.makedirs(folder, exist_ok=True)
                with open(os.path.join(folder, "mic"), "w") as f:
                    f.write("on\n" if on == "1" else "off\n")
            return self.restart_grey_area(drop_mic=url.path == "/api/mic")
        if url.path == "/api/assign":
            if not self.has_virtual():
                return self.reply(503, {"error": f"no virtual grid or arc (port {VIRTUAL_PORT} is taken)"})
            kind, to = q.get("kind", [""])[0], q.get("to", [""])[0]
            if kind not in ("grid", "arc") or to not in VIRTUAL_PORTS:
                return self.reply(400, {"error": "kind is grid or arc, to is a or b"})
            self.virtual.assign(kind, to)
            return self.reply(200, {"kind": kind, "to": to})
        if url.path == "/api/patch":
            return self.set_patch(q.get("name", [""])[0])
        if url.path in ("/api/grid", "/api/grid/key", "/api/arc", "/api/arc/enc", "/api/arc/key"):
            if not self.has_virtual():
                return self.reply(503, {"error": f"no virtual grid or arc (port {VIRTUAL_PORT} is taken)"})
            kind, what = (url.path.split("/")[2:] + [""])[:2]
            v = self.virtual.get(kind)
            try:
                if not what:
                    size = int(q.get("size", ["0"])[0])
                    if size and size not in v.sizes():
                        raise ValueError
                    v.set_size(size)
                    return self.reply(200, {"size": size})
                names = {"key": ("x", "y", "z")} if kind == "grid" else {"enc": ("n", "d"), "key": ("n", "z")}
                nums = [int(q.get(k, [""])[0]) for k in names[what]]
            except ValueError:
                return self.reply(400, {"error": "bad numbers"})
            if kind == "grid":
                ok = v.key(*nums)
            elif what == "enc":
                ok = abs(nums[1]) <= 4096 and v.enc(*nums)
            else:
                ok = v.enc_key(*nums)
            if not ok:
                return self.reply(409, {"error": f"no such {'key' if kind == 'grid' else 'encoder'} on the virtual {kind}"})
            return self.reply(200, {})
        return self.reply(404, {"error": "no such call"})

    def restart_grey_area(self, drop_mic=False):
        # A plain restart keeps this run's GA_MIC; after a mic change it goes without, so the
        # setting just saved (<work dir>/settings/mic) applies
        env = {k: v for k, v in os.environ.items() if not (drop_mic and k == "GA_MIC")}
        return self.run_detached("restart", "restarting", env)

    def run_detached(self, cmd, answer, env=None):
        # detached (a new session, none of our files), as grey-area/mac/bin/sudo does for the
        # menu's RESTART and SLEEP: the restart or stop stops this server, and must outlive it
        run, we = os.environ["GA_RUN"], os.environ["GA_WE"]
        with open(os.path.join(we, "logs", "lifecycle.log"), "a") as log:
            log.write(f"grey-area: {cmd} from the face's control bar ({self.path})\n")
            log.flush()
            subprocess.Popen([run, we, cmd], stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                             close_fds=True, start_new_session=True, env=env or dict(os.environ))
        return self.reply(202, {answer: True})

    def norns_b(self, on):
        """starts or stops norns b, as grey-area/run b start|stop (tabletop/m0-mac.sh n = 1),
        detached: a start takes a while, and a stop saves b's state first"""
        script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tabletop", "m0-mac.sh")
        cmd = "start" if on else "stop"
        with open(os.path.join(os.environ["GA_WE"], "logs", "lifecycle.log"), "a") as log:
            log.write(f"grey-area: norns b {cmd} from the face's control bar\n")
            log.flush()
            subprocess.Popen(["bash", script, cmd, "1"], stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                             close_fds=True, start_new_session=True, env=dict(os.environ))
        return self.reply(202, {"b": "starting" if on else "stopping"})

    def has_virtual(self):
        return bool(self.virtual and self.virtual.available)

    def virtual_events(self, kind):
        if not self.has_virtual():
            return self.reply(503, {"error": "no virtual grid or arc"})
        v = self.virtual.get(kind)
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        q = v.watch()
        # the same queue hears why this server is going (Lifecycle), so the page needs no
        # stream of its own for that
        w = self.lifecycle.watch(q)
        try:
            while True:
                try:
                    msg = q.get(timeout=15)
                    # several updates queued while a slow page caught up: only the newest
                    # matters, but the goodbye is never skipped
                    while not isinstance(msg, tuple) and not q.empty():
                        msg = q.get_nowait()
                except queue.Empty:
                    self.wfile.write(b": still here\n\n")
                    self.wfile.flush()
                    continue
                if isinstance(msg, tuple):
                    self.wfile.write(f"event: run\ndata: {msg[1]}\n\n".encode())
                    self.wfile.flush()
                    return
                self.wfile.write(f"data: {msg}\n\n".encode())
                self.wfile.flush()
        except OSError:
            pass  # the page went away
        finally:
            v.unwatch(q)
            self.lifecycle.unwatch(w)

    def run_events(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        w = self.lifecycle.watch()
        q, sent = w
        try:
            # the page's EventSource tries again a second after the server goes (its default
            # is about 3 s), so a page left open finds the next start soon
            self.wfile.write(b"retry: 1000\n\n")
            self.wfile.flush()
            while True:
                try:
                    msg = q.get(timeout=15)
                except queue.Empty:
                    self.wfile.write(b": still here\n\n")
                    self.wfile.flush()
                    continue
                self.wfile.write(f"event: run\ndata: {msg[1]}\n\n".encode())
                self.wfile.flush()
                return
        except OSError:
            pass  # the page went away
        finally:
            self.lifecycle.unwatch(w)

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


def can_restart():
    """whether run-norns-mac.sh started this server, so it can restart Grey Area"""
    return bool(os.environ.get("GA_RUN") and os.environ.get("GA_WE"))


def main():
    if len(sys.argv) not in (4, 5):
        sys.exit("usage: face-server.py <port> <face folder> <user folder> [audio status file]")
    port, face_dir, user_dir = int(sys.argv[1]), sys.argv[2], sys.argv[3]
    Handler.user_dir = user_dir
    Handler.status_file = sys.argv[4] if len(sys.argv) == 5 else ""
    Handler.port = port
    Handler.virtual = Virtuals()
    Handler.lifecycle = Lifecycle()

    # run-norns-mac.sh's stop() ends this server with a SIGTERM, at the same moment as matron.
    # The page then can't tell a stop from a restart on its own (both just drop the link), so
    # first tell it which, then go
    def on_term(signum, frame):
        Handler.lifecycle.bye(stop_reason())
        sys.exit(0)

    signal.signal(signal.SIGTERM, on_term)

    def handler(*a, **kw):
        return Handler(*a, directory=face_dir, **kw)

    ThreadingHTTPServer(("127.0.0.1", port), handler).serve_forever()


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Checks for the virtual grid and arc with two norns: each norns its own, one shown at a time.

  python3 grey-area/tabletop/devices-check.py                  # every check should PASS
  python3 grey-area/tabletop/devices-check.py --server <file>  # another face-server.py, e.g.
                                                               # main's before this change: FAIL

No norns needed: it starts face-server.py on spare ports, and two stand-ins for matron (a and
b) do what matron's monome shim does (platform/monome_shim.c): ask for devices on 12012 and
12112 with /serialosc/list, claim the arc with /sys/port and draw with /monome/ring/all. The
page's side is the arc's event stream and the API's POSTs.

Answers worked out beforehand: each norns is listed one arc on its own port; the stream shows
the owner's LEDs (a's ring 0 at 15 in hex "f", b's at 3, "3"); a turn reaches only the owner;
the owner survives a restart of the server, through <work dir>/settings/devices.json. /api/info
says whether b runs and which audio patch <work dir>/settings/patch holds ("separate" when it
holds none, or a name that isn't a patch), and POST /api/patch switches it through patch.sh.
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "mac"))
from serialosc_device import osc_msg, parse  # noqa: E402

SERVER = sys.argv[sys.argv.index("--server") + 1] if "--server" in sys.argv else os.path.join(HERE, "..", "mac",
                                                                                               "face-server.py")
PORT = 5957  # the face server, away from a running Grey Area's 5557
WE = tempfile.mkdtemp()
results = []


def check(name, ok, want, got):
    results.append(ok)
    print(f"{'PASS' if ok else 'FAIL'}  {name}\n      expected {want}\n      measured {got}", flush=True)


def start_server():
    face = tempfile.mkdtemp()
    env = dict(os.environ, GA_WE=WE, GA_RUN="")
    p = subprocess.Popen([sys.executable, SERVER, str(PORT), face, face], env=env,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{PORT}/api/info", timeout=0.2)
            return p
        except urllib.error.HTTPError:
            return p  # it answers (a refusal without the page's header is still an answer)
        except OSError:
            time.sleep(0.1)
    p.kill()
    sys.exit("face-server.py didn't start")


def post(path):
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", method="POST", headers={"X-Grey-Area": "1"})
    try:
        return urllib.request.urlopen(req, timeout=2).status
    except urllib.error.HTTPError as e:
        return e.code


def info():
    """/api/info, as the face page asks for it (face.ts follows "b" and "patch" from it)"""
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}/api/info", headers={"X-Grey-Area": "1"})
    try:
        return json.loads(urllib.request.urlopen(req, timeout=2).read())
    except (OSError, ValueError):
        return {}


def stream_state(kind="arc"):
    """the newest state on the kind's event stream"""
    r = urllib.request.urlopen(f"http://127.0.0.1:{PORT}/api/{kind}/events", timeout=2)
    state = None
    end = time.time() + 0.4
    while time.time() < end:
        try:
            line = r.fp.readline().decode()
        except OSError:
            break
        if line.startswith("data: "):
            state = json.loads(line[6:])
            if time.time() > end - 0.3:
                break
    r.close()
    return state


class Matron:
    """a stand-in for one norns' matron: asks for devices on its port, claims the arc, draws"""

    def __init__(self, name, list_port):
        self.name, self.list_port = name, list_port
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.bind(("127.0.0.1", 0))
        self.sock.settimeout(0.3)
        self.heard = []
        self.devices = []

    def ask(self):
        """/serialosc/list, as matron's device monitor sends it twice a second"""
        self.devices = []
        self.sock.sendto(osc_msg("/serialosc/list", "127.0.0.1", self.sock.getsockname()[1]),
                         ("127.0.0.1", self.list_port))
        end = time.time() + 0.3
        while time.time() < end:
            try:
                data, _ = self.sock.recvfrom(2048)
            except OSError:
                break
            addr, args = parse(data)
            if addr == "/serialosc/device":
                self.devices.append((args[1], args[2]))
        return self.devices

    def claim_and_draw(self, level):
        ports = [p for t, p in self.devices if "arc" in t]
        if not ports:
            return  # no arc listed to this norns: the checks after this say so
        self.arc = ("127.0.0.1", ports[0])
        self.sock.sendto(osc_msg("/sys/port", self.sock.getsockname()[1]), self.arc)
        self.sock.sendto(osc_msg("/monome/ring/all", 0, level), self.arc)

    def listen(self, seconds=0.4):
        self.heard = []
        end = time.time() + seconds
        while time.time() < end:
            try:
                data, _ = self.sock.recvfrom(2048)
            except OSError:
                continue
            addr, args = parse(data)
            if addr and addr.startswith("/monome/enc"):
                self.heard.append((addr, args))
        return self.heard


server = start_server()
a, b = Matron("a", 12012), Matron("b", 12112)

state = stream_state()
check("one norns (null): with norns b off, the page is offered no switch", state and state.get("b") is False
      and state.get("owner") == "a", 'owner "a", b false', state)

post("/api/arc?size=4")
time.sleep(0.4)  # the server's loop picks the new arc up within 0.25 s (matron asks twice a second)
da, db = a.ask(), b.ask()
check("each norns is listed one arc, on its own port",
      len(da) == 1 and len(db) == 1 and da[0][1] != db[0][1] and all(t == "monome arc 4" for t, _ in da + db),
      "1 and 1, ports differ", f"a {da}, b {db}")

a.claim_and_draw(15)
b.claim_and_draw(3)
time.sleep(0.2)
b.ask()  # norns b asks again, as it does twice a second
state = stream_state()
check("the page shows a's arc (owner a), and knows norns b is running",
      state and state.get("levels", "")[:64] == "f" * 64 and state.get("owner") == "a" and state.get("b") is True,
      'ring 0 all "f", owner "a", b true',
      state and {"ring 0": state.get("levels", "")[:64], "owner": state.get("owner"), "b": state.get("b")})

b.ask()  # and again (reading the stream can take longer than the 2 s a norns counts as running)
i = info()
check("the page's info knows norns b is running too (the page shows two faces)", i.get("b") is True,
      "b true", i.get("b"))

patch_file = os.path.join(WE, "settings", "patch")
os.makedirs(os.path.dirname(patch_file), exist_ok=True)
seen = []
for kept in ("b-into-a\n", "nonsense\n", None):
    if kept is None:
        os.remove(patch_file)
    else:
        with open(patch_file, "w") as f:
            f.write(kept)
    seen.append(info().get("patch"))
check("the page's info says the audio patch (grey-area/run patch keeps it in settings/patch)",
      seen == ["b-into-a", "separate", "separate"], '"b-into-a", then "separate" for a bad name and none', seen)

code_bad, code_ok = post("/api/patch?name=nope"), post("/api/patch?name=a-into-b")
kept = open(patch_file).read().strip() if os.path.exists(patch_file) else None
check("the page can switch the patch (POST /api/patch runs patch.sh, which keeps it)",
      code_bad == 400 and code_ok == 200 and kept == "a-into-b" and info().get("patch") == "a-into-b",
      '400 for a bad name, then 200, kept and shown "a-into-b"', f"{code_bad}, {code_ok}, kept {kept!r}, "
      f"shown {info().get('patch')!r}")

post("/api/arc/enc?n=0&d=5")
ha, hb = a.listen(), b.listen()
check("a turn goes to a only", len(ha) == 1 and not hb, "a 1 message, b none", f"a {ha}, b {hb}")

code = post("/api/assign?kind=arc&to=b")  # main's server: 404
state = stream_state()
check("switched to b: the page shows b's arc", code == 200 and state and state.get("levels", "")[:64] == "3" * 64
      and state.get("owner") == "b", 'ring 0 all "3", owner "b"',
      state and {"code": code, "ring 0": state.get("levels", "")[:64], "owner": state.get("owner")})

post("/api/arc/enc?n=0&d=-5")
ha, hb = a.listen(), b.listen()
check("a turn goes to b only", len(hb) == 1 and not ha and hb[0][1] == [0, -5], "b [0, -5], a none",
      f"a {ha}, b {hb}")

post("/api/assign?kind=arc&to=a")
state = stream_state()
check("back to a: a's lights were kept", state and state.get("levels", "")[:64] == "f" * 64, 'ring 0 all "f"',
      state and state.get("levels", "")[:64])

check("a bad switch is refused", post("/api/assign?kind=arc&to=c") == 400 and post("/api/assign?kind=x&to=a") == 400,
      "400 and 400", f"{post('/api/assign?kind=arc&to=c')} and {post('/api/assign?kind=x&to=a')}")

post("/api/assign?kind=arc&to=b")
server.kill()
server.wait()
server = start_server()
state = stream_state()
check("the owner survives a restart", state and state.get("owner") == "b", 'owner "b"', state and state.get("owner"))
server.kill()
server.wait()

print(f"\n{sum(results)} of {len(results)} checks passed")
sys.exit(0 if all(results) else 1)

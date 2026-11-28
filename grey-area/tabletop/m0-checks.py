#!/usr/bin/env python3
"""M0 spike, extra checks (from the independent review of the study). Each has an answer
stated before the run, printed beside the result.

  m0-checks.py <root>
    expects: M0_JACKD_OPTS=-S m0-norns.sh jack <root>, then
             GA_CRONE_NO_SYSTEM=1 m0-norns.sh start <root> 0, and the same for 1

Checks: no direct path, ports, cross-talk (engine, control), latency (monitor, softcut),
memory, CPU and JACK load. The independence check (restart A while B plays) is
m0-restart.py.
"""
import os
import re
import socket
import struct
import subprocess
import sys
import time
import wave

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "phase0"))
from parity import WebSocket  # noqa: E402

R = sys.argv[1]
A, B = 5555, 5655
results = []


def check(name, ok, detail):
    results.append((name, ok, detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}: {detail}", flush=True)


def lua(port, code, wait=0.5):
    ws = WebSocket("127.0.0.1", port)
    ws.recv_all(quiet=0.3)
    ws.send(code + "\n")
    out = ws.recv_all(quiet=wait, limit=wait + 5)
    ws.sock.close()
    return out


def sh(*cmd):
    return subprocess.run(cmd, capture_output=True, text=True).stdout


def jack(verb, a, b):
    subprocess.run(["jack_" + verb, a, b], capture_output=True)


def rec(ports, seconds, name):
    path = f"{R}/{name}.wav"
    subprocess.run(["jack_rec", "-f", path, "-d", str(seconds)] + ports, capture_output=True, check=True)
    with wave.open(path) as w:
        x = np.frombuffer(w.readframes(w.getnframes()), np.int16).reshape(-1, w.getnchannels())
    return x / 32768.0


def db(x):
    r = float(np.sqrt(np.mean(np.square(x))))
    return -999.0 if r == 0 else 20 * np.log10(r)


def osc_status(port):
    """scsynth /status: returns the number of synths running."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.settimeout(2)
    s.sendto(b"/status\x00,\x00\x00\x00", ("127.0.0.1", port))
    data, _ = s.recvfrom(1024)
    s.close()
    # "/status.reply" (16 bytes), ",iiiiiffdd" (12 bytes), then ints
    ints = struct.unpack(">iiiii", data[28:48])
    return ints[2]  # number of synths


def connections(port):
    # jack_lsp matches by substring ("crone:output_5" also lists b-crone's), so keep only
    # the indented lines under the exact port name
    out, mine = [], False
    for line in sh("jack_lsp", "-c", port).splitlines():
        if not line.startswith(" "):
            mine = line.strip() == port
        elif mine:
            out.append(line.strip())
    return out


def onsets(s):
    a = np.abs(s)
    out = []
    for i in np.where(a > a.max() * 0.5)[0]:
        if not out or i - out[-1] > 2000:
            out.append(int(i))
    return out


def lags(src, dst, lo, hi):
    out = []
    for b in onsets(dst):
        before = [a for a in onsets(src) if lo <= b - a < hi]
        if before:
            out.append(b - before[-1])
    return out


# --- no direct path ---------------------------------------------------------------------
direct = [c for p in ("system:playback_1", "system:playback_2", "system:capture_1", "system:capture_2")
          for c in connections(p)]
check("no direct path", not direct,
      "expected: with GA_CRONE_NO_SYSTEM=1 nothing is wired to the system ports; found " + (", ".join(direct) or "none"))

# --- ports --------------------------------------------------------------------------------
# listening sockets from /proc (no ss or lsof here): inode -> port, then each process's fds
inode_port = {}
for table, state in (("udp", "07"), ("tcp", "0A"), ("udp6", "07"), ("tcp6", "0A")):
    try:
        lines = open(f"/proc/net/{table}").read().splitlines()[1:]
    except OSError:
        continue
    for line in lines:
        f = line.split()
        if f[3] == state:
            inode_port[f[9]] = int(f[1].split(":")[1], 16)
by_inst = {"a": set(), "b": set()}
for pid in os.listdir("/proc"):
    if not pid.isdigit():
        continue
    try:
        args = open(f"/proc/{pid}/cmdline").read().replace("\0", " ")
        env = open(f"/proc/{pid}/environ", "rb").read().decode(errors="replace")
        fds = os.listdir(f"/proc/{pid}/fd")
    except OSError:
        continue
    inst = "b" if ("/m0/b/" in args or "GA_JACK_PREFIX=b-" in env) else \
        "a" if ("/m0/a/" in args or f"HOME={R}/a/we" in env) else None
    if not inst:
        continue
    for fd in fds:
        try:
            link = os.readlink(f"/proc/{pid}/fd/{fd}")
        except OSError:
            continue
        m = re.match(r"socket:\[(\d+)\]", link)
        if m and m.group(1) in inode_port:
            by_inst[inst].add(inode_port[m.group(1)])
overlap = by_inst["a"] & by_inst["b"]
check("ports", bool(not overlap and by_inst["a"] and by_inst["b"]),
      f"expected: two disjoint sets; a {sorted(by_inst['a'])}, b {sorted(by_inst['b'])}, shared {sorted(overlap) or 'none'}")

# --- cross-talk: engine --------------------------------------------------------------------
lua(A, "norns.script.clear()", wait=1)
lua(B, "norns.script.load('code/hello/hello.lua')", wait=1)
time.sleep(6)
a0, b0 = osc_status(57110), osc_status(57210)
lua(B, "key(3, 1)")
time.sleep(2)
a1, b1 = osc_status(57110), osc_status(57210)
x = rec(["crone:output_1", "b-crone:output_1"], 3, "xtalk-engine")
check("cross-talk, engine", a1 == a0 and b1 > b0 and db(x[:, 0]) == -999.0 and db(x[:, 1]) > -60,
      f"expected: B plays, A's scsynth and output unchanged; synths A {a0}->{a1}, B {b0}->{b1}; "
      f"output A {db(x[:, 0]):.1f} dB, B {db(x[:, 1]):.1f} dB")

# --- cross-talk: control -------------------------------------------------------------------
lua(A, "norns.script.load('code/hello/hello.lua')", wait=1)
time.sleep(6)
lua(A, "key(3, 1)")
time.sleep(2)
before = rec(["crone:output_1", "b-crone:output_1"], 3, "xtalk-control-before")
lua(B, "audio.level_dac(0) audio.rev_on() audio.level_eng_rev(1)")
time.sleep(1)
after = rec(["crone:output_1", "b-crone:output_1"], 3, "xtalk-control-after")
lua(B, "audio.level_dac(1) audio.rev_off()")
da = db(after[:, 0]) - db(before[:, 0])
check("cross-talk, control", abs(da) < 2 and db(after[:, 1]) == -999.0,
      f"expected: B's output level 0 silences B only; A {db(before[:, 0]):.1f} -> {db(after[:, 0]):.1f} dB, "
      f"B {db(before[:, 1]):.1f} -> {db(after[:, 1]):.1f} dB")

# --- latency: click into B's input ---------------------------------------------------------
metro = subprocess.Popen(["jack_metro", "-b", "77", "-f", "1000", "-D", "2", "-n", "m0metro"],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
lua(B, "norns.script.clear()", wait=1)
time.sleep(2)
for i in (1, 2):
    jack("connect", "m0metro:77_bpm", f"b-crone:input_{i}")
lua(B, "audio.level_monitor(1) audio.level_cut(0) audio.level_eng(0) audio.rev_off() audio.comp_off()")
time.sleep(1)
m = rec(["m0metro:77_bpm", "b-crone:output_1"], 4, "lat-monitor")
lm = lags(m[:, 0], m[:, 1], 0, 2000)
check("latency, monitor", bool(lm) and all(l == 0 for l in lm),
      f"expected 0 samples (no loop on the monitor path); measured {lm}")
subprocess.run(["cp", os.path.join(HERE, "m0_cut.lua"), f"{R}/b/we/dust/code/m0/"])
lua(B, "norns.script.load('code/m0/m0_cut.lua')", wait=1)
time.sleep(4)
m = rec(["m0metro:77_bpm", "b-crone:output_1"], 5, "lat-softcut")
ls = [l - 48000 for l in lags(m[:, 0], m[:, 1], 40000, 56000)]
check("latency, softcut", bool(ls) and all(0 < l <= 128 for l in ls),
      f"expected 1 s loop + up to one block (0..128); extra beyond 48000 measured {ls}")
metro.terminate()
for i in (1, 2):
    jack("disconnect", "m0metro:77_bpm", f"b-crone:input_{i}")

# --- memory, CPU, JACK load (both norns busy: A plays hello, B loops softcut) -------------
lua(B, "norns.script.load('code/hello/hello.lua')", wait=1)
time.sleep(6)
lua(B, "key(3, 1)")
time.sleep(2)
ps = sh("ps", "-eo", "pid,rss,args")
rows = []
for line in ps.splitlines()[1:]:
    pid, rss, args = line.split(None, 2)
    for name in ("jackd", "crone", "sclang", "scsynth", "matron"):
        if re.search(rf"(^|/){name}( |$)", args.split()[0] + " ") and "ws-wrapper" not in args:
            env = open(f"/proc/{pid}/environ", "rb").read().decode(errors="replace")
            inst = "-" if name == "jackd" else ("b" if "GA_JACK_PREFIX=b-" in env or "/m0/b/" in args else "a")
            rows.append((inst, name, pid, int(rss) // 1024))
top = sh("top", "-b", "-n", "2", "-d", "10")
last = top.split("top - ")[-1]
cpu = {}
for line in last.splitlines():
    f = line.split()
    if len(f) > 11 and f[0].isdigit():
        cpu[f[0]] = float(f[8].replace(",", "."))
print("\nper process (both norns playing):")
print(f"  {'norns':5} {'process':8} {'RSS MB':>7} {'CPU %':>6}")
tot_mb = {"a": 0, "b": 0}
for inst, name, pid, mb in sorted(rows):
    print(f"  {inst:5} {name:8} {mb:7d} {cpu.get(pid, 0.0):6.1f}")
    if inst in tot_mb:
        tot_mb[inst] += mb
print(f"  total resident: norns a {tot_mb['a']} MB, norns b {tot_mb['b']} MB")
load = sh("timeout", "6", "jack_cpu_load")
vals = [float(v) for v in re.findall(r"([\d.]+)\s*%", load)] or [float(v) for v in re.findall(r"load\D*([\d.]+)", load)]
if vals:
    print(f"  JACK DSP load: mean {np.mean(vals):.1f} %, max {max(vals):.1f} % ({len(vals)} readings)")

print(f"\n{sum(ok for _, ok, _ in results)}/{len(results)} checks passed")

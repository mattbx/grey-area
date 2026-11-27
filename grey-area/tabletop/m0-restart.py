#!/usr/bin/env python3
"""M0 spike, independence check: stop and restart norns A while norns B keeps playing.

  m0-restart.py <root>     (same setup as m0-checks.py: both norns up on a -S jackd)

B passes a steady sine (jack_simple_client) through its monitor path, which adds no delay
(m0-checks.py measured 0 samples). One jack_rec client records the sine and B's output in
the same JACK cycle, so B's output should be exactly gain x sine at every sample. Any
dropout, click or stall in B while A goes down and comes back shows up as a residual.

Stated before the run:
  - residual (B minus gain x sine) stays below -60 dBFS at every sample
  - jackd stays up, B's JACK clients never leave, A's engine is wired back to A's crone
  - xruns: the cloud's dummy driver reports timer xruns on its own, so they are counted
    in two equal windows, a quiet one before and the restart one, and compared
"""
import os
import re
import subprocess
import sys
import time
import wave

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "phase0"))
from parity import WebSocket  # noqa: E402

R = sys.argv[1]
B = 5655
SECONDS = 40


def lua(port, code, wait=0.5):
    ws = WebSocket("127.0.0.1", port)
    ws.recv_all(quiet=0.3)
    ws.send(code + "\n")
    out = ws.recv_all(quiet=wait, limit=wait + 5)
    ws.sock.close()
    return out


def quiet(*cmd, env=None):
    # never capture: m0-norns.sh leaves background children holding any pipe open
    subprocess.run(list(cmd), env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def xruns():
    return len(re.findall(r"XRun", open(f"{R}/logs/jack.log").read()))


def read(path):
    with wave.open(path) as w:
        n, ch, sw = w.getnframes(), w.getnchannels(), w.getsampwidth()
        raw = w.readframes(n)
    x = np.frombuffer(raw, np.int16) / 32768.0 if sw == 2 else \
        np.frombuffer(raw, np.float32).astype(np.float64)
    return x.reshape(-1, ch)


def b_clients():
    return sorted({p.split(":")[0] for p in subprocess.run(["jack_lsp"], capture_output=True, text=True)
                   .stdout.split() if p.startswith("b-")})


# B: monitor only, nothing else on its output
lua(B, "norns.script.clear()", wait=1)
time.sleep(2)
lua(B, "audio.level_monitor(1) audio.level_eng(0) audio.level_cut(0) audio.rev_off() audio.comp_off()")
sine = subprocess.Popen(["jack_simple_client"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.5)
src = next(p for p in subprocess.run(["jack_lsp"], capture_output=True, text=True).stdout.split()
           if p == "jack_simple_client:output1")
for p in ("system:playback_1", "system:playback_2"):
    quiet("jack_disconnect", src, p)
quiet("jack_connect", src, "b-crone:input_1")
quiet("jack_connect", src, "b-crone:input_2")
time.sleep(1)
clients0 = b_clients()


def window(name, during=None):
    x0 = xruns()
    rec = subprocess.Popen(["jack_rec", "-f", f"{R}/{name}.wav", "-d", str(SECONDS), src, "b-crone:output_1"],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(2)
    if during:
        during()
    rec.wait()
    clients = b_clients()
    x = read(f"{R}/{name}.wav")
    s, y = x[:, 0], x[:, 1]
    g = float(np.dot(s, y) / np.dot(s, s))
    res = y - g * s
    worst = float(np.abs(res).max())
    bad = int(np.sum(np.abs(res) > 1e-3))
    return dict(xruns=xruns() - x0, gain=g, worst=worst, bad=bad, n=len(y), clients=clients)


def restart_a():
    env = dict(os.environ, GA_CRONE_NO_SYSTEM="1")
    quiet(os.path.join(HERE, "m0-norns.sh"), "stop1", R, "0", env=env)
    quiet(os.path.join(HERE, "m0-norns.sh"), "start", R, "0", env=env)


def db(v):
    return -999.0 if v == 0 else 20 * np.log10(v)


print(f"quiet window, {SECONDS} s")
q = window("restart-quiet")
print(f"restart window, {SECONDS} s (A stops and starts inside it)")
t0 = time.time()
r = window("restart-a", restart_a)
time.sleep(4)


def connected(port):
    # jack_lsp matches by substring ("crone:output_5" also lists b-crone's), so keep only
    # the indented lines under the exact port name
    out, mine = [], False
    for line in subprocess.run(["jack_lsp", "-c", port], capture_output=True, text=True).stdout.splitlines():
        if not line.startswith(" "):
            mine = line.strip() == port
        elif mine:
            out.append(line.strip())
    return out


a_engine = connected("crone:output_5")
a_ok = a_engine == ["SuperCollider:in_1"]
jack_up = bool(subprocess.run(["pgrep", "jackd"], capture_output=True, text=True).stdout.strip())
sine.terminate()

for name, w in (("quiet", q), ("restart", r)):
    print(f"  {name:8} B gain {w['gain']:.4f}, worst residual {db(w['worst']):7.1f} dBFS, "
          f"samples off by > -60 dB: {w['bad']} of {w['n']}, xruns {w['xruns']}, B clients {w['clients']}")
ok = r["worst"] < 1e-3 and jack_up and a_ok and r["clients"] == clients0
print(f"{'PASS' if ok else 'FAIL'}  independence: expected B's output = gain x sine at every sample while A "
      f"restarts (residual < -60 dBFS), jackd up, B's clients unchanged, A rewired to its own crone; "
      f"residual {db(r['worst']):.1f} dBFS, jackd up {jack_up}, B clients unchanged {r['clients'] == clients0}, "
      f"A rewired {a_ok}")
print(f"  xruns in the quiet window {q['xruns']}, in the restart window {r['xruns']} "
      "(dummy-driver timer xruns, see the baseline note in the README)")

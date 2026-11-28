#!/usr/bin/env python3
"""M0 spike check: norns A plays, norns B records its input into softcut and plays it back
1 s later. Records both with crone's tape recorder and compares.

  m0-test.py <root>        (after m0-norns.sh jack <root>; start <root> 0; start <root> 1)

Phases, each recorded on B's tape:
  1. null   - no cable: B's inputs are on the (silent) system capture. Expect silence.
  2. cable  - A's crone outputs patched into B's crone inputs. Expect A's sound, 1 s late.
  3. unplug - cable removed, softcut's loop has emptied. Expect silence again.
Cable phase lag, stated before the run: one softcut loop = 48000 samples, plus at most one
JACK period (128) depending on which crone JACK runs first.
"""
import os
import subprocess
import sys
import time
import wave

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "phase0"))
from parity import WebSocket  # noqa: E402

R = sys.argv[1]
A_PORT, B_PORT = 5555, 5655


def lua(port, code, wait=0.5):
    ws = WebSocket("127.0.0.1", port)
    ws.recv_all(quiet=0.3)
    ws.send(code + "\n")
    out = ws.recv_all(quiet=wait, limit=wait + 5)
    ws.sock.close()
    return out


def jack(*args):
    subprocess.run(["jack_" + args[0]] + list(args[1:]), check=False,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def tape(port, name, seconds):
    path = f"{R}/{'a' if port == A_PORT else 'b'}/we/dust/data/m0/{name}.wav"
    lua(port, f"_norns.tape_record_open('{path}') _norns.tape_record_start()")
    return path


def stop(port):
    lua(port, "_norns.tape_record_stop()")


def read(path):
    with wave.open(path) as w:
        n, ch, sw = w.getnframes(), w.getnchannels(), w.getsampwidth()
        raw = w.readframes(n)
    if sw == 3:
        b = np.frombuffer(raw, np.uint8).reshape(-1, 3)
        x = (b[:, 0].astype(np.int32) | (b[:, 1].astype(np.int32) << 8) | (b[:, 2].astype(np.int32) << 16))
        x = np.where(x >= 1 << 23, x - (1 << 24), x) / float(1 << 23)
    elif sw == 2:
        x = np.frombuffer(raw, np.int16) / 32768.0
    else:
        x = np.frombuffer(raw, np.float32).astype(np.float64)
    return x.reshape(-1, ch)


def db(x):
    r = np.sqrt(np.mean(np.square(x))) if len(x) else 0.0
    return -999.0 if r == 0 else 20 * np.log10(r)


def record_both(name, seconds):
    pa = tape(A_PORT, name + "-a", seconds)
    pb = tape(B_PORT, name + "-b", seconds)
    time.sleep(seconds)
    stop(A_PORT)
    stop(B_PORT)
    time.sleep(0.5)
    return read(pa), read(pb)


print("loading scripts")
lua(A_PORT, "norns.script.load('code/hello/hello.lua')", wait=1)
lua(B_PORT, "norns.script.load('code/m0/m0_cut.lua')", wait=1)
time.sleep(6)
# A: notes every 0.25 s, the hello script's tune (K3)
lua(A_PORT, "key(3, 1)")
time.sleep(2)

print("phase 1: null (no cable)")
a1, b1 = record_both("null", 4)

print("phase 2: cable A -> B")
for i in (1, 2):
    jack("disconnect", f"system:capture_{i}", f"b-crone:input_{i}")
    jack("connect", f"crone:output_{i}", f"b-crone:input_{i}")
time.sleep(1.5)
a2, b2 = record_both("cable", 5)

print("phase 3: unplugged")
for i in (1, 2):
    jack("disconnect", f"crone:output_{i}", f"b-crone:input_{i}")
time.sleep(2.5)
a3, b3 = record_both("unplug", 4)

print()
print(f"{'phase':8} {'A level':>10} {'B level':>10}")
for name, a, b in (("null", a1, b1), ("cable", a2, b2), ("unplug", a3, b3)):
    print(f"{name:8} {db(a):9.1f}  {db(b):9.1f}   dBFS RMS (both channels)")

# Lag: hello's notes are too self-similar to correlate, so use clicks. jack_metro (77 bpm,
# not a divisor of the 1 s loop) feeds A's inputs, A monitors them, and jack_rec records A's
# and B's crone outputs in one JACK client, so the two channels are sample-aligned.
lua(A_PORT, "key(3, 1) audio.level_monitor(1) audio.level_eng(0)")
metro = subprocess.Popen(["jack_metro", "-b", "77", "-f", "1000", "-D", "2", "-n", "m0metro"],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
for i in (1, 2):
    jack("disconnect", f"system:capture_{i}", f"crone:input_{i}")
    jack("connect", "m0metro:77_bpm", f"crone:input_{i}")
    jack("disconnect", f"system:capture_{i}", f"b-crone:input_{i}")
    jack("connect", f"crone:output_{i}", f"b-crone:input_{i}")
time.sleep(2)
rec = f"{R}/clicks-aligned.wav"
subprocess.run(["jack_rec", "-f", rec, "-d", "6", "crone:output_1", "b-crone:output_1"],
               check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
metro.terminate()
# leave the pair as it was found: no A -> B cable, A not monitoring, so the next check (m0-checks,
# m0-restart) starts clean. A cable left here made m0-restart see B change while A restarted.
for i in (1, 2):
    jack("disconnect", f"crone:output_{i}", f"b-crone:input_{i}")
lua(A_PORT, "norns.script.clear() audio.level_monitor(0)", wait=1)
lua(B_PORT, "norns.script.clear()", wait=1)


def onsets(s):
    a = np.abs(s)
    out = []
    for i in np.where(a > a.max() * 0.5)[0]:
        if not out or i - out[-1] > 2000:
            out.append(int(i))
    return out


c = read(rec)
ox, oy = onsets(c[:, 0]), onsets(c[:, 1])
lags = []
for b in oy:
    before = [a for a in ox if 40000 < b - a < 56000]
    if before:
        lags.append(b - before[-1])
print(f"\nclick lag, B's output behind A's (sample-aligned), per click: {lags}")
print("expected: 48000 (one softcut loop) + 0..128 (at most one JACK period)")
print(f"peak level B / A: {20 * np.log10(np.abs(c[:, 1]).max() / np.abs(c[:, 0]).max()):+.2f} dB")

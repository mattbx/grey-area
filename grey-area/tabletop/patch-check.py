#!/usr/bin/env python3
"""Checks for patch.sh, the audio patch between norns a and b, on a running JACK server.

  jackd -d dummy -r 48000 -p 128 &
  python3 grey-area/tabletop/patch-check.py           # every check should PASS
  python3 grey-area/tabletop/patch-check.py --break   # apply does nothing: checks must FAIL

It needs JACK's command-line tools and the Python JACK client (python3-jack-client). Two stand-ins
take crone's place, so no norns build is needed: "crone" and "b-crone", each with input_1/2 and
output_1/2, wired to the Mac's first two ports on start as crone wires itself (crone/src/Client.h).
Stand-in a plays a sine on each output (440 Hz left, 660 Hz right, amplitude 0.5); stand-in b
plays what reaches its input, and measures it. A "ga-input" stand-in feeds crone:input_1, as
GA_INPUT=file does, and must keep its wire.

Answers worked out beforehand from the patch table in patch.sh (and the sine's RMS by hand,
0.5 / sqrt 2 = 0.35355). What crone, softcut and the real latency through b do is left to the
Mac: this checks the wires and that sound follows them.
"""
import os
import subprocess
import sys
import tempfile
import threading
import time

import jack
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
BREAK = "--break" in sys.argv
PATCH_FILE = os.path.join(tempfile.mkdtemp(), "patch")
results = []


def check(name, ok, want, got):
    results.append(ok)
    print(f"{'PASS' if ok else 'FAIL'}  {name}\n      expected {want}\n      measured {got}", flush=True)


def patch(*args):
    if BREAK and args and args[0] != "":
        # the broken case: the kept patch changes, but no wire does
        if args[0] != "apply":
            open(PATCH_FILE, "w").write(args[0] + "\n")
        return ""
    env = dict(os.environ, GA_PATCH_FILE=PATCH_FILE)
    return subprocess.run(["bash", os.path.join(HERE, "patch.sh"), *args], env=env,
                          capture_output=True, text=True).stdout


def wires():
    """every wire touching a crone stand-in, as 'source > destination'"""
    out, src = set(), None
    for line in subprocess.run(["jack_lsp", "-c"], capture_output=True, text=True).stdout.splitlines():
        if not line[:1].isspace():
            src = line
        elif "crone:" in src or "crone:" in line:
            dst = line.strip()
            # jack_lsp -c lists each wire from both ends; keep the source end
            if jack_port_is_output(src):
                out.add(f"{src} > {dst}")
    return out


def jack_port_is_output(name):
    try:
        return feed.get_port_by_name(name).is_output
    except jack.JackError:
        return False


class Stand:
    """a crone stand-in: input_1/2, output_1/2, wired to the Mac's first two ports on start"""

    def __init__(self, name, sine):
        self.name, self.sine = name, sine
        self.sumsq = np.zeros(2)
        self.frames = 0
        self.peak_hz = [0.0, 0.0]
        self.buf = [[], []]
        self.lock = threading.Lock()
        self.start()

    def start(self):
        c = self.c = jack.Client(self.name, no_start_server=True)
        self.ins = [c.inports.register(f"input_{i}") for i in (1, 2)]
        self.outs = [c.outports.register(f"output_{i}") for i in (1, 2)]
        self.phase = 0
        c.set_process_callback(self.process)
        c.activate()
        caps = c.get_ports(is_physical=True, is_output=True)[:2]
        plays = c.get_ports(is_physical=True, is_input=True)[:2]
        for p, cap in zip(self.ins, caps):
            c.connect(cap, p)
        for p, play in zip(self.outs, plays):
            c.connect(p, play)

    def stop(self):
        self.c.deactivate()
        self.c.close()

    def process(self, frames):
        try:
            self._process(frames)
        except Exception as e:  # a callback that raises stops quietly: say so
            print(f"{self.name}: {e!r}", flush=True)
            raise

    def _process(self, frames):
        with self.lock:
            for i in (0, 1):
                x = self.ins[i].get_array()
                self.sumsq[i] += float(np.dot(x, x))
                if len(self.buf[i]) < 400:
                    self.buf[i].append(x.copy())
                if self.sine:
                    t = (self.phase + np.arange(frames)) / self.c.samplerate
                    self.outs[i].get_array()[:] = 0.5 * np.sin(2 * np.pi * (440, 660)[i] * t)
                else:
                    self.outs[i].get_array()[:] = x
            self.phase += frames
            self.frames += frames

    def measure(self, seconds=0.5):
        """RMS and loudest frequency of what reached the inputs over the next <seconds>"""
        time.sleep(0.1)  # let a wire change settle
        with self.lock:
            self.sumsq[:] = 0
            self.frames = 0
            self.buf = [[], []]
        time.sleep(seconds)
        with self.lock:
            if self.frames == 0:
                return np.array([float("nan")] * 2), [0, 0]   # the stand-in never ran
            rms = np.sqrt(self.sumsq / self.frames)
            hz = []
            for i in (0, 1):
                x = np.concatenate(self.buf[i]) if self.buf[i] else np.zeros(1)
                spec = np.abs(np.fft.rfft(x * np.hanning(len(x))))
                hz.append(int(round(np.argmax(spec) * self.c.samplerate / len(x))))
        return rms, hz


def db(a, b):
    return 20 * np.log10(a / b) if a > 0 and b > 0 else float("-inf")


A_OUT = {"crone:output_1 > system:playback_1", "crone:output_2 > system:playback_2"}
B_OUT = {"b-crone:output_1 > system:playback_1", "b-crone:output_2 > system:playback_2"}
MIC_A = {"system:capture_1 > crone:input_1", "system:capture_2 > crone:input_2"}
A_TO_B = {"crone:output_1 > b-crone:input_1", "crone:output_2 > b-crone:input_2"}
B_TO_A = {"b-crone:output_1 > crone:input_1", "b-crone:output_2 > crone:input_2"}
FEED = {"ga-input:out_1 > crone:input_1"}
WANT = {
    "separate": A_OUT | B_OUT | MIC_A,
    "a-into-b": B_OUT | MIC_A | A_TO_B,
    "b-into-a": A_OUT | MIC_A | B_TO_A,
    "a-into-b-dry": A_OUT | B_OUT | MIC_A | A_TO_B,
}
RMS = 0.5 / np.sqrt(2)

feed = jack.Client("ga-input", no_start_server=True)
feed_out = feed.outports.register("out_1")


@feed.set_process_callback
def feed_process(frames):
    # silent: only its wire matters. A client with ports but no process callback stalls the
    # whole graph after it (crone and b-crone then never run), so it gets one anyway
    feed_out.get_array()[:] = 0


feed.activate()
a = Stand("crone", sine=True)
feed.connect("ga-input:out_1", "crone:input_1")
b = Stand("b-crone", sine=False)
time.sleep(0.3)

# norns b just started: crone wired b to the Mac, mic included; apply makes the kept patch
# (none kept yet: separate)
patch("apply")
got = wires()
check("separate: each norns to the Mac, the mic to a only, ga-input kept", got == WANT["separate"] | FEED,
      sorted(WANT["separate"] | FEED), sorted(got))
rms, _ = b.measure()
check("separate (null): b's input hears nothing of a", (rms == 0).all(), "RMS exactly 0", rms.tolist())

for name in ("a-into-b", "b-into-a", "a-into-b-dry", "separate", "a-into-b"):
    patch(name)
    got = wires()
    check(f"{name}: wires", got == WANT[name] | FEED, sorted(WANT[name] | FEED), sorted(got))
    if name == "a-into-b":
        rms, hz = b.measure()
        d = [db(r, RMS) for r in rms]
        check("a-into-b: b's input is a's output, left and right in place",
              all(abs(x) < 0.01 for x in d) and abs(hz[0] - 440) <= 2 and abs(hz[1] - 660) <= 2,
              "within 0.01 dB of 0.35355 on both, 440 and 660 Hz (+-2 Hz: FFT bins)", f"{[float(round(x, 4)) for x in d]} dB, {hz} Hz")

# restart norns a: its crone wires itself to the Mac again, then apply (as m0-mac.sh and
# grey-area/run do)
a.stop()
time.sleep(0.2)
a.start()
feed.connect("ga-input:out_1", "crone:input_1")
time.sleep(0.2)
patch("apply")
got = wires()
check("after restarting a: still a-into-b", got == WANT["a-into-b"] | FEED,
      sorted(WANT["a-into-b"] | FEED), sorted(got))

# norns b stops: a must reach the Mac again, though the patch is a-into-b
b.stop()
time.sleep(0.2)
patch("apply")
got = wires()
check("b off: a back to the Mac with its mic, patch kept", got == A_OUT | MIC_A | FEED
      and open(PATCH_FILE).read().strip() == "a-into-b",
      sorted(A_OUT | MIC_A | FEED) + ["kept: a-into-b"],
      sorted(got) + ["kept: " + open(PATCH_FILE).read().strip()])

out = subprocess.run(["bash", os.path.join(HERE, "patch.sh"), "nope"], env=dict(os.environ, GA_PATCH_FILE=PATCH_FILE),
                     capture_output=True, text=True)
check("an unknown patch is refused", out.returncode == 2, "exit 2", f"exit {out.returncode}")

a.stop()
feed.close()
print(f"\n{sum(results)} of {len(results)} checks passed{' (broken on purpose)' if BREAK else ''}")
sys.exit(0 if all(results) else 1)

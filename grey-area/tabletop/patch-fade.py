#!/usr/bin/env python3
"""Change the audio patch without a click: both norns' outputs dip to silence, the wires change
in the quiet, and the outputs come back.

  patch-fade.py <command> [args...]     runs the command (patch.sh apply) inside the dip

patch.sh <name> calls it. A JACK wire is all or nothing, so connecting one mid-signal makes a
step in the sound, which is a click. crone's output level glides instead (its dac level is a
LogRamp, 50 ms to -60 dB: crone/src/Utilities.h, MixerClient.cpp), so this:

  1. asks each running matron for its output level (the mix menu's "output", which matron
     sends crone as /set/level/dac),
  2. sends crone /set/level/dac 0 and waits GA_PATCH_FADE_MS (60: the glide is then past
     -70 dB),
  3. runs the command,
  4. sends crone the level it had, which glides back up over the same 50 ms.

A norns whose level can't be read isn't dipped (and says so); the command runs anyway. matron's
settings are never touched: only crone's level moves, and it is put back as it was, even when
the command fails.

Ports: norns a's REPL is ws://127.0.0.1:5555 and its crone listens on 9999; norns b's are 100
up (m0-mac.sh). GA_PATCH_LEVELS="a=1,b=0.5" gives the levels instead of asking matron
(patch-check.py's stand-ins have no matron).
"""
import os
import re
import socket
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "phase0"))
sys.path.insert(0, os.path.join(HERE, "..", "mac"))
from parity import WebSocket  # noqa: E402
from serialosc_device import osc_msg  # noqa: E402

NORNS = {"a": 0, "b": 100}  # every port moved up by this much
FADE_S = float(os.environ.get("GA_PATCH_FADE_MS", "60")) / 1000


def say(msg):
    print(f"grey-area: {msg}", file=sys.stderr, flush=True)


def ask_level(offset):
    """norns' output level now, as a gain (0-1), or None if its matron can't be reached"""
    try:
        ws = WebSocket("127.0.0.1", 5555 + offset, timeout=1.0)
    except OSError:
        return None
    try:
        ws.recv_all(quiet=0.05, limit=0.5)  # whatever matron printed before we joined
        ws.send('print("ga-dac " .. util.dbamp(params:get("output_level")))\n')
        out, end = "", time.time() + 1.5
        while time.time() < end:
            out += ws.recv_all(quiet=0.05, limit=0.3)
            m = re.search(r"ga-dac (\S+)", out)
            if m:
                return float(m.group(1))
    except (OSError, ConnectionError, ValueError):
        pass
    return None


def levels():
    given = os.environ.get("GA_PATCH_LEVELS")
    if given:
        return {k: float(v) for k, v in (p.split("=") for p in given.split(",") if "=" in p)}
    return {n: ask_level(o) for n, o in NORNS.items()}


def set_dac(sock, name, level):
    sock.sendto(osc_msg("/set/level/dac", float(level)), ("127.0.0.1", 9999 + NORNS[name]))


def main():
    cmd = sys.argv[1:]
    if not cmd:
        sys.exit(__doc__)
    if FADE_S <= 0:
        return subprocess.run(cmd).returncode
    have = levels()
    for name, level in have.items():
        if level is None and name == "a":
            say("couldn't ask norns a for its output level, so it switches without the fade")
    dipped = {n: lv for n, lv in have.items() if lv is not None and n in NORNS}
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        for name in dipped:
            set_dac(sock, name, 0.0)
        time.sleep(FADE_S)
        return subprocess.run(cmd).returncode
    finally:
        for name, level in dipped.items():
            set_dac(sock, name, level)


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""A stand-in for serialosc with one grid or arc, for testing Grey Area without hardware.

  fake-serialosc.py [--id m0000001] [--type "monome 128"] [--size 16 8] [--prefix /monome]

Answers /serialosc/list on UDP 12002 (like serialosc) with one device on its own port, and
answers that device's /sys/info, /sys/port, /sys/host, /sys/prefix and /sys/rotation the way
serialosc-device does (serialosc's osc/sys_methods.c). Prints every LED and ring message it
gets, one line each. Commands on stdin send to whoever claimed it last (/sys/port):

  key X Y S        a grid key (S 1 down, 0 up)
  enc N D          an arc encoder delta
  enckey N S       an arc encoder press
  quit

An arc is --type "monome arc 4" --size 0 0 (serialosc reports 0 0 for arcs). Only for tests:
it runs on this machine only and nothing else talks to it.
"""
import argparse
import os
import select
import socket
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from devices import osc_msg  # noqa: E402


def parse(data):
    """(address, [args]) for the i, s and f types serialosc uses."""
    def read_str(i):
        j = data.index(b"\0", i)
        return data[i:j].decode(errors="replace"), i + ((j - i) // 4 + 1) * 4
    addr, i = read_str(0)
    tags, i = read_str(i)
    args = []
    for t in tags[1:]:
        if t == "i":
            args.append(struct.unpack(">i", data[i:i + 4])[0]); i += 4
        elif t == "f":
            args.append(struct.unpack(">f", data[i:i + 4])[0]); i += 4
        elif t == "s":
            s, i = read_str(i); args.append(s)
    return addr, args


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--id", default="m0000001")
    ap.add_argument("--type", default="monome 128")
    ap.add_argument("--size", nargs=2, type=int, default=[16, 8])
    ap.add_argument("--prefix", default="/monome")
    a = ap.parse_args()

    server = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    server.bind(("127.0.0.1", 12002))
    dev = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    dev.bind(("127.0.0.1", 0))
    dev_port = dev.getsockname()[1]
    state = {"host": "127.0.0.1", "port": 8000, "prefix": a.prefix, "rotation": 0}
    print(f"fake serialosc: {a.type} {a.id} on port {dev_port}", flush=True)

    def to_app(msg):
        dev.sendto(msg, (state["host"], state["port"]))

    while True:
        ready, _, _ = select.select([server, dev, sys.stdin], [], [])
        if server in ready:
            data, src = server.recvfrom(2048)
            addr, args = parse(data)
            if addr == "/serialosc/list" and len(args) == 2:
                server.sendto(osc_msg("/serialosc/device", a.id, a.type, dev_port), (args[0], args[1]))
        if dev in ready:
            data, src = dev.recvfrom(4096)
            addr, args = parse(data)
            if addr == "/sys/info":
                dst = (args[0], args[1]) if len(args) == 2 else (state["host"], state["port"])
                cols, rows = a.size if state["rotation"] in (0, 180) else a.size[::-1]
                for m in (osc_msg("/sys/id", a.id), osc_msg("/sys/size", cols, rows),
                          osc_msg("/sys/host", state["host"]), osc_msg("/sys/port", state["port"]),
                          osc_msg("/sys/prefix", state["prefix"]), osc_msg("/sys/rotation", state["rotation"])):
                    dev.sendto(m, dst)
                print(f"info asked by {dst[0]}:{dst[1]}", flush=True)
            elif addr == "/sys/port":
                state["port"] = args[0]
                print(f"claimed by port {args[0]}", flush=True)
            elif addr == "/sys/host":
                state["host"] = args[0]
            elif addr == "/sys/prefix":
                state["prefix"] = args[0]
                print(f"prefix set to {args[0]}", flush=True)
            elif addr == "/sys/rotation":
                state["rotation"] = args[0]
                print(f"rotation {args[0]}", flush=True)
            elif addr.startswith(state["prefix"] + "/"):
                rest = addr[len(state["prefix"]) + 1:]
                if rest == "grid/led/level/map":
                    print(f"level map x={args[0]} y={args[1]} sum={sum(args[2:])} max={max(args[2:])}", flush=True)
                elif rest == "ring/map":
                    print(f"ring map n={args[0]} sum={sum(args[1:])}", flush=True)
                else:
                    print(f"{rest} {args}", flush=True)
            else:
                print(f"other {addr} {args}", flush=True)
        if sys.stdin in ready:
            line = sys.stdin.readline()
            if not line:
                return 0
            parts = line.split()
            p = state["prefix"]
            if parts[:1] == ["key"] and len(parts) == 4:
                to_app(osc_msg(p + "/grid/key", *map(int, parts[1:])))
            elif parts[:1] == ["enc"] and len(parts) == 3:
                to_app(osc_msg(p + "/enc/delta", *map(int, parts[1:])))
            elif parts[:1] == ["enckey"] and len(parts) == 3:
                to_app(osc_msg(p + "/enc/key", *map(int, parts[1:])))
            elif parts[:1] == ["quit"]:
                return 0


if __name__ == "__main__":
    sys.exit(main())

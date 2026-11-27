#!/usr/bin/env python3
"""A stand-in for serialosc with one grid or arc, for testing Grey Area without hardware.

  fake-serialosc.py [--id m0000001] [--type "monome 128"] [--size 16 8] [--prefix /monome]
                    [--list-port 12002]

Answers /serialosc/list on UDP 12002 (like serialosc) with one device on its own port, and
answers that device's /sys/info, /sys/port, /sys/host, /sys/prefix and /sys/rotation the way
serialosc-device does (serialosc's osc/sys_methods.c; the device is serialosc_device.py, which
the face page's virtual grid and arc use too). Prints every LED and ring message it gets, one line
each. Commands on stdin send to whoever claimed it last (/sys/port):

  key X Y S        a grid key (S 1 down, 0 up)
  enc N D          an arc encoder delta
  enckey N S       an arc encoder press
  quit

An arc is --type "monome arc 4" --size 0 0 (serialosc reports 0 0 for arcs). --list-port 12012
answers where Grey Area's own virtual devices do, so it can run beside a real serialosc. Only
for tests: it runs on this machine only and nothing else talks to it.
"""
import argparse
import os
import select
import socket
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from serialosc_device import Device, osc_msg, parse  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--id", default="m0000001")
    ap.add_argument("--type", default="monome 128")
    ap.add_argument("--size", nargs=2, type=int, default=[16, 8])
    ap.add_argument("--prefix", default="/monome")
    ap.add_argument("--list-port", type=int, default=12002)
    a = ap.parse_args()

    def on_msg(rest, args):
        if rest == "grid/led/level/map":
            print(f"level map x={args[0]} y={args[1]} sum={sum(args[2:])} max={max(args[2:])}", flush=True)
        elif rest == "ring/map":
            print(f"ring map n={args[0]} sum={sum(args[1:])}", flush=True)
        elif rest.startswith("/"):
            print(f"other {rest} {args}", flush=True)
        else:
            print(f"{rest} {args}", flush=True)

    def on_sys(addr, args):
        if addr == "/sys/info":
            print(f"info asked by {args[0] if args else dev.host}:{args[1] if len(args) > 1 else dev.port}", flush=True)
        elif addr == "/sys/port":
            print(f"claimed by port {args[0]}", flush=True)
        elif addr == "/sys/prefix":
            print(f"prefix set to {args[0]}", flush=True)
        elif addr == "/sys/rotation":
            print(f"rotation {args[0]}", flush=True)

    server = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    server.bind(("127.0.0.1", a.list_port))
    dev = Device(a.id, a.type, a.size[0], a.size[1], a.prefix, on_msg=on_msg, on_sys=on_sys)
    print(f"fake serialosc: {a.type} {a.id} on port {dev.dev_port}", flush=True)

    while True:
        ready, _, _ = select.select([server, dev.sock, sys.stdin], [], [])
        if server in ready:
            data, _ = server.recvfrom(2048)
            addr, args = parse(data)
            if addr == "/serialosc/list" and len(args) == 2:
                server.sendto(osc_msg("/serialosc/device", a.id, a.type, dev.dev_port), (args[0], args[1]))
        if dev.sock in ready:
            dev.recv()
        if sys.stdin in ready:
            line = sys.stdin.readline()
            if not line:
                return 0
            parts = line.split()
            if parts[:1] == ["key"] and len(parts) == 4:
                dev.key(*map(int, parts[1:]))
            elif parts[:1] == ["enc"] and len(parts) == 3:
                dev.enc(*map(int, parts[1:]))
            elif parts[:1] == ["enckey"] and len(parts) == 3:
                dev.enc_key(*map(int, parts[1:]))
            elif parts[:1] == ["quit"]:
                return 0


if __name__ == "__main__":
    sys.exit(main())

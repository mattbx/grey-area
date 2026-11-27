#!/usr/bin/env python3
"""Show the controllers this Mac sees, what norns sees of them, and who holds each port.

  devices.py [--no-norns]

grey-area/run devices runs it, with Grey Area running or not. Three parts:

  this Mac     USB devices (from ioreg) and USB serial ports (/dev/cu.usb*), with the
               programs that have each port open (lsof, on its cu.* or tty.* node). A grid
               or arc is a serial port.
  serialosc    whether it is running, and the grids and arcs it offers (it answers OSC
               /serialosc/list on port 12002).
  norns        what matron made of them: midi.devices and the 16 MIDI ports, grid and arc
               devices and their 4 ports each, asked over matron's REPL (port 5555).

libmonome opens a grid's serial port without locking it, and serialosc and matron both use
libmonome, so both could have the same grid open at once and each read part of what it sends.
So when serialosc offers a grid, matron goes through serialosc instead of opening the port
(platform/monome_shim.h); the warning at the end fires if a port is open in both anyway
(GA_SERIALOSC=off does that on purpose).

Read only: it changes nothing in norns or on the Mac.
"""
import argparse
import glob
import os
import plistlib
import socket
import struct
import subprocess
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "phase0"))
from parity import WebSocket  # noqa: E402

REPL_PORT = int(os.environ.get("GA_WS_PORT", "5555"))
SERIALOSC_PORT = 12002
MAC = sys.platform == "darwin"

# one line per thing, so the output survives being pasted into a chat
NORNS_LUA = r"""
local function q(s) return '"'..tostring(s)..'"' end
local o = {}
local function p(s) o[#o+1] = 'ga-dev '..s end
local ids = {}
for id in pairs(midi.devices) do ids[#ids+1] = id end
table.sort(ids)
for _, id in ipairs(ids) do local d = midi.devices[id]
  p('midi device '..id..' '..q(d.name)..' on port '..tostring(d.port)) end
for i = 1, 16 do local v = midi.vports[i]
  if v.name ~= 'none' then p('midi port '..i..' '..q(v.name)..(v.connected and ' connected' or ' not connected')) end end
for id, d in pairs(grid.devices) do
  p('grid device '..id..' '..q(d.name)..' '..d.cols..'x'..d.rows..' on port '..tostring(d.port)) end
for i = 1, 4 do local v = grid.vports[i]
  if v.name ~= 'none' then p('grid port '..i..' '..q(v.name)..(v.device and ' connected' or ' not connected')) end end
for id, d in pairs(arc.devices) do
  p('arc device '..id..' '..q(d.name)..' on port '..tostring(d.port)) end
for i = 1, 4 do local v = arc.vports[i]
  if v.name ~= 'none' then p('arc port '..i..' '..q(v.name)..(v.device and ' connected' or ' not connected')) end end
print(table.concat(o, '\n')) print('ga-dev-end')
"""


def run(cmd):
    try:
        return subprocess.run(cmd, capture_output=True, text=False, timeout=10).stdout
    except (OSError, subprocess.TimeoutExpired):
        return b""


# ---- this Mac ----

def usb_devices():
    """(vendor, product, serial, ids) for every USB device ioreg lists; None off macOS, and
    "error" if ioreg gave nothing readable (so that isn't mistaken for "nothing plugged in").
    Asks for IOUSBHostDevice objects in the service plane: the old IOUSB plane can be empty on
    Apple silicon. Falls back to that plane if the class finds nothing."""
    if not MAC:
        return None
    roots = []
    for cmd in (["ioreg", "-a", "-r", "-c", "IOUSBHostDevice", "-l", "-w0"],
                ["ioreg", "-a", "-p", "IOUSB", "-l", "-w0"]):
        raw = run(cmd)
        if not raw.strip():
            continue
        try:
            roots.append(plistlib.loads(raw))
        except Exception:
            continue
        break
    if not roots:
        return "error"
    out = []

    def first(d, *keys):
        for k in keys:
            v = d.get(k)
            if isinstance(v, (str, int)) and v != "":
                return v
        return None

    def walk(node):
        if isinstance(node, dict):
            product = first(node, "USB Product Name", "kUSBProductString")
            vendor = first(node, "USB Vendor Name", "kUSBVendorString")
            if product is not None or vendor is not None:
                vid, pid = node.get("idVendor"), node.get("idProduct")
                ids = f"{vid:04x}:{pid:04x}" if isinstance(vid, int) and isinstance(pid, int) else "?"
                serial = first(node, "USB Serial Number", "kUSBSerialNumberString") or ""
                entry = (str(vendor or "?"), str(product or "?"), str(serial), ids)
                if entry not in out:
                    out.append(entry)
            for child in node.get("IORegistryEntryChildren", []):
                walk(child)
        elif isinstance(node, list):
            for n in node:
                walk(n)

    for root in roots:
        walk(root)
    return out


def serial_ports():
    pats = ["/dev/cu.usb*"] if MAC else ["/dev/ttyACM*", "/dev/ttyUSB*"]
    return sorted(p for pat in pats for p in glob.glob(pat))


def holders(path):
    """[(pid, command)] of processes with path open, from lsof."""
    out = run(["lsof", "-F", "pc", path]).decode(errors="replace")
    res, pid = [], None
    for line in out.splitlines():
        if line.startswith("p"):
            pid = line[1:]
        elif line.startswith("c") and pid is not None:
            res.append((pid, line[1:]))
    return res


# ---- serialosc ----

def osc_str(s):
    b = s.encode() + b"\0"
    return b + b"\0" * (-len(b) % 4)


def osc_msg(addr, *args):
    tags = "," + "".join("i" if isinstance(a, int) else "s" for a in args)
    body = b"".join(struct.pack(">i", a) if isinstance(a, int) else osc_str(a) for a in args)
    return osc_str(addr) + osc_str(tags) + body


def osc_parse(data):
    def read_str(i):
        j = data.index(b"\0", i)
        # an OSC string is NUL-terminated, then padded to a multiple of 4 bytes
        return data[i:j].decode(errors="replace"), i + ((j - i) // 4 + 1) * 4

    try:
        addr, i = read_str(0)
        tags, i = read_str(i)
        args = []
        for t in tags[1:]:
            if t == "i":
                args.append(struct.unpack(">i", data[i:i + 4])[0])
                i += 4
            elif t == "s":
                s, i = read_str(i)
                args.append(s)
            else:
                break
        return addr, args
    except (ValueError, struct.error):
        return None, []


def serialosc_processes():
    out = run(["pgrep", "-l", "serialosc"]).decode(errors="replace")
    return out.splitlines()


def serialosc_jobs():
    """launchd labels that look like serialosc (the monome installer runs it as a user agent,
    restarted whenever it quits, so killing it is not enough). macOS only."""
    if not MAC:
        return []
    out = run(["launchctl", "list"]).decode(errors="replace")
    return [line.split()[-1] for line in out.splitlines()[1:] if "serialosc" in line.lower()]


def serialosc_list():
    """[(id, type, port)] from /serialosc/list, or None if nothing answered."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.bind(("127.0.0.1", 0))
        s.settimeout(0.3)
        s.sendto(osc_msg("/serialosc/list", "127.0.0.1", s.getsockname()[1]), ("127.0.0.1", SERIALOSC_PORT))
        found, answered, end = [], False, time.time() + 1.0
        while time.time() < end:
            try:
                data, _ = s.recvfrom(1024)
            except socket.timeout:
                if answered:
                    break
                continue
            except OSError:
                return None
            addr, args = osc_parse(data)
            if addr == "/serialosc/device" and len(args) == 3:
                answered = True
                found.append(tuple(args))
        return found if answered else None
    finally:
        s.close()


# ---- norns ----

def norns_view():
    try:
        ws = WebSocket("127.0.0.1", REPL_PORT, timeout=2.0)
    except OSError:
        return None
    ws.recv_all(quiet=0.2, limit=1.0)
    ws.send(" ".join(line.strip() for line in NORNS_LUA.strip().splitlines()) + "\n")
    out, end = "", time.time() + 5
    while time.time() < end and "ga-dev-end" not in out:
        try:
            out += ws.recv_all(quiet=0.2, limit=1.0)
        except (OSError, ConnectionError):
            break
    lines = [ln[len("ga-dev "):] for ln in out.splitlines() if ln.startswith("ga-dev ")]
    return lines if "ga-dev-end" in out else ["(matron answered, but not in time; is a script busy?)"]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--no-norns", action="store_true", help="skip asking matron")
    a = ap.parse_args()
    warnings = []

    print("this Mac" if MAC else "this computer")
    usb = usb_devices()
    if usb is None:
        print("  USB devices: (ioreg is macOS only)")
    elif usb == "error":
        print("  USB devices: ioreg gave nothing readable (please paste: ioreg -r -c IOUSBHostDevice | head -40)")
    elif not usb:
        print("  USB devices: none found")
    else:
        for vendor, product, serial, ids in usb:
            mark = "  <- monome" if vendor.lower().startswith("monome") else ""
            print(f"  USB  {vendor} / {product}" + (f"  serial {serial}" if serial else "") + f"  [{ids}]{mark}")
    ports = serial_ports()
    if not ports:
        print("  serial ports: none (a grid or arc shows up here as /dev/cu.usb...)")
    for port in ports:
        # a Mac serial device has two nodes, cu.* and tty.*. matron opens cu; serialosc-device
        # never showed on cu on the test Mac (2026-11-24), so look at tty too
        held = holders(port)
        tty = port.replace("/dev/cu.", "/dev/tty.", 1)
        if tty != port and os.path.exists(tty):
            held += [(p, c) for p, c in holders(tty) if (p, c) not in held]
        who = ", ".join(f"{c} ({p})" for p, c in held) if held else "nobody"
        print(f"  port {port}  open by: {who}")
        names = [c.lower() for _, c in held]
        if any(n.startswith("serialosc") for n in names) and any(n.startswith("matron") for n in names):
            warnings.append(f"{port} is open in both serialosc and matron: each gets part of what the "
                            "device sends, so presses are likely to go missing. Unless you set GA_SERIALOSC=off, "
                            "restart Grey Area; if it stays, quit serialosc (its launchd command is listed above).")

    print("serialosc")
    procs = serialosc_processes()
    print("  running: " + ("; ".join(procs) if procs else "no"))
    devs = serialosc_list()
    if devs:
        for dev_id, dev_type, port in devs:
            print(f"  offers {dev_type} {dev_id} on OSC port {port}  (Grey Area reaches it through serialosc)")
    elif procs:
        print("  offers: nothing (it answers only when a grid or arc is plugged in)")
    for label in serialosc_jobs():
        print(f"  launchd job: {label}")
        print(f"    stop until next login: launchctl bootout gui/$(id -u)/{label}")
        print(f"    or, if Homebrew installed it: brew services stop serialosc")
    if procs or devs:
        print("  sharing: a grid answers the app that claimed it last. Grey Area claims it when the grid")
        print("  appears; after another app takes it, unplug and replug it to bring it back.")

    if not a.no_norns:
        print("norns")
        view = norns_view()
        if view is None:
            print(f"  Grey Area isn't running (nothing on port {REPL_PORT})")
        elif not view:
            print("  no MIDI devices, grids or arcs")
        else:
            for line in view:
                print("  " + line)

    for w in warnings:
        print("WARNING: " + w)
    return 0


if __name__ == "__main__":
    sys.exit(main())

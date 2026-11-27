"""One monome grid or arc speaking serialosc's device protocol over UDP (Grey Area, not monome's code).

Used by the face page's virtual grid and arc (face-server.py) and by fake-serialosc.py. It answers
what serialosc-device answers (serialosc's osc/sys_methods.c): /sys/info, /sys/port,
/sys/host, /sys/prefix and /sys/rotation, keeps a grid's LEDs as levels 0-15, and sends keys
and encoder moves to whoever claimed it last (/sys/port), as serialosc does.

The LEDs are kept the way the app sees them: after /sys/rotation 90 or 270 a 16x8 grid reports
8x16 and its LEDs and keys are 8 wide and 16 tall, as if the grid were turned on the desk. A
virtual grid has no fixed way up, so it is simply drawn that way round.

Grid LED messages handled (serialosc's grid set, levels and on/off): led/level/map,
led/level/set, led/level/all, led/level/row, led/level/col, led/set, led/all, led/map,
led/row, led/col, led/intensity. matron sends only level/map and intensity.

An arc keeps 64 LEDs per ring, levels 0-15, LED 0 at the top and counting clockwise (serialosc's
ring set: ring/set, ring/all, ring/map, ring/range, plus ring/intensity, which matron sends).
Rings past the arc's own (ring 2 and 3 on an arc 2) are ignored, as on the hardware.
"""
import socket
import struct
import threading


def osc_str(s):
    b = s.encode() + b"\0"
    return b + b"\0" * (-len(b) % 4)


def osc_msg(addr, *args):
    """an OSC message with int, float and string arguments"""
    tags, data = ",", b""
    for a in args:
        if isinstance(a, bool) or isinstance(a, int):
            tags, data = tags + "i", data + struct.pack(">i", int(a))
        elif isinstance(a, float):
            tags, data = tags + "f", data + struct.pack(">f", a)
        else:
            tags, data = tags + "s", data + osc_str(str(a))
    return osc_str(addr) + osc_str(tags) + data


def parse(data):
    """(address, [args]) for the i, s and f types serialosc uses, or (None, []) if garbled."""
    def read_str(i):
        j = data.index(b"\0", i)
        return data[i:j].decode(errors="replace"), i + ((j - i) // 4 + 1) * 4
    try:
        addr, i = read_str(0)
        tags, i = read_str(i)
        args = []
        for t in tags[1:]:
            if t == "i":
                args.append(struct.unpack(">i", data[i:i + 4])[0])
                i += 4
            elif t == "f":
                args.append(struct.unpack(">f", data[i:i + 4])[0])
                i += 4
            elif t == "s":
                s, i = read_str(i)
                args.append(s)
        return addr, args
    except (ValueError, struct.error):
        return None, []


class Device:
    """A grid (cols x rows) or an arc (0 x 0, as serialosc reports arcs, with rings
    encoders) on its own UDP port.

    on_led() is called (on the caller's thread of handle()) after any LED change;
    on_msg(rest, args) after any message under the prefix, for logging.
    """

    def __init__(self, dev_id, dev_type, cols, rows, prefix="/monome", on_led=None, on_msg=None, on_sys=None,
                 rings=0):
        self.id, self.type = dev_id, dev_type
        self.cols0, self.rows0 = cols, rows
        self.host, self.port, self.prefix, self.rotation = "127.0.0.1", 8000, prefix, 0
        self.intensity = 15
        self.claimed = False  # some app has sent /sys/port since this device appeared
        self.on_led, self.on_msg, self.on_sys = on_led, on_msg, on_sys
        self.lock = threading.Lock()
        self.rings = rings if cols == 0 else 0  # an arc's encoders; its LEDs are 64 per ring
        self.levels = [0] * (cols * rows) if cols else [0] * (64 * self.rings)
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.bind(("127.0.0.1", 0))
        self.dev_port = self.sock.getsockname()[1]

    def size(self):
        """(cols, rows) as the app sees them, after rotation"""
        if self.rotation in (90, 270):
            return self.rows0, self.cols0
        return self.cols0, self.rows0

    def snapshot(self):
        """(cols, rows, intensity, levels) under the lock"""
        with self.lock:
            cols, rows = self.size()
            return cols, rows, self.intensity, list(self.levels)

    def close(self):
        self.sock.close()

    def to_app(self, msg):
        try:
            self.sock.sendto(msg, (self.host, self.port))
        except OSError:
            pass

    def key(self, x, y, s):
        self.to_app(osc_msg(self.prefix + "/grid/key", x, y, s))

    def enc(self, n, d):
        self.to_app(osc_msg(self.prefix + "/enc/delta", n, d))

    def enc_key(self, n, s):
        self.to_app(osc_msg(self.prefix + "/enc/key", n, s))

    def recv(self):
        """read and handle one packet from the device socket"""
        try:
            data, _ = self.sock.recvfrom(8192)
        except OSError:
            return
        self.handle(data)

    def handle(self, data):
        addr, args = parse(data)
        if addr is None:
            return
        if addr.startswith("/sys/"):
            self.sys(addr, args)
        elif addr.startswith(self.prefix + "/"):
            rest = addr[len(self.prefix) + 1:]
            if rest.startswith("grid/led/") and self.cols0 > 0:
                self.grid_led(rest[len("grid/led/"):], args)
            elif rest.startswith("ring/") and self.rings > 0:
                self.ring_led(rest[len("ring/"):], args)
            if self.on_msg:
                self.on_msg(rest, args)
        elif self.on_msg:
            self.on_msg(addr, args)

    def sys(self, addr, args):
        if addr == "/sys/info":
            if len(args) == 2:
                dst = (str(args[0]), int(args[1]))
            elif len(args) == 1:
                dst = ("127.0.0.1", int(args[0]))
            else:
                dst = (self.host, self.port)
            cols, rows = self.size()
            for m in (osc_msg("/sys/id", self.id), osc_msg("/sys/size", cols, rows),
                      osc_msg("/sys/host", self.host), osc_msg("/sys/port", self.port),
                      osc_msg("/sys/prefix", self.prefix), osc_msg("/sys/rotation", self.rotation)):
                try:
                    self.sock.sendto(m, dst)
                except OSError:
                    pass
        elif addr == "/sys/port" and args:
            self.port, self.claimed = int(args[0]), True
        elif addr == "/sys/host" and args:
            self.host = str(args[0])
        elif addr == "/sys/prefix" and args:
            self.prefix = str(args[0])
        elif addr == "/sys/rotation" and args:
            r = int(args[0])
            if r in (0, 90, 180, 270) and r != self.rotation and self.cols0 > 0:
                with self.lock:
                    self.rotation = r
                    self.levels = [0] * (self.cols0 * self.rows0)
                if self.on_led:
                    self.on_led()
        if self.on_sys:
            self.on_sys(addr, args)

    def grid_led(self, what, args):
        changed = False
        with self.lock:
            cols, rows = self.size()

            def put(x, y, v):
                nonlocal changed
                if 0 <= x < cols and 0 <= y < rows:
                    v = max(0, min(15, int(v)))
                    if self.levels[y * cols + x] != v:
                        self.levels[y * cols + x] = v
                        changed = True

            def ints(n):
                return len(args) >= n and all(isinstance(a, int) for a in args[:n])

            if what == "level/map" and ints(66):
                x0, y0 = args[0] // 8 * 8, args[1] // 8 * 8
                for i in range(64):
                    put(x0 + i % 8, y0 + i // 8, args[2 + i])
            elif what == "level/set" and ints(3):
                put(args[0], args[1], args[2])
            elif what == "level/all" and ints(1):
                for y in range(rows):
                    for x in range(cols):
                        put(x, y, args[0])
            elif what == "level/row" and ints(3):
                x0, y = args[0] // 8 * 8, args[1]
                for i, v in enumerate(args[2:]):
                    put(x0 + i, y, v)
            elif what == "level/col" and ints(3):
                x, y0 = args[0], args[1] // 8 * 8
                for i, v in enumerate(args[2:]):
                    put(x, y0 + i, v)
            elif what == "set" and ints(3):
                put(args[0], args[1], 15 if args[2] else 0)
            elif what == "all" and ints(1):
                for y in range(rows):
                    for x in range(cols):
                        put(x, y, 15 if args[0] else 0)
            elif what == "map" and ints(10):
                x0, y0 = args[0] // 8 * 8, args[1] // 8 * 8
                for r in range(8):
                    for c in range(8):
                        put(x0 + c, y0 + r, 15 if args[2 + r] & (1 << c) else 0)
            elif what == "row" and ints(3):
                x0, y = args[0] // 8 * 8, args[1]
                for i, bits in enumerate(args[2:]):
                    for c in range(8):
                        put(x0 + i * 8 + c, y, 15 if bits & (1 << c) else 0)
            elif what == "col" and ints(3):
                x, y0 = args[0], args[1] // 8 * 8
                for i, bits in enumerate(args[2:]):
                    for r in range(8):
                        put(x, y0 + i * 8 + r, 15 if bits & (1 << r) else 0)
            elif what == "intensity" and ints(1):
                v = max(0, min(15, args[0]))
                if v != self.intensity:
                    self.intensity, changed = v, True
        if changed and self.on_led:
            self.on_led()

    def ring_led(self, what, args):
        changed = False
        with self.lock:
            def ints(n):
                return len(args) >= n and all(isinstance(a, int) for a in args[:n])

            def put(n, x, v):
                nonlocal changed
                if 0 <= n < self.rings:
                    i = n * 64 + x % 64
                    v = max(0, min(15, int(v)))
                    if self.levels[i] != v:
                        self.levels[i] = v
                        changed = True

            if what == "set" and ints(3):
                put(args[0], args[1], args[2])
            elif what == "all" and ints(2):
                for x in range(64):
                    put(args[0], x, args[1])
            elif what == "map" and ints(65):
                for x in range(64):
                    put(args[0], x, args[1 + x])
            elif what == "range" and ints(4):
                # x1 to x2 inclusive, clockwise, wrapping past 63 back to 0 (serialosc's ring/range)
                x1, x2 = args[1] % 64, args[2] % 64
                for k in range((x2 - x1) % 64 + 1):
                    put(args[0], x1 + k, args[3])
            elif what == "intensity" and ints(1):
                v = max(0, min(15, args[0]))
                if v != self.intensity:
                    self.intensity, changed = v, True
        if changed and self.on_led:
            self.on_led()

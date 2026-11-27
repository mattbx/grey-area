#!/usr/bin/env python3
"""Analyse and compare audio runs of scenarios/audio.json (Grey Area's parity kit, phase 0).

Needs numpy (the run itself, parity.py, needs only the standard library).

  python3 audio_compare.py report runs/device/audio
  python3 audio_compare.py compare runs/device/audio runs/cloud/audio

report:  per run - engine note onsets and their jitter, softcut passes checked
         against the noise burst they play, Lua clock and metro wake-up jitter.
compare: the same sounds in two runs, each note and each softcut pass aligned
         by cross-correlation, then the difference in dB below the signal and
         how many samples are bit-identical.
"""

import argparse
import csv
import os
import struct
import sys

import numpy as np

SR = 48000
NOTE_GAP = 0.2            # scenario: notes 0.2 s apart
NOISE_AT, NOISE_LEN = 1.0, 24000   # noise burst at 1.0 s in buffer 1, 0.5 s long
PASSES = [1.0, 0.5, -1.0, 1.37]


def read_wav(path):
    """WAV PCM 16/24/32 -> float array (frames, channels), as libsndfile scales it."""
    data = open(path, "rb").read()
    assert data[:4] == b"RIFF" and data[8:12] == b"WAVE", path
    pos, fmt = 12, None
    while pos < len(data):
        cid, n = data[pos:pos + 4], struct.unpack("<I", data[pos + 4:pos + 8])[0]
        body = data[pos + 8:pos + 8 + n]
        if cid == b"fmt ":
            fmt = struct.unpack("<HHIIHH", body[:16])
        elif cid == b"data":
            break
        pos += 8 + n + (n & 1)
    tag, ch, sr, _, _, bits = fmt
    assert tag in (1, 0xFFFE) and sr == SR, (path, fmt)
    if bits == 24:
        b = np.frombuffer(body[:len(body) // 3 * 3], dtype=np.uint8).reshape(-1, 3).astype(np.int32)
        v = b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)
        v = np.where(v >= 1 << 23, v - (1 << 24), v)
        x = v / float(1 << 23)
    elif bits == 16:
        x = np.frombuffer(body, dtype="<i2") / 32768.0
    elif bits == 32:
        x = np.frombuffer(body, dtype="<i4") / float(1 << 31)
    return x.reshape(-1, ch)


def noise_burst():
    """The scenario's LCG noise, exactly as parity_audio.lua writes it."""
    x, out = 12345, np.empty(NOISE_LEN)
    for i in range(NOISE_LEN):
        x = (x * 1103515245 + 12345) % 2147483648
        out[i] = ((x >> 15) - 32768) // 2
    return out / 32768.0


def segments(x, thresh, min_gap):
    """(start, end) of runs where |x| > thresh, joined across gaps < min_gap samples."""
    idx = np.flatnonzero(np.abs(x) > thresh)
    if not len(idx):
        return []
    breaks = np.flatnonzero(np.diff(idx) > min_gap)
    starts = np.r_[idx[0], idx[breaks + 1]]
    ends = np.r_[idx[breaks], idx[-1]] + 1
    return list(zip(starts, ends))


def xcorr_lag(a, b):
    """Integer lag that best aligns b to a (b shifted by lag matches a)."""
    n = 1 << int(np.ceil(np.log2(len(a) + len(b))))
    c = np.fft.irfft(np.fft.rfft(a, n) * np.conj(np.fft.rfft(b, n)), n)
    k = int(np.argmax(c))
    return k if k < n // 2 else k - n


def db(x):
    return 20 * np.log10(x) if x > 0 else -np.inf


def diff_stats(a, b):
    """Align b to a, return (lag, residual dB re a's RMS, fraction bit-identical, max abs diff)."""
    lag = xcorr_lag(a, b)
    if lag >= 0:
        a2, b2 = a[lag:], b
    else:
        a2, b2 = a, b[-lag:]
    n = min(len(a2), len(b2))
    a2, b2 = a2[:n], b2[:n]
    d = a2 - b2
    rms = np.sqrt(np.mean(a2 ** 2))
    return lag, db(np.sqrt(np.mean(d ** 2)) / rms), float(np.mean(d == 0)), float(np.max(np.abs(d)))


def stats_ms(v):
    v = np.asarray(v) * 1000
    return (f"mean {v.mean():8.3f}  sd {v.std():6.3f}  min {v.min():8.3f}  "
            f"p50 {np.percentile(v, 50):8.3f}  p99 {np.percentile(v, 99):8.3f}  max {v.max():8.3f} ms")


# ---------------------------------------------------------------------------

def engine_notes(run):
    x = read_wav(os.path.join(run, "files", "a-engine.wav"))
    left = x[:, 0]
    peak = np.max(np.abs(left))
    segs = segments(left, 0.02 * peak, int(0.05 * SR))
    return left, [s for s, _ in segs], peak, x


def report(args):
    run = args.run
    print(f"== {run}")

    # engine
    left, onsets, peak, x = engine_notes(run)
    print(f"engine: {len(onsets)} notes found (24 played), peak {db(peak):.2f} dBFS, "
          f"L-R max diff {np.max(np.abs(x[:, 0] - x[:, 1])):.2e}")
    if len(onsets) > 1:
        ioi = np.diff(onsets) / SR
        print("  onset intervals (want 200 ms):  " + stats_ms(ioi))
        print("  onset phase mod 64 samples:", sorted(set(int(o) % 64 for o in onsets)))
        lua = [float(r["t"]) for r in csv.DictReader(open(os.path.join(run, "files", "a-engine.csv")))]
        lua_ioi = np.diff(lua)
        print("  Lua trigger intervals:          " + stats_ms(lua_ioi))
        if len(lua_ioi) == len(ioi):
            print("  audio minus Lua (path jitter):  " + stats_ms(ioi - lua_ioi + NOTE_GAP))
        # every note against the first: the engine should be repeatable
        first = left[onsets[0] - 256:onsets[0] + 4800]
        res = [diff_stats(first, left[o - 256:o + 4800])[1] for o in onsets[1:]]
        print(f"  each note vs note 1: residual {min(res):.1f} to {max(res):.1f} dB")

    # softcut
    x = read_wav(os.path.join(run, "files", "b-softcut.wav"))
    left = x[:, 0]
    segs = segments(left, 1e-4, int(0.1 * SR))
    ref = noise_burst()
    print(f"softcut: {len(segs)} passes found (4 played)")
    for (s, e), rate in zip(segs, PASSES):
        seg = left[s:e]
        line = f"  rate {rate:5.2f}: {e - s:6d} samples (want {NOISE_LEN / abs(rate):8.1f})"
        if rate == 1.0 or rate == -1.0:
            r = ref if rate > 0 else ref[::-1]
            lag = xcorr_lag(np.r_[np.zeros(64), seg, np.zeros(64)], r)
            a = np.r_[np.zeros(64), seg, np.zeros(64)][lag:lag + NOISE_LEN]
            g = float(np.dot(a, r) / np.dot(r, r))
            line += f", gain {g:.6f} ({db(g):.3f} dB), residual after gain {db(np.sqrt(np.mean((a - g * r) ** 2)) / np.sqrt(np.mean(a ** 2))):.1f} dB"
        print(line)

    # timing
    rows = list(csv.DictReader(open(os.path.join(run, "files", "c-timing.csv"))))
    for kind in ("clock", "metro"):
        t = np.array([float(r["t"]) for r in rows if r["kind"] == kind])
        print(f"{kind} 10 ms ({len(t)}): " + stats_ms(np.diff(t)))


def compare(args):
    a, b = args.a, args.b
    print(f"== {a}\n   vs {b}")
    la, oa, _, _ = engine_notes(a)
    lb, ob, _, _ = engine_notes(b)
    res = []
    for i, (p, q) in enumerate(zip(oa, ob)):
        res.append(diff_stats(la[p - 256:p + 4800], lb[q - 256:q + 4800]))
    if res:
        r = [x[1] for x in res]
        same = [x[2] for x in res]
        print(f"engine notes ({len(res)}): residual {min(r):.1f} to {max(r):.1f} dB, "
              f"bit-identical samples {100 * min(same):.1f}-{100 * max(same):.1f} %")
    xa = read_wav(os.path.join(a, "files", "b-softcut.wav"))[:, 0]
    xb = read_wav(os.path.join(b, "files", "b-softcut.wav"))[:, 0]
    sa = segments(xa, 1e-4, int(0.1 * SR))
    sb = segments(xb, 1e-4, int(0.1 * SR))
    worst = 0
    for rate, (s1, e1), (s2, e2) in zip(PASSES, sa, sb):
        pad = np.zeros(256)
        lag, r, same, mx = diff_stats(np.r_[pad, xa[s1:e1], pad], np.r_[pad, xb[s2:e2], pad])
        worst = max(worst, mx)
        print(f"softcut rate {rate:5.2f}: lengths {e1 - s1}/{e2 - s2}, residual {r:.1f} dB, "
              f"bit-identical {100 * same:.2f} %, max diff {mx:.2e} ({mx * (1 << 23):.0f} LSB of 24-bit)")
    sys.exit(0)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("report")
    r.add_argument("run")
    c = sub.add_parser("compare")
    c.add_argument("a")
    c.add_argument("b")
    args = p.parse_args()
    {"report": report, "compare": compare}[args.cmd](args)


if __name__ == "__main__":
    main()

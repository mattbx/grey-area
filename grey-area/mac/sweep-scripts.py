#!/usr/bin/env python3
"""Load every installed norns script in turn and list the ones that fail, with the error.

  sweep-scripts.py WORK_DIR RUN_SCRIPT [NAME ...]

run-norns-mac.sh "" sweep runs it with Grey Area running. NAME limits it to those script
folders (code/NAME). For each script it loads it through matron's REPL, waits for its engine,
then lets it run a moment, and collects what matron and sclang reported meanwhile:

  ok              loaded, engine reported back, no errors
  lua error       a Lua error while loading or in init (the first one is shown)
  engine hung     the engine never reported back (often a missing UGen class, shown); norns
                  then refuses every later engine, so the sweep restarts Grey Area (without
                  saving) before going on
  sclang error    the engine loaded, but sclang reported an error meanwhile: worth a look,
                  though a first note played while the engine was still switching can do it
  missing engine  the script asks for an engine that sclang doesn't have

At the end it loads the script that was running before, and writes the report to
<work dir>/logs/sweep.txt too. A script that needs a grid, arc or MIDI device usually still
loads; the sweep says nothing about how a script sounds.
"""
import os
import re
import subprocess
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "phase0"))
from parity import WebSocket  # noqa: E402

URL_HOST, URL_PORT = "127.0.0.1", int(os.environ.get("GA_WS_PORT", "5555"))
ENGINE_WAIT = float(os.environ.get("GA_SWEEP_ENGINE_WAIT", "25"))  # s for an engine to load
SETTLE = float(os.environ.get("GA_SWEEP_SETTLE", "2"))              # s of running after init
LUA_ERROR = re.compile(r"^lua: .*|^### SCRIPT ERROR.*\n.*|.*attempt to .*", re.M)
SC_ERROR = re.compile(r"ERROR: .*|Execution warning: Class '.*' not found|FAILURE IN SERVER (?!/n_free).*")
MISSING = re.compile(r"missing (\S+)")


def connect():
    for _ in range(60):
        try:
            ws = WebSocket(URL_HOST, URL_PORT, timeout=2.0)
            ws.recv_all(quiet=0.3, limit=1.0)
            return ws
        except OSError:
            time.sleep(1)
    sys.exit("sweep: can't reach matron on ws://127.0.0.1:5555 (is Grey Area running?)")


def ask(ws, lua, timeout=3.0):
    """Run Lua that prints one SWEEP line; return (that line, everything else printed)."""
    ws.send(lua + "\n")
    out, end = "", time.time() + timeout
    while time.time() < end:
        out += ws.recv_all(quiet=0.2, limit=max(0.2, end - time.time()))
        m = re.search(r"^SWEEP (.*)$", out, re.M)
        if m:
            return m.group(1), out
    return None, out


def scripts(dust, only):
    code = os.path.join(dust, "code")
    found = []
    for proj in sorted(os.listdir(code)):
        if only and proj not in only:
            continue
        d = os.path.join(code, proj)
        if not os.path.isdir(d) or proj.startswith("."):
            continue
        for f in sorted(os.listdir(d)):
            if f.endswith(".lua"):
                found.append(f"{proj}/{f}")
    return found


def sclang_since(path, offset):
    try:
        with open(path, "rb") as f:
            f.seek(offset)
            return f.read().decode("utf-8", "replace")
    except OSError:
        return ""


def size(path):
    try:
        return os.path.getsize(path)
    except OSError:
        return 0


def main():
    if len(sys.argv) < 3:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    we, run = sys.argv[1], sys.argv[2]
    only = set(sys.argv[3:])
    dust = os.path.join(we, "dust")
    sclang_log = os.path.join(we, "logs", "sclang.log")
    todo = scripts(dust, only)
    if not todo:
        print("sweep: no scripts found in " + os.path.join(dust, "code"))
        return 1

    ws = connect()
    before, _ = ask(ws, "print('SWEEP '..tostring(norns.state.script or ''))")
    # an engine still loading from before (the script resumed at boot, say) blocks every load
    # the sweep makes; wait for it, and if it never finishes, restart without saving
    end = time.time() + ENGINE_WAIT
    while True:
        line, _ = ask(ws, "print('SWEEP '..tostring(engine.is_loading))")
        if line == "false":
            break
        if time.time() > end:
            print("the engine loaded before the sweep never reported back; restarting Grey Area ...",
                  flush=True)
            subprocess.run(["bash", run, we, "restart-nosave"], stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL)
            ws = connect()
            end = time.time() + ENGINE_WAIT
        time.sleep(0.5)
    results = []
    for n, script in enumerate(todo, 1):
        print(f"[{n}/{len(todo)}] {script} ... ", end="", flush=True)
        sc_off = size(sclang_log)
        ws.send(f"norns.script.load('code/{script}')\n")
        out, status, engine = "", "ok", ""
        end = time.time() + ENGINE_WAIT
        while True:
            line, got = ask(ws, "print('SWEEP '..tostring(engine.is_loading)..' '..tostring(engine.name))")
            out += got
            if line:
                loading, engine = line.split(" ", 1)
                if loading == "false":
                    break
            if time.time() > end:
                status = "engine hung"
                break
            time.sleep(0.5)
        time.sleep(SETTLE)
        out += ws.recv_all(quiet=0.3, limit=1.0)
        sc = sclang_since(sclang_log, sc_off)
        lua_errs = [e for e in LUA_ERROR.findall(out) if "SWEEP" not in e]
        sc_errs = SC_ERROR.findall(sc)
        missing = MISSING.search(out)
        if status != "engine hung":
            if missing:
                status = "missing engine"
            elif sc_errs:
                status = "sclang error"
            elif lua_errs:
                status = "lua error"
        lua_errs.sort(key=lambda e: not e.startswith(("lua:", "###")))
        detail = (sc_errs or lua_errs or [""])[0].strip().replace("\n", " - ")
        if status == "missing engine":
            detail = missing.group(0)
        if status == "engine hung" and sc_errs:
            detail = sc_errs[0].strip()
        results.append((script, engine, status, detail))
        print(status + (f": {detail}" if detail else ""), flush=True)
        if status == "engine hung":
            print("    restarting Grey Area so the next engine can load ...", flush=True)
            subprocess.run(["bash", run, we, "restart-nosave"], stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL)
            ws = connect()

    if before:
        ws.send(f"norns.script.load('{before}')\n")
        ws.recv_all(quiet=0.5, limit=3.0)

    bad = [r for r in results if r[2] != "ok"]
    lines = [f"Grey Area script sweep, {time.strftime('%Y-%m-%d %H:%M')}: "
             f"{len(results) - len(bad)} of {len(results)} ok", ""]
    width = max(len(r[0]) for r in results)
    for script, engine, status, detail in results:
        lines.append(f"{script:<{width}}  {status:<14}  {engine:<14}  {detail}")
    report = "\n".join(lines) + "\n"
    print("\n" + report, end="")
    with open(os.path.join(we, "logs", "sweep.txt"), "w") as f:
        f.write(report)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())

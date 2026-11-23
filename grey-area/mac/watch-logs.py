#!/usr/bin/env python3
"""Follow all of Grey Area's logs at once, in one terminal, errors in red.

  watch-logs.py LOGS_DIR [--errors] [--all]

run-norns-mac.sh "" logs runs it on <work dir>/logs. Each line is labelled with the log it
came from (matron, sclang, crone, jack, maiden, face, lifecycle). Lines that look like
errors are red and warnings yellow; --errors shows only those. It starts at the end of each
log (--all starts at the top) and keeps following across restarts: a log that is started
afresh is announced with a "new run" line.
"""
import os
import re
import sys
import time

NAMES = ["lifecycle", "jack", "crone", "sclang", "matron", "face", "maiden"]
ERROR = re.compile(
    r"^lua: |SCRIPT ERROR|stack traceback|\bERROR\b|error:|not found|not understood|"
    r"Segmentation|Abort|Terminated|failed|FAILURE|cannot|can't|couldn't|exited, status|"
    r"Exception|panic", re.I)
WARNING = re.compile(r"\bwarn(ing)?\b|refused|xrun|timeout|timed out|didn't", re.I)
# JACK's dropout reports say "error" but are dropouts, not failures: shown as warnings
DROPOUT = re.compile(r"XRun|ProcessGraphAsyncMaster: Process error")
# noise every boot prints, so it doesn't look like an error
QUIET = re.compile(r"^\s*$|nmcli: command not found|error loading keyboard layout")
COLOUR = sys.stdout.isatty()


def paint(code, text):
    return f"\033[{code}m{text}\033[0m" if COLOUR else text


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    logs = args[0]
    only_errors = "--errors" in sys.argv
    from_top = "--all" in sys.argv
    width = max(len(n) for n in NAMES)
    pos = {}       # name -> (inode, offset)
    partial = {}   # name -> unfinished last line
    print(paint("2", f"following {logs} (ctrl-c to stop)"), flush=True)
    while True:
        for name in NAMES:
            path = os.path.join(logs, name + ".log")
            try:
                st = os.stat(path)
            except OSError:
                continue
            inode, size = st.st_ino, st.st_size
            if name not in pos:
                pos[name] = (inode, 0 if from_top else size)
            old_inode, offset = pos[name]
            if inode != old_inode or size < offset:
                print(paint("2", f"{name:>{width}} | --- new run ---"), flush=True)
                offset, partial[name] = 0, ""
            if size == offset:
                pos[name] = (inode, offset)
                continue
            with open(path, "rb") as f:
                f.seek(offset)
                data = f.read(size - offset)
            pos[name] = (inode, size)
            text = partial.get(name, "") + data.decode("utf-8", "replace")
            lines = text.split("\n")
            partial[name] = lines.pop()
            for line in lines:
                line = line.rstrip("\r")
                if QUIET.search(line):
                    continue
                if DROPOUT.search(line):
                    out = paint("33", line)
                elif ERROR.search(line):
                    out = paint("31", line)
                elif WARNING.search(line):
                    out = paint("33", line)
                elif only_errors:
                    continue
                else:
                    out = line
                print(f"{paint('2', f'{name:>{width}} |')} {out}", flush=True)
        time.sleep(0.2)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(0)

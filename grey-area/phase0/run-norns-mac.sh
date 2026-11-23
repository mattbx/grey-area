#!/bin/bash
# Mac version of run-norns.sh: boots the built norns headless on macOS. jackd (dummy driver,
# 48 kHz, 128 frames like the device, so the real audio device is never opened), crone, then
# matron inside ws-wrapper on port 5555 as on the device, but bound to localhost only.
# No Xvfb, no SDL window, no sclang (SuperCollider engines are not part of this run yet).
#
# Usage: [NORNS_BUILD=build-mac] run-norns-mac.sh [work dir]   start
#        run-norns-mac.sh [work dir] stop                       stop everything it started
# The work dir (default ~/Github/audio-apps/grey-area-deps/we) becomes HOME, with dust/ and a
# link norns -> this clone. Logs go to <work dir>/logs.
# Libraries: matron finds our Cairo, FreeType and fontconfig through its rpath; FONTCONFIG_FILE
# points fontconfig at the config installed in the deps prefix (GA_PREFIX).
set -u
N=$(cd "$(dirname "$0")/../.." && pwd)                   # this clone
WE=${1:-$HOME/Github/audio-apps/grey-area-deps/we}
CMD=${2:-start}
B=${NORNS_BUILD:-build-mac}
P=${GA_PREFIX:-$HOME/Github/audio-apps/grey-area-deps/prefix}

stop() {
  if [ -f "$WE/pids" ]; then
    while read -r pid; do kill "$pid" 2>/dev/null; done < "$WE/pids"
    sleep 1
    while read -r pid; do kill -9 "$pid" 2>/dev/null; done < "$WE/pids"
    rm -f "$WE/pids"
  fi
  # matron is a child of ws-wrapper; make sure neither is left behind
  pkill -f "$WE/norns/$B/ws-wrapper/ws-wrapper" 2>/dev/null
  pkill -f "$WE/norns/$B/matron/matron" 2>/dev/null
  return 0
}
[ "$CMD" = stop ] && { stop; exit 0; }

mkdir -p "$WE/dust/code" "$WE/dust/audio" "$WE/dust/data" "$WE/logs"
ln -sfn "$N" "$WE/norns"
# headless: the default matronrc adds the device's GPIO keys and encoders, which the portable
# build doesn't have, and the desktop one adds screen:sdl. Screenshots read matron's own
# Cairo surface, so no screen io is needed.
printf -- "-- Grey Area headless boot (run-norns-mac.sh): no screen or input io\n" > "$WE/matronrc.lua"
export HOME="$WE" FONTCONFIG_FILE="$P/etc/fonts/fonts.conf"
# norns' Lua shells out to GNU find (-printf) and uniq (--all-repeated), which macOS's BSD
# versions reject: put Homebrew's GNU findutils and coreutils first on PATH (brew install
# findutils coreutils). Only these two gnubin dirs, so everything else stays as it was.
for g in findutils coreutils; do
  d="$(brew --prefix)/opt/$g/libexec/gnubin"
  if [ -d "$d" ]; then PATH="$d:$PATH"; else echo "run-norns-mac.sh: missing $g (brew install $g)" >&2; fi
done
export PATH
rm -f "$WE/pids"

jackd -d dummy -r 48000 -p 128 > "$WE/logs/jack.log" 2>&1 &
echo $! >> "$WE/pids"
sleep 2
"$WE/norns/$B/crone/crone" > "$WE/logs/crone.log" 2>&1 &
echo $! >> "$WE/pids"
sleep 1
# macOS has no setsid; nohup and a closed stdin are enough to detach it from this shell
# the REPL runs any Lua it is sent, so listen on this Mac only (the device uses ws://*:5555);
# GA_WS_URL overrides it
cd "$WE" && nohup "$WE/norns/$B/ws-wrapper/ws-wrapper" "${GA_WS_URL:-ws://127.0.0.1:5555}" "$WE/norns/$B/matron/matron" \
  > "$WE/logs/matron.log" 2>&1 < /dev/null &
echo $! >> "$WE/pids"
sleep "${GA_BOOT_WAIT:-8}"
tail -5 "$WE/logs/matron.log"

#!/bin/bash
# Mac version of run-norns.sh: boots the built norns on macOS. jackd (CoreAudio, or the dummy
# driver with GA_AUDIO=dummy; 48 kHz, 128 frames like the device), crone, then
# sclang (which boots scsynth on JACK) if SuperCollider is installed in the deps prefix, then
# matron inside ws-wrapper on port 5555 as on the device, but bound to localhost only.
# No Xvfb, no SDL window: the face window (grey-area/face) is served on http://127.0.0.1:5557
# and talks to matron on ws://127.0.0.1:5556 (GA_FACE_PORT moves the page, GA_FACE_PORT=none
# skips it).
#
# Usage: [NORNS_BUILD=build-mac] run-norns-mac.sh [work dir]   start
#        run-norns-mac.sh [work dir] stop                       stop everything it started
# The work dir (default ~/Github/audio-apps/grey-area-deps/we) becomes HOME, with dust/ and a
# link norns -> this clone. Logs go to <work dir>/logs.
# Libraries: matron finds our Cairo, FreeType and fontconfig through its rpath; FONTCONFIG_FILE
# points fontconfig at the config installed in the deps prefix (GA_PREFIX).
# SuperCollider: on when $GA_PREFIX/bin/sclang exists or GA_SCLANG names an sclang; GA_SCLANG=none
# turns it off. It must be a JACK build (the device runs 3.13.0 on JACK), not SuperCollider.app.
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
  # sclang starts scsynth itself; only ours, matched by the prefix path (never SuperCollider.app's)
  # (sclang runs it as .../Contents/Resources/../Resources/scsynth, hence the .*)
  pkill -f "$P/SuperCollider/SuperCollider.app/Contents/Resources/.*scsynth" 2>/dev/null
  return 0
}
[ "$CMD" = stop ] && { stop; exit 0; }

mkdir -p "$WE/dust/code" "$WE/dust/audio" "$WE/dust/data" "$WE/logs"
ln -sfn "$N" "$WE/norns"
# Grey Area's own sound check (SELECT > GREY-AREA-HELLO), copied fresh each boot; its own folder, so nothing of yours is touched
rm -rf "$WE/dust/code/grey-area-hello"
cp -R "$N/grey-area/scripts/hello" "$WE/dust/code/grey-area-hello"
# no screen or input io: the default matronrc adds the device's GPIO keys and encoders, which
# the portable build doesn't have, and the desktop one adds screen:sdl. The face window gets
# frames and sends keys through matron's face link instead, and screenshots read matron's own
# Cairo surface.
printf -- "-- Grey Area boot (run-norns-mac.sh): no screen or input io, see grey-area/face\n" > "$WE/matronrc.lua"
export HOME="$WE" FONTCONFIG_FILE="$P/etc/fonts/fonts.conf"
# norns' Lua shells out to GNU find (-printf) and uniq (--all-repeated), which macOS's BSD
# versions reject: put Homebrew's GNU findutils and coreutils first on PATH (brew install
# findutils coreutils). Only these two gnubin dirs, so everything else stays as it was.
for g in findutils coreutils; do
  d="$(brew --prefix)/opt/$g/libexec/gnubin"
  if [ -d "$d" ]; then PATH="$d:$PATH"; else echo "run-norns-mac.sh: missing $g (brew install $g)" >&2; fi
done
# Crone.sc connects scsynth to crone with jack_connect. Homebrew's jack ships only jackd, so
# jack_connect comes from jack-example-tools built into the deps prefix (appended, so it only
# supplies what's missing)
case ":$PATH:" in *":$P/bin:"*) ;; *) PATH="$PATH:$P/bin" ;; esac
# norns' Lua runs SLEEP (shutdown now), RESET and a few screens through sudo; on this Mac
# that would ask for the Mac's password and act on the Mac. grey-area/mac/bin/sudo refuses
# them instead, so it goes first
PATH="$N/grey-area/mac/bin:$PATH"
export PATH
rm -f "$WE/pids"

# audio: GA_AUDIO=mac (default) plays through the Mac's own audio with JACK's CoreAudio driver,
# output only: norns' inputs stay silent and the microphone is never opened (it picks up typing
# and touches on the Mac). GA_MIC=on opens the default input too (macOS may then ask to let
# Terminal use the microphone). GA_JACK_DEVICE names another output device (`jackd -d coreaudio
# -l` lists them; with GA_MIC=on it is used for both). GA_AUDIO=dummy is the silent dummy driver
# the parity runs use. All run 48 kHz, 128 frames, as the device does.
case "${GA_AUDIO:-mac}" in
  dummy) jackd -d dummy -r 48000 -p 128 > "$WE/logs/jack.log" 2>&1 & ;;
  mac)
    # (no arrays: macOS's bash 3.2 with set -u rejects an empty one)
    if [ "${GA_MIC:-off}" != on ]; then
      # -P alone opens playback only; "none" means the default output device
      jackd -d coreaudio -r 48000 -p 128 -P "${GA_JACK_DEVICE:-none}" > "$WE/logs/jack.log" 2>&1 &
    elif [ -n "${GA_JACK_DEVICE:-}" ]; then
      jackd -d coreaudio -r 48000 -p 128 -d "$GA_JACK_DEVICE" > "$WE/logs/jack.log" 2>&1 &
    else
      jackd -d coreaudio -r 48000 -p 128 > "$WE/logs/jack.log" 2>&1 &
    fi ;;
  *) echo "run-norns-mac.sh: GA_AUDIO is mac or dummy" >&2; exit 1 ;;
esac
echo $! >> "$WE/pids"
sleep 2
"$WE/norns/$B/crone/crone" > "$WE/logs/crone.log" 2>&1 &
echo $! >> "$WE/pids"
sleep 1

SCLANG=${GA_SCLANG:-$P/bin/sclang}
start_sclang() {
  rm -f "$WE/sclang.in"
  mkfifo "$WE/sclang.in"
  tail -f /dev/null > "$WE/sclang.in" &   # holds the fifo open, so sclang's stdin never ends
  echo $! >> "$WE/pids"
  "$SCLANG" < "$WE/sclang.in" >> "$WE/logs/sclang.log" 2>&1 &
  SCLANG_PID=$!
  echo $SCLANG_PID >> "$WE/pids"
}
if [ "$SCLANG" != none ] && [ -x "$SCLANG" ]; then
  # Platform.userExtensionDir and userConfigDir with HOME=$WE (macOS paths, not ~/.local/share)
  SCDIR="$WE/Library/Application Support/SuperCollider"
  mkdir -p "$SCDIR/Extensions"
  cp "$N/sc/norns-config.sc" "$SCDIR/Extensions/"
  : > "$WE/logs/sclang.log"
  if [ ! -f "$SCDIR/sclang_conf.yaml" ]; then
    # first boot: norns-config.sc adds ~/norns/sc/core, ~/norns/sc/engines and ~/dust as include
    # paths and stores them in sclang_conf.yaml; the classes there compile on the next start
    start_sclang
    for _ in $(seq 1 30); do [ -f "$SCDIR/sclang_conf.yaml" ] && break; sleep 1; done
    sleep 1
    kill "$SCLANG_PID" 2>/dev/null
    sleep 1
    echo "run-norns-mac.sh: first sclang boot stored the norns include paths, restarting it" >> "$WE/logs/sclang.log"
  fi
  start_sclang
  sleep "${GA_SCLANG_WAIT:-10}"
fi

# macOS has no setsid; nohup and a closed stdin are enough to detach it from this shell
# the REPL runs any Lua it is sent, so listen on this Mac only (the device uses ws://*:5555);
# GA_WS_URL overrides it
cd "$WE" && nohup "$WE/norns/$B/ws-wrapper/ws-wrapper" "${GA_WS_URL:-ws://127.0.0.1:5555}" "$WE/norns/$B/matron/matron" \
  > "$WE/logs/matron.log" 2>&1 < /dev/null &
echo $! >> "$WE/pids"

# the face window: a static page, so any local web server will do; this Mac only
FACE_PORT=${GA_FACE_PORT:-5557}
if [ "$FACE_PORT" != none ]; then
  nohup python3 -m http.server "$FACE_PORT" --bind 127.0.0.1 --directory "$N/grey-area/face" \
    > "$WE/logs/face.log" 2>&1 < /dev/null &
  FACE_PID=$!
  echo $FACE_PID >> "$WE/pids"
fi
sleep "${GA_BOOT_WAIT:-8}"
tail -5 "$WE/logs/matron.log"
if [ "$FACE_PORT" != none ]; then
  if kill -0 "$FACE_PID" 2>/dev/null; then
    echo "face window: open http://127.0.0.1:$FACE_PORT"
  else
    # most often the port is still held by an earlier run that wasn't stopped
    echo "run-norns-mac.sh: the face page server didn't start, see $WE/logs/face.log" >&2
  fi
fi

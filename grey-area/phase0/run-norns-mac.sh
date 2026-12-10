#!/bin/bash
# Mac version of run-norns.sh: boots the built norns on macOS. jackd (CoreAudio, or the dummy
# driver with GA_AUDIO=dummy; 48 kHz, 128 frames like the device), crone, then
# sclang (which boots scsynth on JACK) inside ws-wrapper on port 5556 if SuperCollider is
# installed in the deps prefix, then matron inside ws-wrapper on port 5555, both as on the
# device but bound to localhost only.
# No Xvfb, no SDL window: the face page (grey-area/face, built into grey-area/face/dist) is
# served on http://127.0.0.1:5557 and talks to matron on ws://127.0.0.1:5558 (GA_FACE_PORT moves
# the page, GA_FACE_PORT=none skips it). start and restart build the page first when dist/ is
# missing or older than its sources, which needs Node.js 22.12+ and pnpm. maiden, if built
# (grey-area/mac/build-maiden.sh), is on http://127.0.0.1:5559 (GA_MAIDEN_PORT moves it, none
# skips it).
#
# The short way to run this is grey-area/run (start, stop, restart, status, logs...), and
# grey-area/mac/setup.sh builds everything it needs.
#
# Usage: [NORNS_BUILD=build-mac] run-norns-mac.sh [work dir]   start
#        (a command alone, e.g. run-norns-mac.sh restart, uses the default work dir; so does "")
#        run-norns-mac.sh [work dir] stop       save norns' state, then stop everything it started
#        run-norns-mac.sh [work dir] restart    the same stop, then start
#        (stop-nosave and restart-nosave skip the save: SLEEP and RESET use them, see mac/bin/sudo)
#        run-norns-mac.sh [work dir] status     one line per part (JACK, crone, SuperCollider,
#                                               matron, face, maiden): running or not. Starts
#                                               nothing; exits 3 when Grey Area isn't running
#        run-norns-mac.sh [work dir] logs       follow all the logs live, errors in red
#                                               (logs --errors: only errors and warnings)
#        run-norns-mac.sh [work dir] sweep      load every installed script in turn, list what
#                                               fails (sweep NAME...: only those; Grey Area running)
#        run-norns-mac.sh [work dir] devices    the MIDI devices, grids and arcs this Mac and norns
#                                               see, and whether serialosc holds one (read only)
#        run-norns-mac.sh [work dir] midi       loopback check of the "norns virtual" MIDI port
#                                               other apps use (Grey Area running)
#        (build-face builds the face page and nothing else; setup.sh uses it)
# The work dir (default GA_WE, ~/Library/GreyArea/we: grey-area/mac/paths.sh) becomes HOME,
# with a link norns -> this clone. One with - % ( ) [ * + ? or a space in its path is run
# through a clean link to it (/Users/Shared/GreyArea/<uid>_<n>, GA_LINK_DIR), which becomes HOME
# instead; start refuses only if it can't make the link. A work dir left in grey-area-deps/we
# next to the clone by an earlier version is moved there at the next start. Logs go to
# <work dir>/logs; each start moves the last run's into <work dir>/logs/previous, so a restart
# doesn't wipe what led up to it.
# start waits up to GA_BOOT_WAIT seconds (40) for matron to report how its startup went, then
# prints a line per part as status does.
# Your files live in the user folder, ~/Documents/Grey Area (GA_USER_DIR moves it): it is
# norns' dust (code, data, audio, audio/tape), and <work dir>/dust links to it. The first start
# moves an existing <work dir>/dust there.
# Libraries: matron finds our Cairo, FreeType and fontconfig through its rpath; FONTCONFIG_FILE
# points fontconfig at the config installed in the deps prefix (GA_PREFIX, ~/Library/GreyArea/
# prefix, or an earlier grey-area-deps/prefix next to the clone).
# SuperCollider: on when $GA_PREFIX/bin/sclang exists or GA_SCLANG names an sclang; GA_SCLANG=none
# turns it off. It must be a JACK build (the device runs 3.13.0 on JACK), not SuperCollider.app.
set -u
N=$(cd "$(dirname "$0")/../.." && pwd)                   # this clone
# shellcheck disable=SC2034  # GA_CLONE is read by paths.sh
GA_CLONE=$N
. "$N/grey-area/mac/paths.sh"
. "$N/grey-area/mac/ui.sh"
ui_init
# a command on its own (run-norns-mac.sh restart) means the default work dir: without this,
# "restart" was taken as the work dir and a second copy started in ./restart
case "${1:-}" in
  start|stop|restart|stop-nosave|restart-nosave|status|logs|sweep|devices|midi|build-face) set -- "" "$@" ;;
esac
# any other bare word that isn't a folder here is a mistyped command, not a new work dir:
# "run-norns-mac.sh quit" once started a whole second home in ./quit, inside the clone. A new
# work dir is still fine when it's given as a path (./name, ~/name, /tmp/name).
case "${1:-}" in
  ""|*/*) ;;
  *) if [ ! -d "$1" ]; then
       ui_fail "No command or folder \"$1\""
       ui_note "commands: start stop restart status logs sweep devices midi"
       ui_note "a new work folder needs a path, like ./$1"
       exit 2
     fi ;;
esac
# the default work dir (norns' home) is GA_WE, which paths.sh puts in GA_HOME
WE_DEFAULT=0
[ -z "${1:-}" ] && [ -z "${GA_WE:-}" ] && WE_DEFAULT=1
[ -n "${1:-}" ] && GA_WE=$1
ga_paths
WE=$GA_WE
case "$WE" in /*) ;; *) WE="$PWD/$WE" ;; esac   # matron runs from inside it, so make it absolute
CMD=${2:-start}
B=${NORNS_BUILD:-build-mac}
P=$GA_PREFIX
U=$GA_USER_DIR
SCLANG=${GA_SCLANG:-$P/bin/sclang}
# the default sound for GA_INPUT=file (below): sc-kit's piano loop, which the SuperCollider
# playgrounds use too, if sc-kit is next to this clone; else the wave in monome's common audio
INPUT_FILE=${GA_INPUT_FILE:-$(dirname "$N")/sc-kit/audio/piano-loop.wav}
[ -n "${GA_INPUT_FILE:-}" ] || [ -f "$INPUT_FILE" ] || INPUT_FILE="$U/audio/common/waves/01.wav"

# an install from before GA_HOME kept norns' home next to the clone, in grey-area-deps/we,
# where the hyphen breaks nb. A start moves it into GA_HOME (settings, logs, the mic setting and
# SuperCollider's config come along), stopping a copy still running from it first; every other
# command works on it where it is, until then.
case "$CMD" in start|restart|restart-nosave)
  if [ "$WE_DEFAULT" = 1 ] && OLD_WE=$(ga_old_we); then
    # its pids file covers a copy whose norns processes ended but whose face page or maiden
    # didn't (they still hold the ports)
    if [ -f "$OLD_WE/pids" ] || pgrep -f "$OLD_WE/" > /dev/null 2>&1; then
      ui_note "Stopping the copy running from $OLD_WE"
      "$0" "$OLD_WE" stop > /dev/null
    fi
    mkdir -p "$(dirname "$WE")"
    if mv "$OLD_WE" "$WE"; then
      ui_ok "Moved norns' home" "$OLD_WE -> $WE"
    else
      ui_fail "Couldn't move norns' home" "$OLD_WE -> $WE"
      exit 1
    fi
  fi ;;
*)
  if [ "$WE_DEFAULT" = 1 ] && OLD_WE=$(ga_old_we); then WE=$OLD_WE; fi ;;
esac

# $WE is matron's HOME. The nb library, vendored into many scripts, builds a Lua pattern from
# it, where - % ( ) [ * + ? are magic, and norns' Lua hands paths to the shell unquoted, so a
# space splits them (paths.sh). A home with any of them (a macOS username with a hyphen puts one
# in ~/Library/GreyArea) is run through a link from a clean folder: everything below, matron's
# HOME included, then sees only the link's path. REAL_WE is the folder itself, for messages.
# Only if the link can't be made does start refuse, rather than start a norns where those
# scripts fail one by one.
REAL_WE=$WE
bad=$(ga_home_bad_chars "$WE")
if [ -n "$bad" ]; then
  LINK=$(ga_link_for "$WE")
  case "$CMD" in start|restart|restart-nosave)
    why="" made=0
    base=$(dirname "${LINK:-/x}")
    if [ -z "$LINK" ]; then
      why="GA_LINK_DIR has: $(ga_home_bad_chars "$GA_LINK_DIR")"
    elif ! { [ -d "$base" ] || { mkdir -p "$base" && chmod 1777 "$base"; }; } 2>/dev/null; then
      why="can't make $base"
    elif ! { [ -O "$base" ] || [ -k "$base" ]; }; then
      # someone else's folder, where they could swap the link
      why="$base belongs to another user"
    elif [ -L "$LINK" ]; then
      # ours, pointing somewhere else (the home moved back and forth): point it here again.
      # Another user's link is never followed.
      if [ -z "$(find "$LINK" -maxdepth 0 -user "$(id -u)" 2>/dev/null)" ]; then
        why="$LINK belongs to another user"
      elif [ "$(readlink "$LINK")" != "$WE" ]; then
        ln -sfn "$WE" "$LINK" 2>/dev/null && made=1 || why="can't point $LINK at it"
      fi
    elif [ -e "$LINK" ]; then
      why="$LINK is in the way"
    else
      ln -s "$WE" "$LINK" 2>/dev/null && made=1 || why="can't make $LINK"
    fi
    if [ -n "$why" ]; then
      ui_fail "Grey Area can't start" "its home folder has: $bad"
      ui_note "$WE"
      ui_note "Scripts that use the nb library can't load from a path with - % ( ) [ * + ? in it,"
      ui_note "and norns' shell commands split paths at spaces. Grey Area runs such a folder"
      ui_note "through a link from a clean one, but couldn't make it: $why."
      ui_note "Pick another folder, for example:"
      ui_note "  export GA_HOME=/Users/Shared/GreyArea   (add it to ~/.zshrc too)"
      exit 1
    fi
    mkdir -p "$WE"   # (the link would dangle without it)
    # said once, when the link is made
    [ "$made" = 1 ] && ui_ok "Linked norns' home" "$LINK -> $WE (its path has: $bad)"
    WE=$LINK ;;
  *)
    # the other commands find a running copy by the link's path
    [ -n "$LINK" ] && [ -L "$LINK" ] && [ "$(readlink "$LINK")" = "$WE" ] && WE=$LINK ;;
  esac
fi

# norns saves its state (the last script, the mix and reverb, the clock) only on SLEEP or
# RESTART, and next time resumes the last script only if it was saved that way. matron has no
# handler for SIGTERM, so a plain kill loses it: ask matron to do what SLEEP does first, minus
# the shutdown. Nothing to do if matron isn't running.
save_state() {
  pgrep -f "$WE/norns/$B/matron/matron" > /dev/null 2>&1 || return 0
  if python3 "$N/grey-area/mac/norns-lua.py" --until "grey-area: state saved" --timeout 5 \
      "pcall(require('core/hook').system_pre_shutdown) norns.state.clean_shutdown = true norns.state.save() pcall(cleanup) audio.level_dac(0) print('grey-area: state saved')" \
      > /dev/null; then
    ui_ok "Saved norns' state"
  else
    ui_warn "Couldn't save norns' state" "matron didn't answer; stopping anyway"
  fi
}

# the face page is TypeScript built by Vite (grey-area/face/README.md, "Building the page"):
# build it when dist/ is missing, any source is newer, or a source was added or removed (the
# file list is kept in dist/.sources), installing its packages first when they are missing or
# the lockfile changed. It builds into dist.new and swaps it in only when the build worked, so a
# running copy's page is never half written, and a failed build keeps the last good dist/ and
# the norns still starts; with no dist/ at all, nothing starts.
FACE_SRC="$N/grey-area/face"
face_sources() {
  (cd "$FACE_SRC" && find src public index.html package.json pnpm-lock.yaml vite.config.ts \
    tsconfig.json tsconfig.node.json -type f 2>/dev/null | LC_ALL=C sort)
}
build_face() {
  # (head -1 stops reading at the first newer file, so find and xargs get SIGPIPE: quiet them)
  [ "${GA_FACE_PORT:-5557}" = none ] && return 0
  if [ -f "$FACE_SRC/dist/index.html" ] && [ "$(face_sources)" = "$(cat "$FACE_SRC/dist/.sources" 2>/dev/null)" ] \
      && [ -z "$(cd "$FACE_SRC" && face_sources | tr '\n' '\0' | xargs -0 -I{} find {} -newer dist/index.html 2>/dev/null | head -1)" ]; then
    return 0
  fi
  [ "$CMD" = build-face ] || ui_note "Building the face page (grey-area/face)"
  if ! command -v pnpm > /dev/null 2>&1; then
    face_build_failed "pnpm isn't installed (Node.js 22.12+ and pnpm: brew install node pnpm)"
    return
  fi
  if [ ! -f "$FACE_SRC/node_modules/.modules.yaml" ] || [ "$FACE_SRC/pnpm-lock.yaml" -nt "$FACE_SRC/node_modules/.modules.yaml" ]; then
    # with packages already there (a checkout that only touched the lockfile, say), try the
    # build anyway: it fails by itself if they really are out of date
    if ! (cd "$FACE_SRC" && pnpm install --frozen-lockfile --reporter=silent) && [ ! -d "$FACE_SRC/node_modules" ]; then
      face_build_failed "pnpm install failed"
      return
    fi
  fi
  log=$(mktemp "${TMPDIR:-/tmp}/ga-face-build.XXXXXX")
  if (cd "$FACE_SRC" && pnpm run --silent build --outDir dist.new) > "$log" 2>&1; then
    face_sources > "$FACE_SRC/dist.new/.sources"
    rm -rf "$FACE_SRC/dist.old"
    [ -d "$FACE_SRC/dist" ] && mv "$FACE_SRC/dist" "$FACE_SRC/dist.old"
    mv "$FACE_SRC/dist.new" "$FACE_SRC/dist" && rm -rf "$FACE_SRC/dist.old"
    rm -f "$log"
  else
    cat "$log" >&2
    rm -rf "$log" "$FACE_SRC/dist.new"
    face_build_failed "the build failed (its output is above)"
  fi
}
face_build_failed() {
  if [ "$CMD" = build-face ]; then
    ui_fail "Couldn't build the face page" "$1"
    exit 1
  elif [ -f "$FACE_SRC/dist/index.html" ]; then
    ui_warn "Couldn't build the face page" "$1; using the last build"
  else
    ui_fail "Couldn't build the face page" "$1; nothing started"
    exit 1
  fi
}

# a pid that still exists. (Not ps's state: Linux shows a process whose main thread has
# returned as a zombie while its other threads are still shutting down, and jackd does that.)
alive() { kill -0 "$1" 2>/dev/null; }
# ours: what start wrote to the pids file, and every process start runs, found by its command
# line too, so a copy whose pids file was lost (two starts at once, before the lock below) is
# still found. Each pattern names this work dir, the deps prefix or this clone, so nothing else
# on the Mac matches: SuperCollider.app's sclang and scsynth live elsewhere (sclang runs our
# scsynth as .../Contents/Resources/../Resources/scsynth, hence the .*). jackd is matched by the
# exact arguments start gives it.
our_pids() {
  [ -f "$WE/pids" ] && cat "$WE/pids"
  pgrep -f "^jackd -d (coreaudio|dummy) -r 48000 -p 128" 2>/dev/null
  pgrep -f "$WE/norns/$B/crone/crone" 2>/dev/null
  pgrep -f "^$WE/bin/ga-input" 2>/dev/null
  pgrep -f "jack-watch.sh $WE " 2>/dev/null
  pgrep -f "$WE/norns/$B/ws-wrapper/ws-wrapper" 2>/dev/null
  pgrep -f "$WE/norns/$B/matron/matron" 2>/dev/null
  [ "$SCLANG" != none ] && pgrep -f "^$SCLANG" 2>/dev/null
  pgrep -f "^$P/.*sclang -i maiden" 2>/dev/null
  pgrep -f "$P/SuperCollider/SuperCollider.app/Contents/Resources/.*scsynth" 2>/dev/null
  pgrep -f "$P/maiden/maiden server" 2>/dev/null
  pgrep -f "face-server.py [0-9]* $N/grey-area/face" 2>/dev/null
  return 0
}
running() { for pid in $(our_pids); do alive "$pid" && return 0; done; return 1; }
# the same, from this work dir's own processes only: jackd and SuperCollider can't be told apart
# from another copy's, so status mustn't count them (it would report a copy with another work
# dir as this one, half running)
running_here() {
  [ -f "$WE/pids" ] && for pid in $(cat "$WE/pids"); do alive "$pid" && return 0; done
  pgrep -f "$WE/norns/$B/" > /dev/null 2>&1
}

# report: one line per part of a running Grey Area (JACK, crone, SuperCollider, matron, the face
# page, maiden), ✓ running or ✗ not, then where to open it. start prints it once the boot is
# done (report card: on a terminal, where to go next in a card when all is well), status prints
# it any time. Returns 1 when a part that should run isn't.
our_pid() { pgrep -f "$1" 2>/dev/null | head -1; }
report() {
  st=0
  L="$REAL_WE/logs"
  if [ -n "$(our_pid '^jackd -d dummy -r 48000 -p 128')" ]; then
    ui_ok "JACK" "silent (dummy driver)"
  elif [ -n "$(our_pid '^jackd -d coreaudio -r 48000 -p 128')" ]; then
    dev=$(sed -n "1s/^grey-area: output device '\(.*\)', at .*/\1/p" "$L/jack.log" 2>/dev/null)
    ui_ok "JACK" "${dev:+sound out through $dev}"
  else
    ui_fail "JACK" "not running (jack.log)"; st=1
  fi
  if [ -n "$(our_pid "$WE/norns/$B/crone/crone")" ]; then ui_ok "crone"
  else ui_fail "crone" "not running (crone.log)"; st=1; fi
  if [ "$SCLANG" = none ]; then
    ui_skip "SuperCollider" "off (GA_SCLANG=none)"
  elif [ ! -x "$SCLANG" ]; then
    ui_fail "SuperCollider" "not installed (grey-area/mac/setup.sh)"; st=1
  elif [ -z "$(our_pid "sclang -i maiden")" ]; then
    ui_fail "SuperCollider" "not running (sclang.log)"; st=1
  elif grep -q "norns.startup_status.timeout" "$L/matron.log" 2>/dev/null; then
    ui_fail "SuperCollider" "didn't answer matron (sclang.log)"; st=1
  elif grep -q "norns.startup_status.ok" "$L/matron.log" 2>/dev/null; then
    engines=$(sed -n 's/^available engines (\([0-9]*\)).*/\1/p' "$L/matron.log" | tail -1)
    ui_ok "SuperCollider" "${engines:+$engines engines}"
  else
    ui_ok "SuperCollider" "starting"
  fi
  if [ -n "$(our_pid "$WE/norns/$B/matron/matron")" ]; then
    if grep -qE "norns.startup_status.(ok|timeout)" "$L/matron.log" 2>/dev/null; then ui_ok "matron" "ready"
    else ui_ok "matron" "starting"; fi
  else
    ui_fail "matron" "not running (matron.log)"; st=1
  fi
  FACE_URL="" MAIDEN_URL=""
  fpid=$(our_pid "face-server.py [0-9]* $N/grey-area/face")
  if [ -n "$fpid" ]; then
    FACE_URL="http://127.0.0.1:$(ps -ww -o args= -p "$fpid" | sed -n 's/.*face-server\.py \([0-9]*\) .*/\1/p')"
    ui_ok "face" "$FACE_URL"
  elif [ "${GA_FACE_PORT:-5557}" = none ]; then
    ui_skip "face" "off (GA_FACE_PORT=none)"
  else
    # most often the port is still held by an earlier run that wasn't stopped
    ui_fail "face" "not running (face.log)"; st=1
  fi
  mpid=$(our_pid "$P/maiden/maiden server")
  if [ -n "$mpid" ]; then
    mport=$(lsof -nP -a -p "$mpid" -iTCP -sTCP:LISTEN 2>/dev/null | sed -n 's/.*:\([0-9]*\) (LISTEN).*/\1/p' | head -1)
    MAIDEN_URL="http://127.0.0.1:${mport:-${GA_MAIDEN_PORT:-5559}}"
    ui_ok "maiden" "$MAIDEN_URL"
  elif [ "${GA_MAIDEN_PORT:-5559}" = none ]; then
    ui_skip "maiden" "off (GA_MAIDEN_PORT=none)"
  elif [ ! -x "$P/maiden/maiden" ]; then
    ui_skip "maiden" "not built (grey-area/mac/setup.sh)"
  else
    ui_fail "maiden" "not running (maiden.log)"; st=1
  fi
  echo
  if [ "${1:-}" = card ] && [ "$st" = 0 ] && [ "$UI_TTY" = 1 ]; then
    rows=()
    [ -z "$FACE_URL" ] || rows+=("Face    $(ui_link "$FACE_URL")")
    [ -z "$MAIDEN_URL" ] || rows+=("Maiden  $(ui_link "$MAIDEN_URL")")
    rows+=("Files   $(ui_link "file://$U" "$(printf '%s' "$U" | sed "s|^$HOME/|~/|")")")
    ui_card ok "$(ui_bold "Grey Area is running")" "" "${rows[@]}" "" \
      "$(ui_dim "Stop: grey-area/run stop   Logs: grey-area/run logs")"
    return 0
  fi
  [ "$st" = 0 ] || ui_note "Logs: $L   (follow them all: grey-area/run logs)"
  [ -z "$FACE_URL" ] || ui_note "Open $FACE_URL"
  ui_note "Your files: $U"
  return $st
}
# Grey Area's ports, and whatever else holds them. Two copies with different work dirs don't
# know about each other (the lock and pids file are per work dir), and a second matron or crone
# can't open its OSC port and dies ("liblo error 9904 cannot find free port"). So start checks
# first and names what holds them. TCP: the matron and SuperCollider REPLs, the face page and
# its link, maiden; UDP: matron's OSC, crone and the remote port, and sclang's and scsynth's
# (57120, 57110). Holders with this work dir on their command line are this copy, which start
# stops itself; so are our sclang (from our_pids) and the scsynth it booted (its child), which
# don't have it on theirs. sclang never fails on a taken port: SuperCollider.app's own sclang on
# 57120 moves ours to 57121, but matron sends to sclang on 57120 (its -e default, which start
# doesn't change), so the boot timed out 40 s later with SUPERCOLLIDER FAIL and no reason given.
port_holders() {
  command -v lsof > /dev/null 2>&1 || return 0
  tcp="" udp=""
  for p in 5555 5556 "${GA_FACE_PORT:-5557}" 5558 "${GA_MAIDEN_PORT:-5559}"; do
    case "$p" in none) ;; *) tcp="$tcp -iTCP:$p" ;; esac
  done
  for p in 8888 9999 10111; do udp="$udp -iUDP:$p"; done
  ours=""
  if [ "$SCLANG" != none ] && [ -x "$SCLANG" ]; then
    udp="$udp -iUDP:57120 -iUDP:57110"
    ours=" $(our_pids | tr '\n' ' ') "
  fi
  # (two calls: lsof's -sTCP:LISTEN leaves UDP sockets out of the same call)
  # shellcheck disable=SC2086
  { lsof -nP -sTCP:LISTEN $tcp 2>/dev/null; lsof -nP $udp 2>/dev/null; } |
    awk '$1 != "COMMAND" { split($9, a, ":"); print a[length(a)], $2 }' | sort -un -k1,1 |
    while read -r port pid; do
      # our sclang, and the scsynth it booted (only for their ports: our_pids' prefix matches
      # would hide another copy's maiden too). By parent, not path: with GA_SCLANG outside the
      # prefix, our scsynth isn't where our_pids looks.
      case "$port" in 57120|57110)
        ppid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
        case "$ours" in *" $pid "*|*" ${ppid:-x} "*) continue ;; esac ;;
      esac
      # this work dir's own processes all have it on their command line
      case "$(ps -ww -o args= -p "$pid" 2>/dev/null)" in *"$WE/"*|*"$REAL_WE/"*) ;; *) echo "$port $pid" ;; esac
    done
}
# prints the holders as lines under a ✗, and returns 1 when there are any
ports_in_use() {
  held=$(port_holders)
  [ -z "$held" ] && return 0
  ui_fail "$1" "another copy of Grey Area, or another app, has its ports"
  printf '%s\n' "$held" | while read -r port pid; do
    ui_note "port $port: pid $pid, $(ps -ww -o args= -p "$pid" 2>/dev/null | cut -c1-110)"
  done
  # the SuperCollider app's own sclang or scsynth gets its own hint (another copy's, from the
  # deps prefix, gets the usual one); anything else, the usual one
  app=0 other=0
  for pid in $(printf '%s\n' "$held" | awk '{ print $2 }'); do
    case "$(ps -ww -o args= -p "$pid" 2>/dev/null)" in
      "$P/"*) other=1 ;;
      *SuperCollider.app/*) app=1 ;;
      *) other=1 ;;
    esac
  done
  [ "$app" = 0 ] || ui_note "That's the SuperCollider app: quit it first."
  [ "$other" = 0 ] || ui_note "Stop that first (a Grey Area with another work dir: run-norns-mac.sh <its work dir> stop)."
  return 1
}
# start waits for matron to say how its startup went (SuperCollider answered, or the timeout),
# up to GA_BOOT_WAIT seconds, or for it to stop
boot_wait() {
  n=0
  while [ "$n" -lt $(( ${GA_BOOT_WAIT:-40} * 5 )) ]; do
    grep -qE "norns.startup_status.(ok|timeout)" "$WE/logs/matron.log" 2>/dev/null && return 0
    [ "$n" -gt 15 ] && ! pgrep -f "$WE/norns/$B/matron/matron" > /dev/null 2>&1 && return 1
    sleep 0.2
    n=$((n + 1))
  done
  return 1
}
# wait up to $1 tenths of a second for the pids after it to end
wait_gone() {
  n=$1; shift
  for _ in $(seq 1 "$n"); do
    left=0
    for pid in "$@"; do alive "$pid" && left=1; done
    [ "$left" = 0 ] && return 0
    sleep 0.1
  done
  return 1
}
# TERM, then KILL whatever is left after 5 s. It waits until they have really ended, because a
# restart that starts jackd while the old one is still going fails ("server already active").
# It waits on the pids it found before the TERM, not on a fresh search: a process that is
# ending has no command line left to match (on Linux jackd sits like that for a moment, a
# zombie with its threads still closing the server), so a fresh search misses it.
stop() {
  # tells jack-watch.sh that this jackd is ending on purpose, so it doesn't report it, and
  # the face server why it is going, which it tells the page (face-server.py, /api/run/events):
  # after a stop the link line says Stopped; after anything else (a restart, or a start over a
  # running copy) it says Restarting
  case "$CMD" in stop|stop-nosave) echo stop ;; *) echo restart ;; esac > "$WE/stopping"
  pids=$(our_pids | sort -un | tr '\n' ' ')
  for pid in $pids; do kill "$pid" 2>/dev/null; done
  if ! wait_gone 50 $pids; then
    pids=$(echo $pids $(our_pids) | tr ' ' '\n' | sort -un | tr '\n' ' ')
    for pid in $pids; do kill -9 "$pid" 2>/dev/null; done
    wait_gone 30 $pids || ui_warn "Some processes didn't stop" "$(for p in $pids; do alive "$p" && printf "%s " "$p"; done)"
  fi
  rm -f "$WE/pids"
  return 0
}
# one start, stop or restart at a time: a second one (a menu RESTART while you start it by hand,
# say) would otherwise start a second copy over the first. mkdir is atomic, so it is the lock;
# one left by a run that was killed is taken over.
LOCK="$WE/run.lock"
take_lock() {
  mkdir -p "$WE"
  if ! mkdir "$LOCK" 2>/dev/null; then
    holder=$(cat "$LOCK/pid" 2>/dev/null)
    if [ -n "$holder" ] && alive "$holder"; then
      ui_fail "Another start, stop or restart is running" "pid $holder; try again once it's done"
      exit 1
    fi
    rm -rf "$LOCK"
    mkdir "$LOCK" || { echo "run-norns-mac.sh: can't make $LOCK" >&2; exit 1; }
  fi
  echo $$ > "$LOCK/pid"
  trap 'rm -rf "$LOCK"' EXIT
}
# the extra norns (grey-area/run b, grey-area/tabletop/m0-mac.sh) run on this copy's JACK server,
# so they can't outlive it: stop and restart save and stop them first, and a restart (or a start
# over a running copy) brings back the ones that were up, once norns a is up again. Only for the
# default work dir, whose JACK server they join.
EXTRAS="$N/grey-area/tabletop/m0-mac.sh"
extra_letter() { printf "\\$(printf '%03o' $((97 + $1)))"; }   # 1 -> b, as m0-mac.sh names them
extras_stop() {
  [ "$WE_DEFAULT" = 1 ] || return 0
  up=$(bash "$EXTRAS" up 2>/dev/null | tr '\n' ' ')
  case "$CMD" in stop|stop-nosave) rm -f "$WE/extras-up" ;; *) [ -n "$up" ] && echo "$up" > "$WE/extras-up" ;; esac
  for n in $up; do
    if bash "$EXTRAS" stop "$n" > /dev/null 2>&1; then ui_ok "Stopped norns $(extra_letter "$n")"
    else ui_warn "Couldn't stop norns $(extra_letter "$n") cleanly"; fi
  done
  return 0
}
extras_restart() {
  [ "$WE_DEFAULT" = 1 ] && [ -f "$WE/extras-up" ] || return 0
  up=$(cat "$WE/extras-up"); rm -f "$WE/extras-up"
  for n in $up; do
    l=$(extra_letter "$n")
    if bash "$EXTRAS" start "$n" > /dev/null 2>&1; then ui_ok "norns $l" "back up"
    else ui_fail "norns $l" "didn't come back (grey-area/run b start)"; fi
  done
}

if [ "$CMD" = status ]; then
  if ! running_here; then
    ports_in_use "Not running here" || exit 3
    echo "Grey Area isn't running. Start it with: grey-area/run"
    exit 3
  fi
  report; st=$?
  [ "$WE_DEFAULT" = 1 ] && for n in $(bash "$EXTRAS" up 2>/dev/null); do
    ui_ok "norns $(extra_letter "$n")" "REPL ws://127.0.0.1:$((5555 + 100 * n)), face link ws://127.0.0.1:$((5558 + 100 * n))"
  done
  exit $st
fi
# setup.sh builds the page ahead of the first start. No lock: it touches only grey-area/face
if [ "$CMD" = build-face ]; then
  build_face
  exit 0
fi
if [ "$CMD" = logs ]; then
  mkdir -p "$WE/logs"
  exec python3 "$N/grey-area/mac/watch-logs.py" "$WE/logs" "${@:3}"
fi
if [ "$CMD" = sweep ]; then
  exec python3 "$N/grey-area/mac/sweep-scripts.py" "$WE" "$0" "${@:3}"
fi
if [ "$CMD" = devices ]; then
  exec python3 "$N/grey-area/mac/devices.py" "${@:3}"
fi
# the "norns virtual" port, as a DAW sees it: midi_echo.lua echoes it inside norns for 5 s while
# grey-area/mac/midi-probe.c (a small CoreMIDI client, built into <work dir>/bin) sends 33
# messages to it and checks they all come back
if [ "$CMD" = midi ]; then
  MP="$WE/bin/midi-probe"
  if [ ! -x "$MP" ] || [ "$N/grey-area/mac/midi-probe.c" -nt "$MP" ]; then
    mkdir -p "$WE/bin"
    cc -O2 -Wno-deprecated-declarations -o "$MP" "$N/grey-area/mac/midi-probe.c" \
      -framework CoreMIDI -framework CoreFoundation || { echo "run-norns-mac.sh: couldn't build midi-probe" >&2; exit 1; }
  fi
  python3 "$N/grey-area/mac/norns-lua.py" --until "echo done" --timeout 20 \
    "ga_echo_seconds = 5 dofile(_path.home..'/norns/grey-area/phase0/scenarios/lua/midi_echo.lua') ga_echo_seconds = nil" &
  ECHO=$!
  sleep 1
  "$MP" "${@:3}"
  R=$?
  wait "$ECHO"
  exit "$R"
fi
take_lock
# the banner, on a terminal (setup's "Start now?" has just shown its own card)
case "$CMD" in
  start|restart) [ "$UI_TTY" = 0 ] || [ -n "${GA_NO_BANNER:-}" ] || ui_banner "norns on your Mac" ;;
esac
# before stopping a running copy, so a page that can't be built leaves it running
case "$CMD" in start|restart|restart-nosave) build_face ;; esac

# before stopping anything: a copy with another work dir must be left alone (and the jackd
# and sclang matches in our_pids don't tell copies apart)
case "$CMD" in start|restart|restart-nosave) ports_in_use "Grey Area can't start" || exit 1 ;; esac

case "$CMD" in
  start)
    # already running: stop that copy first (saving its state), rather than start a second one
    if running; then
      ui_note "Grey Area is already running; stopping it first"
      extras_stop; save_state; stop
    fi ;;
  stop) extras_stop; save_state; stop; exit 0 ;;
  stop-nosave) extras_stop; stop; exit 0 ;;
  restart) extras_stop; save_state; stop ;;
  restart-nosave) extras_stop; stop ;;
  *) echo "run-norns-mac.sh: the command is start, stop, restart, status, logs, sweep, devices or midi" >&2; exit 1 ;;
esac

# keep the last run's logs (lifecycle.log runs on across starts: SLEEP and RESTART write it)
mkdir -p "$WE/logs/previous"
for f in "$WE"/logs/*.log; do
  [ -f "$f" ] && [ "$(basename "$f")" != lifecycle.log ] && mv -f "$f" "$WE/logs/previous/"
done
ln -sfn "$N" "$WE/norns"

# the user folder. Only a real folder at <work dir>/dust is moved, and only into an empty or
# missing user folder; anything else is left where it is, renamed, and said.
ls_user() { ls -A "$U" 2>/dev/null | grep -v '^\.DS_Store$'; }
if [ -d "$WE/dust" ] && [ ! -L "$WE/dust" ]; then
  if [ -z "$(ls_user)" ]; then
    mkdir -p "$(dirname "$U")"
    rm -f "$U/.DS_Store"; rmdir "$U" 2>/dev/null
    if mv "$WE/dust" "$U"; then
      ui_ok "Moved your norns files" "$WE/dust -> $U"
    else
      ui_fail "Couldn't move $WE/dust to $U" "nothing started"; exit 1
    fi
  else
    keep="$WE/dust.before-user-folder"
    [ -e "$keep" ] && keep="$keep-$(date +%Y%m%d-%H%M%S)"
    mv "$WE/dust" "$keep" || exit 1
    ui_warn "$U already has files" "so $WE/dust was not merged into it"
    ui_note "It is now $keep: copy over anything you want to keep."
  fi
fi
mkdir -p "$U/code" "$U/data" "$U/audio/tape" || { echo "run-norns-mac.sh: can't make $U" >&2; exit 1; }
ln -sfn "$U" "$WE/dust"
# the device runs matron from /, so some mods and scripts open "home/we/dust/..." as a relative
# path (nice-tapes, for one: without this it stops at start and the mods after it never load).
# matron runs from $WE here, so $WE/home/we leads back to $WE. That is a loop inside $WE: don't
# point find -L or grep -R at all of $WE. A real folder already at $WE/home/we is left alone.
mkdir -p "$WE/home"
if [ -e "$WE/home/we" ] && [ ! -L "$WE/home/we" ]; then
  ui_warn "$REAL_WE/home/we is a real folder" "scripts that open home/we/... won't find dust"
else
  ln -sfn .. "$WE/home/we"
fi

# monome's common audio (808, 606 and 909 kits, a wave): every norns has it in dust/audio/common,
# and scripts load samples from it by path. norns' own update.sh downloads it from the v2.7.1
# release when the folder is missing; this does the same, checked against the file's sha256, so
# it is fetched once and never replaces yours. Offline, it says so and tries again next start.
COMMON_URL=https://github.com/monome/norns/releases/download/v2.7.1/dust-audio-common.tgz
COMMON_SHA=b411ab07f9bd7bcb0f7452776368de791ab0a6df5ba3f8a84d903fb6c3502240
if [ ! -d "$U/audio/common" ]; then
  tgz="$WE/dust-audio-common.tgz"
  if curl -sfL --max-time 60 -o "$tgz" "$COMMON_URL" \
      && [ "$(python3 -c 'import hashlib,sys; print(hashlib.sha256(open(sys.argv[1],"rb").read()).hexdigest())' "$tgz")" = "$COMMON_SHA" ] \
      && tar xzf "$tgz" -C "$U/audio"; then
    ui_ok "Added monome's common audio" "$U/audio/common"
  else
    rm -rf "$U/audio/common"
    ui_warn "Couldn't fetch monome's common audio" "offline? It tries again next start"
  fi
  rm -f "$tgz"
fi

# Grey Area's own sound check (SELECT > GREY-AREA-HELLO), copied fresh each boot into its own
# folder, so nothing of yours is touched
rm -rf "$U/code/grey-area-hello"
cp -R "$N/grey-area/scripts/hello" "$U/code/grey-area-hello"
# no screen or input io: the default matronrc adds the device's GPIO keys and encoders, which
# the portable build doesn't have, and the desktop one adds screen:sdl. The face window gets
# frames and sends keys through matron's face link instead, and screenshots read matron's own
# Cairo surface.
printf -- "-- Grey Area boot (run-norns-mac.sh): no screen or input io, see grey-area/face\n" > "$WE/matronrc.lua"
# norns.version.update, which scripts check with norns.version.required, is read from ~/version.txt.
# The device gets that file from each update; grey-area/version.txt holds this tree's release
# number, without which every script that sets a minimum refuses to start
cp "$N/grey-area/version.txt" "$WE/version.txt"
# for mac/bin/sudo, whose SLEEP and RESTART call this script back once HOME is the work dir
# (and for the extra norns' script, which a restart runs after this: GA_HOME too, or paths.sh would
# take it from HOME, and start norns b in a fresh home inside this work dir)
export GA_RUN="$N/grey-area/phase0/run-norns-mac.sh" GA_WE="$WE" GA_USER_DIR="$U" GA_PREFIX="$P" NORNS_BUILD="$B" GA_HOME="$GA_HOME"
export HOME="$WE" FONTCONFIG_FILE="$P/etc/fonts/fonts.conf"
# norns' Lua shells out to GNU find (-printf) and uniq (--all-repeated), which macOS's BSD
# versions reject: put Homebrew's GNU findutils and coreutils first on PATH (brew install
# findutils coreutils). Only these two gnubin dirs, so everything else stays as it was.
BREW_PREFIX=$(brew --prefix 2>/dev/null)
for g in findutils coreutils; do
  d="$BREW_PREFIX/opt/$g/libexec/gnubin"
  if [ -d "$d" ]; then PATH="$d:$PATH"; else ui_warn "Missing $g" "brew install $g"; fi
done
# Crone.sc connects scsynth to crone with jack_connect. Homebrew's jack ships only jackd, so
# jack_connect comes from jack-example-tools built into the deps prefix (appended, so it only
# supplies what's missing)
case ":$PATH:" in *":$P/bin:"*) ;; *) PATH="$PATH:$P/bin" ;; esac
# norns' Lua runs SLEEP (shutdown now), RESET and a few screens through sudo; on this Mac
# that would ask for the Mac's password and act on the Mac. grey-area/mac/bin/sudo goes first:
# SLEEP stops Grey Area, RESTART and RESET restart it, and everything else is refused
PATH="$N/grey-area/mac/bin:$PATH"
export PATH
rm -f "$WE/pids"

# audio: GA_AUDIO=mac (default) plays through the Mac's own audio with JACK's CoreAudio driver,
# output only: norns' inputs stay silent and the microphone is never opened (it picks up typing
# and touches on the Mac). GA_MIC=on opens the default input too: whatever Sound settings >
# Input names, the microphone, an audio interface or a loopback driver (the face bar calls it
# Input; macOS may then ask to let Terminal use the microphone). GA_JACK_DEVICE names another
# output device, by its name in Sound settings or the UID `jackd -d coreaudio -l` shows (with
# GA_MIC=on it is used for both, and Sound settings' input is ignored; the face bar then names
# it, from GA_JACK_DEVICE_NAME).
# GA_AUDIO=dummy is the silent dummy driver the parity runs use. All run 48 kHz, 128 frames, as
# the device does.
# Output only needs the device's UID: given `-P none`, jack2 asks for the default duplex device,
# and when the default input and output are different devices (a display's microphone and its
# speakers) it builds an aggregate of both, opening the microphone after all, and quits as soon
# as either half changes its sample rate. grey-area/mac/audio-device.c (a small CoreAudio tool,
# built here into <work dir>/bin) finds the UID.
# the input setting the face's control bar saves (face-server.py, /api/mic) in
# <work dir>/settings/mic; GA_MIC on the command line wins over it (a mic change from the bar
# restarts without GA_MIC, so the new setting applies). Exported, so the face server
# can show it.
if [ -z "${GA_MIC:-}" ] && [ -f "$WE/settings/mic" ]; then GA_MIC=$(cat "$WE/settings/mic"); fi
case "${GA_MIC:-off}" in on) GA_MIC=on ;; *) GA_MIC=off ;; esac
export GA_MIC
rm -f "$WE/stopping" "$WE/audio-status.json"
case "${GA_AUDIO:-mac}" in
  dummy) jackd -d dummy -r 48000 -p 128 > "$WE/logs/jack.log" 2>&1 & ;;
  mac)
    AD="$WE/bin/audio-device"
    if [ ! -x "$AD" ] || [ "$N/grey-area/mac/audio-device.c" -nt "$AD" ]; then
      mkdir -p "$WE/bin"
      cc -O2 -o "$AD" "$N/grey-area/mac/audio-device.c" -framework CoreAudio -framework CoreFoundation \
        > "$WE/logs/audio-device.log" 2>&1 || ui_warn "Couldn't build audio-device" "see $WE/logs/audio-device.log"
    fi
    dev_info=""
    if [ -x "$AD" ]; then
      if [ -n "${GA_JACK_DEVICE:-}" ]; then dev_info=$("$AD" "$GA_JACK_DEVICE"); else dev_info=$("$AD"); fi
    fi
    OUT=$(printf '%s\n' "$dev_info" | sed -n 1p)
    if [ -n "$OUT" ]; then
      OUT_NAME=$(printf '%s\n' "$dev_info" | sed -n 2p)
      if [ -n "${GA_JACK_DEVICE:-}" ]; then
        GA_JACK_DEVICE_NAME=$OUT_NAME
        export GA_JACK_DEVICE_NAME
      fi
      echo "grey-area: output device '$OUT_NAME', at $(printf '%s\n' "$dev_info" | sed -n 3p) Hz before JACK sets 48000" > "$WE/logs/jack.log"
    elif [ -n "${GA_JACK_DEVICE:-}" ]; then
      OUT=$GA_JACK_DEVICE   # not an output device audio-device knows: hand it to JACK as it is
      : > "$WE/logs/jack.log"
    else
      # what Grey Area did before audio-device: JACK may open the microphone with the output
      OUT=none
      ui_warn "Couldn't find the default output's UID" "JACK may open the microphone too"
      : > "$WE/logs/jack.log"
    fi
    # (no arrays: macOS's bash 3.2 with set -u rejects an empty one)
    if [ "${GA_MIC:-off}" != on ]; then
      jackd -d coreaudio -r 48000 -p 128 -P "$OUT" >> "$WE/logs/jack.log" 2>&1 &
    elif [ -n "${GA_JACK_DEVICE:-}" ]; then
      jackd -d coreaudio -r 48000 -p 128 -d "$OUT" >> "$WE/logs/jack.log" 2>&1 &
    else
      jackd -d coreaudio -r 48000 -p 128 >> "$WE/logs/jack.log" 2>&1 &
    fi ;;
  *) echo "run-norns-mac.sh: GA_AUDIO is mac or dummy" >&2; exit 1 ;;
esac
JACK_PID=$!
echo $JACK_PID >> "$WE/pids"
# when jackd stops on its own, say so in jack.log, on the face and in a notification
nohup sh "$N/grey-area/mac/jack-watch.sh" "$WE" "$JACK_PID" > /dev/null 2>&1 < /dev/null &
echo $! >> "$WE/pids"
sleep 2
"$WE/norns/$B/crone/crone" > "$WE/logs/crone.log" 2>&1 &
echo $! >> "$WE/pids"
sleep 1

# norns' inputs: silent unless GA_MIC=on, as above. GA_INPUT=file loops a sound file into them
# instead, like a cable from another instrument, so loopers and delays have something to work
# on: GA_INPUT_FILE picks the file (default: sc-kit's piano loop, else the wave loop in monome's
# common audio; any rate, mono or stereo). It is
# grey-area/mac/ga-input.c, a small JACK client, built here into <work dir>/bin when missing
# or older than its source (needs pkg-config, jack and libsndfile, which the norns build has).
# With GA_MIC=on too, both are heard.
if [ "${GA_INPUT:-none}" = file ]; then
  GI="$WE/bin/ga-input"
  if [ ! -x "$GI" ] || [ "$N/grey-area/mac/ga-input.c" -nt "$GI" ]; then
    mkdir -p "$WE/bin"
    # shellcheck disable=SC2046
    cc -O2 -o "$GI" "$N/grey-area/mac/ga-input.c" $(pkg-config --cflags --libs jack sndfile) -lm \
      > "$WE/logs/ga-input.log" 2>&1 || ui_warn "Couldn't build ga-input" "see $WE/logs/ga-input.log"
  fi
  if [ -x "$GI" ] && [ -f "$INPUT_FILE" ]; then
    "$GI" "$INPUT_FILE" >> "$WE/logs/ga-input.log" 2>&1 &
    echo $! >> "$WE/pids"
  else
    ui_warn "GA_INPUT=file, but no file at $INPUT_FILE" "inputs stay silent (GA_INPUT_FILE names one)"
  fi
elif [ "${GA_INPUT:-none}" != none ]; then
  echo "run-norns-mac.sh: GA_INPUT is file or none" >&2
fi

# sclang inside ws-wrapper, as the device's norns-sclang service runs it ("-i maiden" too): its
# REPL is on 5556, where maiden and maiden-repl look for it; this Mac only (GA_SC_WS_URL)
start_sclang() {
  "$WE/norns/$B/ws-wrapper/ws-wrapper" "${GA_SC_WS_URL:-ws://127.0.0.1:5556}" "$SCLANG" -i maiden \
    >> "$WE/logs/sclang.log" 2>&1 < /dev/null &
  SCLANG_PID=$!
  echo $SCLANG_PID >> "$WE/pids"
}
if [ "$SCLANG" != none ] && [ -x "$SCLANG" ]; then
  # Platform.userExtensionDir and userConfigDir with HOME=$WE: both in Application Support on
  # macOS; on Linux (the cloud checks) ~/.local/share/SuperCollider/Extensions and
  # ~/.config/SuperCollider, as on the device
  if [ "$(uname)" = Darwin ]; then
    SCCONF="$WE/Library/Application Support/SuperCollider"; SCEXT="$SCCONF/Extensions"
  else
    SCCONF="$WE/.config/SuperCollider"; SCEXT="$WE/.local/share/SuperCollider/Extensions"
  fi
  mkdir -p "$SCEXT"
  cp "$N/sc/norns-config.sc" "$SCEXT/"
  # sc3-plugins, which the norns image installs too and many engines need (grey-area/mac/
  # build-sc3-plugins.sh). Without it those engines fail and their scripts hang on "loading...".
  if [ -d "$P/sc3-plugins" ]; then ln -sfn "$P/sc3-plugins" "$SCEXT/SC3plugins"; else rm -f "$SCEXT/SC3plugins"; fi
  [ -d "$P/sc3-plugins" ] || ui_warn "No sc3-plugins" "engines that need it won't load (grey-area/mac/setup.sh builds it)"
  # mi-UGens, the Mutable Instruments UGens (MiPlaits, MiClouds...) that mods like emplaitress and
  # fx_grains need (grey-area/mac/build-mi-ugens.sh). On the device those mods fetch a Linux copy
  # themselves, which can't work here. Without it, a mod that uses them stops SuperCollider's
  # start even when the mod is turned off, since sclang compiles everything in dust.
  if [ -d "$P/mi-UGens" ]; then ln -sfn "$P/mi-UGens" "$SCEXT/mi-UGens"; else rm -f "$SCEXT/mi-UGens"; fi
  if [ ! -d "$P/mi-UGens" ] && grep -rqlE --include='*.sc' 'Mi(Plaits|Clouds|Rings|Braids|Elements|Grids|Mu|Omi|Ripples|Tides|Verb|Warps)\.(ar|kr)' "$U/code" 2>/dev/null; then
    ui_warn "A mod or script uses mi-UGens, which aren't built" "SuperCollider won't start until they are (grey-area/mac/setup.sh builds them)"
  fi
  : > "$WE/logs/sclang.log"
  # when norns' home moves (GA_HOME, or the move out of grey-area-deps), sclang_conf.yaml still
  # lists the old home's norns/sc and dust folders. They lead to the same files, so sclang
  # would find every norns class twice and stop. Set it aside; the step below writes a new one.
  if [ -f "$SCCONF/sclang_conf.yaml" ] && grep '/norns/sc/core' "$SCCONF/sclang_conf.yaml" | grep -vqF "$WE/norns/sc/core"; then
    mv -f "$SCCONF/sclang_conf.yaml" "$SCCONF/sclang_conf.yaml.before-move"
    echo "run-norns-mac.sh: norns' home moved, so sclang_conf.yaml was set aside (sclang_conf.yaml.before-move) and is written again" >> "$WE/logs/sclang.log"
  fi
  if [ ! -f "$SCCONF/sclang_conf.yaml" ]; then
    # first boot: norns-config.sc adds ~/norns/sc/core, ~/norns/sc/engines and ~/dust as include
    # paths and stores them in sclang_conf.yaml; the classes there compile on the next start
    start_sclang
    for _ in $(seq 1 30); do [ -f "$SCCONF/sclang_conf.yaml" ] && break; sleep 1; done
    sleep 1
    kill "$SCLANG_PID" 2>/dev/null
    pkill -f "^$SCLANG" 2>/dev/null
    sleep 1
    echo "run-norns-mac.sh: first sclang boot stored the norns include paths, restarting it" >> "$WE/logs/sclang.log"
  fi
  start_sclang
  sleep "${GA_SCLANG_WAIT:-10}"
fi

# serialosc (Max, other grid apps) keeps every grid and arc open. matron then reaches them through
# serialosc rather than opening the port as well (platform/monome_shim.h), taking turns with the
# other apps. Say so, since a norns never runs serialosc.
if pgrep serialosc > /dev/null 2>&1; then
  ui_note "serialosc is running, so grids and arcs go through it, taking turns with other apps:"
  ui_note "the last to claim a grid gets its keys; replug it to bring it back. Check: grey-area/run devices"
fi

# macOS has no setsid; nohup and a closed stdin are enough to detach it from this shell
# the REPL runs any Lua it is sent, so listen on this Mac only (the device uses ws://*:5555);
# GA_WS_URL overrides it
# (exec, so no shell is left waiting on it holding this script's output open: piped into
# tee or a log, the start would otherwise never seem to end)
(cd "$WE" && exec nohup "$WE/norns/$B/ws-wrapper/ws-wrapper" "${GA_WS_URL:-ws://127.0.0.1:5555}" "$WE/norns/$B/matron/matron" \
  > "$WE/logs/matron.log" 2>&1 < /dev/null) &
echo $! >> "$WE/pids"

# the face window: a static page (built into dist/ by build_face, above), served by
# face-server.py, which also takes sound files dropped on the window into audio/ and opens your
# folders in Finder (grey-area/face/src/files.ts); this Mac only
FACE_PORT=${GA_FACE_PORT:-5557}
if [ "$FACE_PORT" != none ]; then
  # where maiden will be, for the control bar's maiden button (none when it isn't built)
  if [ "${GA_MAIDEN_PORT:-5559}" != none ] && [ -x "$P/maiden/maiden" ]; then
    GA_FACE_MAIDEN="http://127.0.0.1:${GA_MAIDEN_PORT:-5559}"
  else
    GA_FACE_MAIDEN=""
  fi
  GA_FACE_MAIDEN=$GA_FACE_MAIDEN GA_AUDIO=${GA_AUDIO:-mac} nohup python3 "$N/grey-area/mac/face-server.py" "$FACE_PORT" "$FACE_SRC/dist" "$U" "$WE/audio-status.json" \
    > "$WE/logs/face.log" 2>&1 < /dev/null &
  FACE_PID=$!
  echo $FACE_PID >> "$WE/pids"
fi
# maiden, monome's web editor: scripts, the matron and sclang REPLs, and the community catalog.
# Built by grey-area/mac/build-maiden.sh into the prefix. listen-local.py hands it a socket on
# this Mac only, as systemd does on the device (maiden reads and writes all of dust, unchecked).
MAIDEN_PORT=${GA_MAIDEN_PORT:-5559}
MAIDEN_DIR="$P/maiden"
if [ "$MAIDEN_PORT" != none ] && [ -x "$MAIDEN_DIR/maiden" ]; then
  # what monome's project-setup.sh does on the device: the catalog sources go into dust/data,
  # without replacing ones already there
  mkdir -p "$U/data/sources" "$U/data/catalogs"
  for f in "$MAIDEN_DIR"/dist/sources/*.json; do
    [ -e "$U/data/sources/$(basename "$f")" ] || cp "$f" "$U/data/sources/"
  done
  nohup python3 "$N/grey-area/mac/listen-local.py" "$MAIDEN_PORT" "$MAIDEN_DIR/maiden" server --fd 3 \
    --config "$MAIDEN_DIR/maiden.yaml" --app "$MAIDEN_DIR/app/build" --data "$WE/dust/" --doc "$N/doc" \
    > "$WE/logs/maiden.log" 2>&1 < /dev/null &
  MAIDEN_PID=$!
  echo $MAIDEN_PID >> "$WE/pids"
else
  MAIDEN_PORT=none
fi

ui_run "Starting Grey Area" /dev/null boot_wait
echo
# 1 when a part didn't come up, for scripts that start it
report card; st=$?
extras_restart
exit $st

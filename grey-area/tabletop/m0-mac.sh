#!/bin/bash
# M0 on the Mac: norns b, c and d beside a running Grey Area (norns a), and the dropout runs.
#
#   grey-area/run                              norns a, as usual (start it first)
#   grey-area/tabletop/m0-mac.sh run [min]     the whole M0 Mac check, unattended: 2, 3 and 4
#                                              norns playing, [min] minutes each (default 10),
#                                              then 4 norns idle; results in ~/Library/GreyArea/m0
#   m0-mac.sh start <n>                        norns n beside it (1, 2, 3 = b, c, d)
#   m0-mac.sh dropouts <min> busy|idle         count xruns for <min> minutes with every norns
#                                              running hello (busy: its tune on; idle: nothing)
#   m0-mac.sh stop <n> | stopall               stop one extra norns, or all of them (a stays),
#                                              saving each one's state first, as grey-area/run stop
#                                              does for norns a
#   m0-mac.sh restart <n>                      the same stop, then start
#   m0-mac.sh status [n]                       one line per extra norns: up, and its ports
#   m0-mac.sh up                               the letters of the extra norns that are up
#
# grey-area/run b start|stop|restart|status is the same for norns b (n = 1).
#
# crone, matron and Crone.sc read GA_JACK_PREFIX and the GA_*_PORT variables (on main). Norns n
# gets its own home in ~/Library/GreyArea/norns-<letter>/we (an older one in .../m0/<letter> is
# moved there), ports +100 n (REPL 5655, 5755, 5855) and JACK names with a letter in front
# ("b-crone"). Its dust shares your code and audio folders with norns a, so both see the same
# scripts and tapes, but keeps its own data (psets, settings, its last script). Each extra norns
# plays to the Mac's output too, so you can hear them all.
#
# Norns b's sound follows the audio patch (grey-area/run patch, patch.sh): by default each norns
# plays to the Mac, and the Mac's input reaches norns a only.
#
# They share norns a's JACK server, so they can't outlive it: grey-area/run stop and restart
# save and stop them first, and restart brings back the ones that were up.
#
# Dropouts are counted by xrun-count, a tiny JACK client built here on first use: jackd doesn't
# log every xrun unless started with -v.
set -u
N=$(cd "$(dirname "$0")/../.." && pwd)
# shellcheck disable=SC2034  # read by paths.sh
GA_CLONE=$N
. "$N/grey-area/mac/paths.sh"
ga_paths
B=${NORNS_BUILD:-build-mac}
P=$GA_PREFIX
SCLANG=${GA_SCLANG:-$P/bin/sclang}
R=$GA_HOME/m0
HERE=$N/grey-area/tabletop
mkdir -p "$R/bin"

say() { printf '%s\n' "grey-area: $*"; }
die() { say "$*" >&2; exit 1; }
letter_of() { printf "\\$(printf '%03o' $((97 + $1)))"; }
home_of() { printf '%s' "$GA_HOME/norns-$(letter_of "$1")"; }

# the same PATH run-norns-mac.sh gives norns: GNU find and uniq first, jack_connect from the
# prefix, Grey Area's sudo stand-in
BREW_PREFIX=$(brew --prefix 2>/dev/null)
for g in findutils coreutils; do
  [ -d "$BREW_PREFIX/opt/$g/libexec/gnubin" ] && PATH="$BREW_PREFIX/opt/$g/libexec/gnubin:$PATH"
done
PATH="$N/grey-area/mac/bin:$PATH:$P/bin"
export PATH

preflight() {
  jack_lsp 2>/dev/null | grep -q '^crone:output_1$' || die "start Grey Area first (grey-area/run): no norns a on JACK"
  grep -q GA_JACK_PREFIX "$N/$B/crone/crone" 2>/dev/null \
    || die "this build has no multi-instance patches: source grey-area/mac/env-mac.sh, then python3 \$WAF build, then grey-area/run restart"
  [ -x "$SCLANG" ] || die "no sclang at $SCLANG"
}

lua() {   # lua <REPL port> <code>: send one line to a norns' matron REPL
  python3 - "$1" "$2" "$N/grey-area/phase0" <<'EOF'
import sys
sys.path.insert(0, sys.argv[3])
from parity import WebSocket
ws = WebSocket("127.0.0.1", int(sys.argv[1]))
ws.recv_all(quiet=0.3)
ws.send(sys.argv[2] + "\n")
ws.recv_all(quiet=0.5, limit=5)
ws.sock.close()
EOF
}

start_one() {
  n=$1; o=$((100 * n)); l=$(letter_of "$n")
  W=$(home_of "$n"); WE=$W/we
  # a home made before norns-<letter> existed: move it, data and all
  if [ ! -e "$W" ] && [ -d "$R/$l/we" ]; then mv "$R/$l" "$W" && say "moved norns $l's home to $W"; fi
  if jack_lsp 2>/dev/null | grep -q "^$l-crone:output_1$"; then say "norns $l is already running"; return 0; fi
  # a pids file with no ports on JACK is a leftover (a start that died, or JACK restarted
  # under it): clear it away instead of calling it running
  if [ -f "$W/pids" ]; then say "norns $l left processes behind but isn't on JACK: clearing them"; stop_one "$n" > /dev/null; fi
  mkdir -p "$WE/logs" "$WE/dust/data"
  ln -sfn "$N" "$WE/norns"
  ln -sfn "$GA_USER_DIR/code" "$WE/dust/code"
  ln -sfn "$GA_USER_DIR/audio" "$WE/dust/audio"
  printf -- "-- m0-mac.sh: no screen or input io\n" > "$WE/matronrc.lua"
  cp "$N/grey-area/version.txt" "$WE/version.txt"   # norns.version.update, as run-norns-mac.sh
  # SuperCollider's config, written up front so one boot is enough (run-norns-mac.sh boots
  # twice the first time, letting norns-config.sc write it)
  SCCONF="$WE/Library/Application Support/SuperCollider"; SCEXT="$SCCONF/Extensions"
  mkdir -p "$SCEXT"
  cp "$N/sc/norns-config.sc" "$SCEXT/"
  for d in sc3-plugins:SC3plugins mi-UGens:mi-UGens; do
    if [ -d "$P/${d%%:*}" ]; then ln -sfn "$P/${d%%:*}" "$SCEXT/${d##*:}"; fi
  done
  printf 'includePaths:\n  - %s/norns/sc/core\n  - %s/norns/sc/engines\n  - %s/dust\nexcludePaths: []\npostInlineWarnings: false\n' \
    "$WE" "$WE" "$WE" > "$SCCONF/sclang_conf.yaml"
  # sclang never fails on a taken port: it takes the next one, while matron goes on sending to
  # 57120 + o, and the norns says SUPERCOLLIDER FAIL. The usual holder is the last run's sclang
  # still on its way out after a restart, so give it a moment, then say who has it
  sp=$((57120 + o))
  for _ in $(seq 1 10); do lsof -nP -iUDP:$sp > /dev/null 2>&1 || break; sleep 1; done
  if lsof -nP -iUDP:$sp > /dev/null 2>&1; then
    say "UDP $sp (norns $l's SuperCollider) is taken: $(lsof -nP -iUDP:$sp | awk 'NR > 1 { print $1, $2 }' | sort -u | tr '\n' ' ')"
    return 1
  fi
  : > "$W/pids"
  (
    export HOME=$WE FONTCONFIG_FILE=$P/etc/fonts/fonts.conf
    export GA_JACK_PREFIX="$l-" GA_CRONE_PORT=$((9999 + o)) GA_MATRON_PORT=$((8888 + o))
    export GA_SC_SERVER_PORT=$((57110 + o)) GA_FACE_URL=ws://127.0.0.1:$((5558 + o))
    export GA_DEVICES_PORT=$((12012 + o))   # its own virtual grid and arc (face-server.py)
    cd "$WE" || exit 1
    "$WE/norns/$B/crone/crone" > "$WE/logs/crone.log" 2>&1 < /dev/null &
    echo $! >> "$W/pids"
    sleep 1
    nohup "$WE/norns/$B/ws-wrapper/ws-wrapper" "ws://127.0.0.1:$((5556 + o))" "$SCLANG" -i maiden -u $((57120 + o)) \
      > "$WE/logs/sclang.log" 2>&1 < /dev/null &
    echo $! >> "$W/pids"
    for _ in $(seq 1 60); do grep -q '/crone/ready' "$WE/logs/sclang.log" 2>/dev/null && break; sleep 1; done
    nohup "$WE/norns/$B/ws-wrapper/ws-wrapper" "ws://127.0.0.1:$((5555 + o))" "$WE/norns/$B/matron/matron" \
      -l $((8888 + o)) -e $((57120 + o)) -c $((9999 + o)) -o $((10111 + o)) \
      > "$WE/logs/matron.log" 2>&1 < /dev/null &
    echo $! >> "$W/pids"
  )
  sleep 8
  if jack_lsp | grep -q "^$l-crone:output_1$" && jack_lsp | grep -q "^$l-SuperCollider:out_1$"; then
    say "norns $l up: REPL ws://127.0.0.1:$((5555 + o)), JACK $l-crone, $l-softcut, $l-SuperCollider"
  else
    say "norns $l didn't come up whole: see $WE/logs"; return 1
  fi
}

# what grey-area/run stop does for norns a (run-norns-mac.sh save_state): matron saves its
# state only on SLEEP or RESTART, so ask it to, minus the shutdown
save_one() {
  n=$1; o=$((100 * n)); l=$(letter_of "$n"); W=$(home_of "$n")
  pgrep -f "$W/we/norns/$B/matron/matron" > /dev/null 2>&1 || return 0
  if python3 "$N/grey-area/mac/norns-lua.py" --url "ws://127.0.0.1:$((5555 + o))" --until "grey-area: state saved" --timeout 5 \
      "pcall(require('core/hook').system_pre_shutdown) norns.state.clean_shutdown = true norns.state.save() pcall(cleanup) audio.level_dac(0) print('grey-area: state saved')" \
      > /dev/null; then
    say "saved norns $l's state"
  else
    say "couldn't save norns $l's state (matron didn't answer); stopping anyway"
  fi
}

stop_one() {
  n=$1; o=$((100 * n)); l=$(letter_of "$n"); W=$(home_of "$n")
  if [ ! -f "$W/pids" ] && ! pgrep -f "$W/we/norns/" > /dev/null 2>&1; then
    # on JACK, but not from this home: started with another GA_HOME, so this can't stop it
    if jack_lsp 2>/dev/null | grep -q "^$l-crone:output_1$"; then
      say "norns $l is running, but not from $W (ps -axo command | grep norns/ shows where)"; return 1
    fi
    return 0
  fi
  save_one "$n"
  [ -f "$W/pids" ] && kill $(cat "$W/pids") 2>/dev/null
  pkill -f "$W/we/norns/" 2>/dev/null
  pkill -f "sclang -i maiden -u $((57120 + o))" 2>/dev/null
  pkill -f "scsynth -u $((57110 + o))" 2>/dev/null
  sleep 2
  # matron can ignore TERM once its ws-wrapper is gone, and would keep its REPL port; sclang can
  # take longer than that to go, and keeps its OSC port (start then gets SUPERCOLLIDER FAIL)
  pkill -9 -f "$W/we/norns/" 2>/dev/null
  pkill -9 -f "sclang -i maiden -u $((57120 + o))" 2>/dev/null
  pkill -9 -f "scsynth -u $((57110 + o))" 2>/dev/null
  rm -f "$W/pids"
  say "norns $l stopped"
}

up() {   # n of every extra norns on JACK, one a line
  for n in 1 2 3; do
    jack_lsp 2>/dev/null | grep -q "^$(letter_of "$n")-crone:output_1$" && printf '%s\n' "$n"
  done
  return 0
}

status_one() {
  n=$1; o=$((100 * n)); l=$(letter_of "$n")
  if jack_lsp 2>/dev/null | grep -q "^$l-crone:output_1$"; then
    say "norns $l up: REPL ws://127.0.0.1:$((5555 + o)), face link ws://127.0.0.1:$((5558 + o)), home $(home_of "$n")"
  elif pgrep -f "$(home_of "$n")/we/norns/" > /dev/null 2>&1; then
    say "norns $l has processes running but isn't on JACK (m0-mac.sh stop $n clears them)"; return 1
  else
    say "norns $l off"
  fi
}

running() {   # REPL ports of every norns that is up, a first
  printf '%s\n' 5555
  for n in 1 2 3; do
    l=$(letter_of "$n")
    jack_lsp 2>/dev/null | grep -q "^$l-crone:output_1$" && printf '%s\n' $((5555 + 100 * n))
  done
}

dropouts() {
  min=${1:?minutes}; mode=${2:-busy}
  XC=$R/bin/xrun-count
  if [ ! -x "$XC" ] || [ "$HERE/xrun-count.c" -nt "$XC" ]; then
    # shellcheck disable=SC2046
    cc -O2 -o "$XC" "$HERE/xrun-count.c" $(pkg-config --cflags --libs jack) || die "couldn't build xrun-count"
  fi
  ports=$(running); count=$(printf '%s\n' "$ports" | wc -l | tr -d ' ')
  for p in $ports; do
    lua "$p" "norns.script.load('code/grey-area-hello/hello.lua')"
  done
  sleep 10
  if [ "$mode" = busy ]; then for p in $ports; do lua "$p" "key(3, 1)"; done; fi
  sleep 5
  say "$count norns $mode: counting xruns for $min min (don't use the Mac meanwhile, or say so in the results)"
  line=$("$XC" $((60 * min)) "$count norns $mode")
  say "$line"
  {
    printf '%s  %s\n' "$(date '+%Y-%m-%d %H:%M')" "$line"
    ps -axo rss=,%cpu=,command= | grep -E '/(crone|matron)( |$)|sclang -i maiden|scsynth -u' | grep -v grep \
      | awk '{ mb += $1 / 1024; cpu += $2 } END { printf "    all norns processes: %d MB resident, %.0f %% CPU\n", mb, cpu }'
  } >> "$R/results.txt"
  if [ "$mode" = busy ]; then for p in $ports; do lua "$p" "key(3, 1)"; done; fi
}

# the audio patch between norns a and b (patch.sh): b's crone wires itself to the Mac when it
# starts, and with b gone norns a goes back to the Mac's output, so make the patch's wires again
patch_apply() {
  [ "$1" = 1 ] || return 0
  GA_PATCH_FILE="$GA_WE/settings/patch" bash "$HERE/patch.sh" apply
}

case "${1:-}" in
start) preflight; start_one "${2:?1, 2 or 3}" && patch_apply "$2" ;;
stop) stop_one "${2:?1, 2 or 3}" && patch_apply "$2" ;;
stopall) for n in 1 2 3; do stop_one "$n"; done; patch_apply 1 ;;
restart) stop_one "${2:?1, 2 or 3}"; preflight; start_one "$2" && patch_apply "$2" ;;
status) if [ -n "${2:-}" ]; then status_one "$2"; else for n in 1 2 3; do status_one "$n"; done; fi ;;
up) up ;;
dropouts) preflight; dropouts "${2:-10}" "${3:-busy}" ;;
run)
  preflight
  min=${2:-10}
  caffeinate -dimsu -w $$ &      # no sleep while this runs
  printf '\n== M0 Mac run, %s, %s min each, %s ==\n' "$(date '+%Y-%m-%d %H:%M')" "$min" "$(sysctl -n machdep.cpu.brand_string 2>/dev/null)" >> "$R/results.txt"
  start_one 1 || exit 1
  dropouts "$min" busy
  start_one 2 || exit 1
  dropouts "$min" busy
  start_one 3 || exit 1
  dropouts "$min" busy
  dropouts "$min" idle
  for n in 1 2 3; do stop_one "$n"; done
  say "done. Results: $R/results.txt"
  tail -n 12 "$R/results.txt"
  ;;
*) sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac

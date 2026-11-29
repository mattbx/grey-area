#!/bin/bash
# M0 spike for the tabletop idea: start one norns of several on a shared JACK server (Linux,
# headless, dummy audio). Each instance gets its own home (dust), port block and JACK names.
#
#   m0-norns.sh jack <root>              start Xvfb and one jackd (dummy, 48 kHz, 128 frames)
#   m0-norns.sh start <root> <n>         start norns number n (0, 1, 2...) on that jackd
#   m0-norns.sh stop1 <root> <n>         stop norns number n only (JACK and the others stay up)
#   m0-norns.sh stop <root>              stop everything under <root>
#
# GA_CRONE_NO_SYSTEM=1 starts crone without plugging it into the system inputs and outputs.
#
# Instance n uses ports offset by 100*n from the stock ones, and n > 0 prefixes its JACK
# clients with a letter ("b-crone", "b-softcut", "b-SuperCollider", "b-matron-clock").
# Instance 0 keeps the stock names and ports, so it is a plain norns.
set -e
cmd=${1:?jack, start or stop}; R=${2:?root dir}
B=${NORNS_BUILD:-build-m0}
N=$(cd "$(dirname "$0")/../.." && pwd)   # the norns tree
export DISPLAY=:99 QT_QPA_PLATFORM=offscreen QTWEBENGINE_DISABLE_SANDBOX=1 QTWEBENGINE_CHROMIUM_FLAGS=--no-sandbox
mkdir -p "$R/logs"

case "$cmd" in
jack)
  pgrep Xvfb > /dev/null || (Xvfb :99 -screen 0 800x600x24 > "$R/logs/xvfb.log" 2>&1 &)
  jackd $M0_JACKD_OPTS -d dummy -r 48000 -p 128 > "$R/logs/jack.log" 2>&1 &
  echo $! > "$R/jackd.pid"
  sleep 2; jack_lsp > /dev/null && echo "jackd up"
  ;;
start)
  n=${3:?instance number}
  o=$((100 * n))
  letter=$(printf "\\$(printf '%03o' $((97 + n)))")   # 0 -> a, 1 -> b
  prefix=""; [ "$n" -gt 0 ] && prefix="$letter-"
  W=$R/$letter; WE=$W/we
  mkdir -p "$WE/dust/code" "$WE/dust/audio/tape" "$WE/dust/data" "$WE/.local/share/SuperCollider/Extensions" "$WE/.config/SuperCollider" "$W/logs"
  ln -sfn "$N" "$WE/norns"
  # the scripts the checks load: hello (the tune) and m0_cut (the softcut listener)
  mkdir -p "$WE/dust/code/m0" "$WE/dust/data/m0"
  ln -sfn "$N/grey-area/scripts/hello" "$WE/dust/code/hello"
  cp "$N/grey-area/tabletop/m0_cut.lua" "$WE/dust/code/m0/"
  cp "$N/sc/norns-config.sc" "$WE/.local/share/SuperCollider/Extensions/"
  cp "$N/grey-area/version.txt" "$WE/version.txt"   # norns.version.update, as run-norns-mac.sh
  # the include paths norns-config.sc would add on a first boot (it then needs a restart);
  # written up front so one boot is enough
  printf 'includePaths:\n  - %s/norns/sc/core\n  - %s/norns/sc/engines\n  - %s/dust\nexcludePaths: []\npostInlineWarnings: false\n' \
    "$WE" "$WE" "$WE" > "$WE/.config/SuperCollider/sclang_conf.yaml"
  printf "function init_desktop()\n  _boot.add_io('screen:sdl', {})\nend\ninit_desktop()\n" > "$WE/matronrc.lua"
  export HOME=$WE GA_JACK_PREFIX=$prefix
  export GA_CRONE_PORT=$((9999 + o)) GA_MATRON_PORT=$((8888 + o)) GA_SC_SERVER_PORT=$((57110 + o))
  export GA_FACE_URL=ws://127.0.0.1:$((5558 + o))   # matron's face link (portable builds)
  "$WE/norns/$B/crone/crone" > "$W/logs/crone.log" 2>&1 &
  echo $! > "$W/pids"
  sleep 1
  rm -f "$W/sclang.in"; mkfifo "$W/sclang.in"; (tail -f /dev/null > "$W/sclang.in" &)
  sclang -u $((57120 + o)) < "$W/sclang.in" > "$W/logs/sclang.log" 2>&1 &
  echo $! >> "$W/pids"
  sleep 8
  cd "$WE" && setsid nohup "$WE/norns/$B/ws-wrapper/ws-wrapper" "ws://127.0.0.1:$((5555 + o))" \
    "$WE/norns/$B/matron/matron" -l $((8888 + o)) -e $((57120 + o)) -c $((9999 + o)) -o $((10111 + o)) \
    > "$W/logs/matron.log" 2>&1 < /dev/null &
  echo $! >> "$W/pids"
  echo "norns $letter: REPL ws://127.0.0.1:$((5555 + o)), JACK names ${prefix}crone ${prefix}softcut ${prefix}SuperCollider"
  ;;
stop1)
  n=${3:?instance number}
  o=$((100 * n))
  letter=$(printf "\\$(printf '%03o' $((97 + n)))")
  pkill -f "$R/$letter/we/norns/" 2>/dev/null || true
  pkill -f "sclang -u $((57120 + o))" 2>/dev/null || true
  pkill -f "scsynth -u $((57110 + o))" 2>/dev/null || true
  sleep 2
  pkill -9 -f "$R/$letter/we/norns/" 2>/dev/null || true
  pkill -9 -f "scsynth -u $((57110 + o))" 2>/dev/null || true
  ;;
stop)
  pkill -f "$R/./we/norns/" 2>/dev/null || true
  pkill -f ws-wrapper 2>/dev/null || true
  pkill -f matron 2>/dev/null || true
  pkill sclang 2>/dev/null || true; pkill scsynth 2>/dev/null || true; pkill crone 2>/dev/null || true
  sleep 1; pkill jackd 2>/dev/null || true
  # matron ignores TERM while ws-wrapper is gone; make sure nothing keeps the ports
  sleep 2; pkill -9 -f "$R/./we/norns/" 2>/dev/null || true; pkill -9 scsynth 2>/dev/null || true
  ;;
esac

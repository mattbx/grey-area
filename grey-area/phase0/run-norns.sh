#!/bin/bash
# Boots the built norns headless: Xvfb, jackd (dummy driver, 48 kHz, 128 frames like the
# device), crone, sclang, then matron inside ws-wrapper on port 5555 as on the device.
# Usage: [NORNS_BUILD=build-portable] run-norns.sh <work dir>    (stop with: pkill -f ws-wrapper; pkill sclang; pkill scsynth; pkill crone; pkill jackd)
W=${1:?work dir}
B=${NORNS_BUILD:-build}   # waf out dir in the norns tree: build-portable for the portable build
WE=$W/we
mkdir -p $WE/dust/code $WE/dust/audio $WE/dust/data $WE/.local/share/SuperCollider/Extensions $W/logs
ln -sfn $W/norns $WE/norns
mkdir -p $WE/home && ln -sfn .. $WE/home/we   # some mods open "home/we/dust/..." relative to /, as on the device
cp $W/norns/sc/norns-config.sc $WE/.local/share/SuperCollider/Extensions/
# norns.version.update (checked against a script's norns.version.required) comes from ~/version.txt,
# which the device gets from each update: this tree's release number
cp $W/norns/grey-area/version.txt $WE/version.txt
# a --desktop build gets the SDL screen; without it, screen_update feeds the ssd1322 driver,
# which the face window (grey-area/face, ws://127.0.0.1:5558) shows
if grep -q "NORNS_DESKTOP = True" $WE/norns/$B/c4che/_cache.py 2>/dev/null; then
  printf "function init_desktop()\n  _boot.add_io('screen:sdl', {})\nend\ninit_desktop()\n" > $WE/matronrc.lua
else
  printf -- "-- no screen io: the face window shows the panel\n" > $WE/matronrc.lua
fi
export HOME=$WE DISPLAY=:99 QT_QPA_PLATFORM=offscreen QTWEBENGINE_DISABLE_SANDBOX=1 QTWEBENGINE_CHROMIUM_FLAGS=--no-sandbox
pgrep Xvfb >/dev/null || (Xvfb :99 -screen 0 800x600x24 > $W/logs/xvfb.log 2>&1 &)
jackd -d dummy -r 48000 -p 128 > $W/logs/jack.log 2>&1 &
sleep 2
$WE/norns/$B/crone/crone > $W/logs/crone.log 2>&1 &
sleep 1
rm -f $W/sclang.in; mkfifo $W/sclang.in; (tail -f /dev/null > $W/sclang.in &)
sclang < $W/sclang.in > $W/logs/sclang.log 2>&1 &
sleep 10   # the first boot adds the norns class paths; on a fresh home, restart sclang once
cd $WE && setsid nohup $WE/norns/$B/ws-wrapper/ws-wrapper 'ws://*:5555' $WE/norns/$B/matron/matron > $W/logs/matron.log 2>&1 < /dev/null &
sleep 8
tail -3 $W/logs/matron.log

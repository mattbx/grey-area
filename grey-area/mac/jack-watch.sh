#!/bin/sh
# jack-watch.sh <work dir> <jackd pid> - say so when JACK stops on its own (Grey Area)
#
# run-norns-mac.sh starts this next to jackd. When jackd ends, everything that makes sound
# (crone, softcut, scsynth) loses it, and nothing else says so: crone just fills its log with
# "failed to post a command (queue full, most likely)", engines stop loading and scripts hang
# at init. jack2's CoreAudio driver quits without a word in its log when the device's sample
# rate is changed under it (JackCoreAudioDriver.mm, DeviceNotificationCallback): its log ends
# with "Jack main caught signal 2".
#
# So when jackd goes, and run-norns-mac.sh didn't stop it (stop() leaves <work dir>/stopping
# first), this writes an ERROR line to logs/jack.log (red in `run-norns-mac.sh logs`), sets
# <work dir>/audio-status.json to "stopped" (the face window shows a banner from it) and, on
# macOS, posts a notification.
WE=$1
PID=$2
[ -n "$WE" ] && [ -n "$PID" ] || { echo "usage: jack-watch.sh <work dir> <jackd pid>" >&2; exit 2; }
while kill -0 "$PID" 2>/dev/null; do sleep 1; done
[ -e "$WE/stopping" ] && exit 0

AT=$(date '+%H:%M:%S')
{
  echo "grey-area: ERROR: jackd stopped on its own at $AT, so Grey Area has no sound and engines won't load."
  echo "  Most often its output device's sample rate was changed under it (in Audio MIDI Setup, or by"
  echo "  another app). Restart in the face's control bar, SYSTEM > RESTART, or run-norns-mac.sh restart"
  echo "  brings the sound back."
} >> "$WE/logs/jack.log"
printf '{"audio": "stopped", "at": "%s"}\n' "$AT" > "$WE/audio-status.json.tmp" \
  && mv -f "$WE/audio-status.json.tmp" "$WE/audio-status.json"
if [ "$(uname)" = Darwin ]; then
  osascript -e 'display notification "Sound stopped. Restart Grey Area to bring it back." with title "Grey Area"' \
    > /dev/null 2>&1
fi
exit 0

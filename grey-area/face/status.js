// @ts-check
// status.js - a banner on the face window when Grey Area's sound has stopped.
//
// When jackd quits on its own (most often its output device changed sample rate under it),
// crone, softcut and the engines have no sound, engines stop loading and scripts hang at init,
// while the screen keeps going as if nothing happened. grey-area/mac/jack-watch.sh notices and
// the run script's face server (grey-area/mac/face-server.py) reports it on /api/status; this
// polls that every 2 s and shows the banner until the next start. Served by any other static
// server, /api/status doesn't answer and nothing shows. Like files.js, it never sends norns
// events, so the norns stays exact.

const banner = /** @type {HTMLElement} */ (document.getElementById("audio-alert"));
const POLL_MS = 2000;

async function check() {
  try {
    const r = await fetch("/api/status", { headers: { "X-Grey-Area": "1" }, cache: "no-store" });
    if (!r.ok) return false; // not the run script's face server: stop asking
    const s = await r.json();
    if (s.audio === "stopped") {
      banner.textContent = `Sound stopped at ${s.at}: JACK quit, so engines won't load and scripts may hang. ` +
        "SYSTEM > RESTART brings it back (jack.log has the details).";
      banner.hidden = false;
    } else {
      banner.hidden = true;
    }
  } catch {
    // the server is restarting with Grey Area: keep asking
  }
  return true;
}

async function loop() {
  if (await check()) setTimeout(loop, POLL_MS);
}
loop();

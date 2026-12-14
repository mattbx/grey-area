# Several norns on one JACK server

For a table of several norns joined by a mixing hub. Can several Grey Area norns run at
once, on one JACK server, each its own set of processes, without leaking into each other? Yes: the M0 spike below showed it, and its
patches are on main, all off by default, so a plain Grey Area is unchanged.

On the Mac, with Grey Area running (norns a):

```
grey-area/run b start              # norns b beside it: REPL ws://127.0.0.1:5655, face link 5658
grey-area/run b status             # b stop, b restart; extra start|stop <n> for c and d
```

While norns b runs, the face page shows both, as two shields, A on the left of B to start with
(it asks the face server every 2 s; b gone for 20 s brings the one norns back). Each is a
device of its own on the canvas: drag its grab spot (top-right corner) to put it anywhere, and
Devices > Tidy layout in the bar puts everything back. Devices > norns > A and B starts b from
the page, and A stops it again. The bar's Audio menu changes the patch
too. Click a face to give it the keyboard; the pointer
plays whichever face it is on. Cables between the devices show the real wiring: the audio
patch (with the Mac's sound in and out as two jacks at the sides) and which norns the grid and
arc are plugged into. Drag a plug to another jack to rewire (the jacks that can take it light
up), or into empty space to unplug it; Escape puts it back. From the keyboard: Tab to a plug,
Enter, the arrow keys, Enter. The marks on each shield light up while its in or out is plugged. To tune
how a cable hangs, open `http://127.0.0.1:5557/?view=cables`. A page opened with `?matron=` or `?skin=` shows that one face only, for
example norns b's alone: `http://127.0.0.1:5557/?matron=ws://127.0.0.1:5658&skin=shield&name=B`.

Norns n gets its own home in `~/Library/GreyArea/norns-<letter>/we` (an older one in
`m0/<letter>` moves there on its next start), every port moved up by 100 n and a letter in
front of its JACK names. It shares your code and audio folders with norns a, so both see the
same scripts and tapes, but keeps its own `dust/data`: psets, settings and its last script.
The face page's bar buttons (restart, input, folders) still act on norns a.

Each norns has its own virtual grid and arc, with its own lights, so two scripts never draw
over each other. The page shows one of each, norns a's to start with, and sends keys and turns
to that one only. Move one over like a cable, and it stays
moved across restarts:

```
grey-area/run arc b                # the page's arc is norns b's
grey-area/run grid a               # the grid stays on norns a
```

Norns b's matron asks for its devices on 12112 (`GA_DEVICES_PORT`, set by `m0-mac.sh`), norns
a's on 12012. Norns c and d get none. The other norns' script keeps drawing to its own grid or
arc out of sight, so its lights are there the moment you switch back. `devices-check.py` checks
this against the face server with two stand-ins for matron.

Norns b's sound follows the audio patch, kept across restarts in norns a's settings:

```
grey-area/run patch                # the patch and its wires
grey-area/run patch a-into-b       # a plays into b, only b heard: b as a's insert effect
grey-area/run patch separate       # back to the default
```

| Patch | Wires | You hear |
| --- | --- | --- |
| `separate` (default) | each norns to the Mac's output | both, nothing crossing |
| `a-into-b` | a's output to b's input, only b to the Mac | a through b |
| `b-into-a` | the mirror | b through a |
| `a-into-b-dry` | a to b and to the Mac, b to the Mac | dry a and wet b |

The Mac's input (mic or interface) reaches norns a only, in every patch. With b off, a is
wired as usual whatever the patch. `patch.sh` changes only wires between crone, b-crone and
the Mac's first two ports, so ga-input and norns c and d keep theirs. crone wires itself to
the Mac each time it starts, so `grey-area/run b` (start, stop, restart) makes the patch's
wires again afterwards, and `grey-area/run restart` gets that through starting b. A switch
while both run fades (`patch-fade.py`): a JACK wire is all or nothing, so both norns' outputs
dip to silence (crone's output level glides 50 ms down), the wires change in the quiet, and the
levels glide back to what they were, about a tenth of a second in all. matron's settings aren't
touched. `GA_PATCH_FADE_MS=0 grey-area/run patch <name>` switches bare, which can click. The
page switches through `POST /api/patch?name=`, the same way. `a-into-b-dry` wants b's monitor down: b
passes a on dry as well, one block (2.7 ms) late, and the two comb. Norns c and d play to the
Mac's output, unless `GA_CRONE_NO_SYSTEM=1` keeps them off the system ports.

`patch-check.py` checks the wires and that sound follows them, against stand-ins for crone on
a dummy JACK server (no norns build needed), and that the fade leaves no step: a bare switch
steps by 0.5, a faded one by no more than the level's own glide (0.0014). `--break` makes apply
do nothing, and the checks fail.

The extra norns run on norns a's JACK server, so they can't outlive it. `grey-area/run stop`
saves each one's state and stops it before norns a; `grey-area/run restart` (and the bar's
restart) does the same, then starts the ones that were up again once norns a is back.
`grey-area/run b stop` saves b's state too, the way `grey-area/run stop` does for a.

Tapes: both norns number new tapes by looking at the shared tape folder, so two recordings
started in the same second could pick the same number. Start them a moment apart.

## What changed in norns (all default off: no env var, stock behaviour)

| Env var | Read by | Effect |
|---|---|---|
| `GA_JACK_PREFIX` | crone, matron, Crone.sc | prefix for JACK client names: `b-crone`, `b-softcut`, `b-SuperCollider`, `b-matron-clock` |
| `GA_CRONE_PORT` | crone, Crone.sc | crone's OSC port (stock 9999) |
| `GA_MATRON_PORT` | crone, Crone.sc | where crone and sclang send to matron (stock 8888) |
| `GA_SC_SERVER_PORT` | Crone.sc | scsynth's UDP port (stock 57110) |
| `GA_CRONE_NO_SYSTEM=1` | crone | don't wire crone to the system inputs and outputs (a hub will) |
| `GA_DEVICES_PORT` | matron | where it asks for Grey Area's virtual grid and arc (stock 12012) |

matron's existing flags (`-l -e -c -o`) cover its own ports. One fix was needed: matron
sent to sclang on a hardcoded 57120 instead of its `-e` port (`matron/src/osc.c`).

Why prefixes: JACK quietly renames a second client called `crone` to `crone-01`, and
Crone.sc then wires the second engine into the *first* norns by literal name.

## Scripts

- `m0-norns.sh` - start JACK (dummy driver, 48 kHz, 128 frames), start norns n (port
  block +100 per instance, letter prefix for n > 0), stop one, stop all.
- `m0_cut.lua` - listener script for B: softcut records B's input and plays it 1 s later.
- `m0-test.py` - A plays, B loops it: null, cable and unplug phases, then click lag.
- `m0-checks.py` - the review's checks: no direct path, ports, cross-talk, latency, load.
- `m0-restart.py` - restart A while B passes a sine; B must not change by one sample.
- `devices-check.py` - each norns its own virtual grid and arc, one shown on the page.
- `patch.sh` - the audio patch between norns a and b (`grey-area/run patch`); `patch-check.py`
  checks it against crone stand-ins on a dummy JACK server.

```
R=/tmp/m0
M0_JACKD_OPTS=-S bash m0-norns.sh jack $R
GA_CRONE_NO_SYSTEM=1 bash m0-norns.sh start $R 0
GA_CRONE_NO_SYSTEM=1 bash m0-norns.sh start $R 1
python3 m0-test.py $R
python3 m0-checks.py $R
python3 m0-restart.py $R
bash m0-norns.sh stop $R
```

`m0-norns.sh` gives each norns the scripts the checks load (`grey-area/scripts/hello` and
`m0_cut.lua`), and `m0-test.py` puts the pair back as it found it, so the three run in any
order.

## Results (cloud, 27 Nov 2026: Ubuntu 24.04 x86-64, dummy driver, `jackd -S`)

Run again from main on 28 Nov 2026, with the same results: 6/6 checks, the restart check
passed (0 of 1,920,000 samples off), click lag 48123 on all 6 clicks.

Each answer was stated before the run.

| Check | Expected | Measured |
|---|---|---|
| null, no cable | B silent | -999 dB (exact zeros) |
| cable A into B | A's sound in B, 1 s late | B -26.9 dB, A -28.5 dB; peak B/A +1.50 dB (stock input-to-softcut gain) |
| unplug | B silent once the loop empties | -116 dB |
| click lag through softcut | 48000 + 0..128 | 48123 on all 6 clicks |
| no direct path | nothing on system ports | none |
| ports | two disjoint sets | A 8 ports, B 7, shared none |
| cross-talk, engine | B plays, A unchanged | A synths 8 -> 8 and silent; B 8 -> 13, -28.2 dB |
| cross-talk, control | B's output 0 silences B only | A -28.3 -> -28.7 dB, B -> -999 dB |
| latency, monitor path | 0 samples | 0 on all 6 |
| latency, softcut path | loop + 0..128 | +123 on all 6 (one block, less 5) |
| restart A while B plays | B = gain x sine at every sample | 0 of 1,920,000 samples off; residual -91 dB (the 16-bit recording's floor); A rewired to its own crone |

Load with both norns playing (resident memory, CPU of one core, x86 cloud):

| Process | RSS MB | CPU % |
|---|---|---|
| jackd (shared) | 129 | 2.7 |
| crone | 257 | 4.2 |
| matron | 227 | 4.5 |
| sclang | 211 | 0.2 |
| scsynth | 128 | 4.2 |
| **per norns** | **about 823** | **about 13** |

JACK DSP load: mean 21.3 %, max 57.5 % (6 readings). softcut's two buffers are 128 MB of
crone's 257 MB, which is why crone is the biggest.

## Findings

- **Async JACK jitters cross-client latency by one period.** With stock `jackd` (async)
  the click lag through B wandered 47995 / 48123 / 48251 (+-128) from run to run; with
  `jackd -S` (sync) it was 48123 every time. A hub that lines up parallel paths needs
  sync mode, or it will comb-filter differently on every launch.
- **Never `capture_output` a script that starts daemons.** `m0-norns.sh start` leaves
  children holding the pipe, so `subprocess.run(..., capture_output=True)` waits forever.
  Send output to DEVNULL or a file (same gotcha as `run-norns.sh`).
- **matron ignores SIGTERM once ws-wrapper is gone**, and an old matron keeps the REPL
  port, so the next norns can't connect. `stop` ends with `pkill -9`.
- **The cloud can't answer the dropout question.** The dummy driver logs a "timer xrun"
  whenever a cycle ends after its wall-clock slot: 16 a minute with an empty jackd, 104 a
  minute with two norns playing. Yet B's output matched the sine at every sample in both
  40 s windows, because a late cycle on the dummy driver still delivers all its audio. On
  a real interface a late cycle is a dropout, so the 104 a minute is a warning to measure
  on the Mac, not a result.

## On the Mac (the other half of M0)

`m0-mac.sh` starts norns b, c and d beside a running Grey Area and counts dropouts with
`xrun-count.c`, a small JACK client: jackd doesn't log every xrun without `-v`. In the cloud
it counted 8 xruns where the dummy driver logged 8 over the same 20 s.

```
cd <grey-area clone> && git fetch origin claude/project-thread-g0s4l8 && git checkout claude/project-thread-g0s4l8
source grey-area/mac/env-mac.sh && python3 $WAF build      # the multi-instance patches
grey-area/run restart                                      # norns a on the new build
grey-area/tabletop/m0-mac.sh run 10                        # about 45 min, unattended
```

`run` plays 2, 3 and 4 norns with hello's tune on for 10 minutes each, then 4 idle, and
writes one line per step to `~/Library/GreyArea/m0/results.txt`: xruns, the longest late
cycle, JACK's DSP load, and memory and CPU for all norns processes. The `dropouts` part was
tried in the cloud against two norns (it found both, played hello on both, and counted).

## Not checked here

- Anything on the Mac: real-time scheduling with ~8 more RT threads per norns, CoreAudio,
  30-minute dropout runs at 2, 3 and 4 norns. That is the other half of M0.
- Sound by ear. The checks are numbers only.

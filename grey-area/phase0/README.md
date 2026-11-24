# norns emulator - phase 0 kit

The reference rig from the plan (project files `research/norns-emulator-plan.md`), phase 0: stock norns `v2.9.4` (release 260102, as on the reference device) built and booted off the device, and a parity driver that runs the same scripted scenario on the real norns and on the build, then compares the screens.

Now part of Grey Area (this repo). A copy also lives in project files `norns-emu/phase0/`. The kit is our own code; the patch is a diff against monome's GPL-3 sources, and the same change is a commit on this repo's branch.

## What's here

| Path | What |
| --- | --- |
| `build-norns.sh` | Builds norns v2.9.4 in desktop mode on Ubuntu 24.04 x86_64 (a cloud thread), linked against Cairo 1.16.0 and FreeType 2.10.4 built from source, then runs norns' own tests |
| `patches/norns-v2.9.4-portable-build.patch` | The only source change: lets matron build off ARM (section "Build findings") |
| `run-norns.sh` | Boots it headless: Xvfb, JACK dummy driver at 48 kHz / 128 frames, crone, sclang, matron inside `ws-wrapper` on port 5555, the same REPL socket maiden uses on the device |
| `parity.py` | The driver. Standard library Python only. `run` plays a scenario and saves screenshots, fetched files and the REPL log; `compare` diffs two runs' screens pixel by pixel |
| `audio_compare.py` | Analyses audio runs (needs numpy): `report` for one run, `compare` for two |
| `scenarios/menu.json` | System menu with no script loaded |
| `scenarios/audio.json` + `scenarios/lua/parity_audio.lua` | Audio and timing: PolyPerc notes and softcut playback recorded through the tape, Lua clock and metro timing, the device's JACK facts |
| `scenarios/photo.json` + `scenarios/lua/parity_photo.lua` | Leaves a still test pattern on the screen, for photos |
| `scenarios/draw.json` | Direct drawing: the 16 levels, lines with aa off and on, norns.ttf text at whole, half and 3/8 pixel positions |
| `runs/cloud-c116/` | The cloud build's runs of both scenarios (Cairo 1.16), ready to compare against the device |
| `runs/device-menu/`, `runs/device-draw/` | The device's own runs of both screen scenarios (the reference norns, 260102): the reference the builds are compared against |
| `runs/device-audio/`, `runs/cloud-audio-1/` | The audio scenario on the device and in the cloud; `runs/device-vs-cloud-audio.txt` is the comparison (a second cloud take, the null case, stayed in project files) |
| `runs/cloud-c118-draw/` | The same draw run on Ubuntu's Cairo 1.18, kept to show the difference |
| `text-118-vs-116.png` | That difference, side by side |

## Results so far (2026-11-23, cloud)

- **Build:** stock v2.9.4 doesn't build with `--desktop` on x86 as shipped (details below). With the patch and build flags: `matron`, `crone`, `ws-wrapper`, `maiden-repl` all build.
- **norns' own tests:** C tests 10 of 10 pass (`waf test`: crone, peak meter, matron, clocks, JACK client). Lua tests 107 of 107 pass (`test-lua.sh`).
- **Boot:** the whole stack comes up: crone, sclang 3.13.0 with scsynth (`/crone/ready`, engines PolySub, SimplePassThru, PolyPerc, TestSine), matron with the system Lua, the menu, and the websocket REPL.
- **Screens:** the parity driver captures 13 screens. Between Ubuntu's Cairo 1.18 and the device's 1.16, the menu and the shape screens are identical, and **only text at fractional positions differs (150 px)**: 1.18 draws it bold, 1.16 draws it crisp and one pixel along. That is the Weft finding again, now seen inside real matron, and why the build links 1.16.

- **Null case:** a second cloud run of both scenarios is identical to the first (13 of 13 screens), so the driver itself is deterministic.
- **Device run (2026-11-23, the reference norns, 260102, run from the test Mac): all 13 screens identical to the cloud build, 0 pixels different.** That includes the 16 levels, aa-on lines and circle, and norns.ttf text at half and 3/8 pixel positions, so the cloud build with Cairo 1.16.0 and FreeType 2.10.4 draws exactly what the device draws. Menu behaviour matches too (the first E2 detent on the home menu doesn't move the selection on either side).
- **First device run lesson:** the first attempt differed on every screen, and none of it was drawing. A running norns keeps menu state between sessions: the stats view (K2 on the home menu), the remembered home position, and the open panel (the MIX page redraws its meters continuously and painted over the test drawing). The scenarios now reset that state first, and the draw scenario loads an empty test script (`dust/code/parity/parity.lua`) and closes the menu before drawing, then clears the script at the end.

## Audio and timing (2026-11-23, device and cloud)

`scenarios/audio.json` loads a test script (engine PolyPerc), mutes the outputs and records through crone's tape, which taps the mix before the output level, so nothing is heard. Cleanup clears the script and runs `params:bang()`, which re-applies the device's own mix (it lives in `norns.state.mix`, which the test never touches). On the reference norns it came back as before: output -7.57 dB, reverb on, compressor off.

- **softcut: bit-identical, device vs cloud.** A 0.5 s burst of integer noise played at rates 1, 0.5, -1 and 1.37: every sample of all four passes matches (0 LSB of 24-bit). At rates 1 and -1 the output is the noise itself times 0.707099 (centre pan), residual -130 dB, so the interpolation passes whole samples through untouched.
- **Engine (PolyPerc in scsynth): -134 dB residual**, 99.5 % of samples bit-identical; the rest differ by about 1 LSB of 24-bit (ARM vs x86 floating point and maths library). Every note is bit-identical to every other note in the same run, on both sides.
- **Note onsets land on JACK periods.** Notes 200 ms apart arrive 200.000 or 202.667 ms apart (that is 9600 or 9728 samples: whole 128-frame periods), sd 1.2 ms on the device, and always at sample 1 of a 64-sample control block. So command-to-sound jitter is one JACK period, and the emulator should reproduce it by delivering commands at period boundaries, not by adding random jitter.
- **Lua timing.** `clock.sleep(0.01)` wakes every 10.674 ms on average (sd 0.05): sleep doesn't correct for its own overshoot, so loops built on it run slow by about 0.67 ms per wake on the device (0.88 in the cloud). `metro` at 10 ms averages 10.000 ms (sd 0.025) with no drift. The emulator has to keep both behaviours.
- **JACK on the device:** `jackd -R -P 95 -d alsa -d hw:sndrpimonome -r 48000 -n 3 -p 128 -S -s`. ALSA period 128, buffer 384, **S16_LE (16-bit) at the codec** both ways. JACK reports 384 frames (8 ms) playback and 128 frames (2.7 ms) capture latency, so 10.7 ms round trip before the codec's own converter delay. Measuring that needs a cable from output to input; optional.
- **Device:** Raspberry Pi Compute Module 3+, 4 cores, armv7l, kernel 5.10.92, governor `performance`.
- **Cloud caveats:** the null case (two cloud runs) is bit-identical for softcut. In one cloud engine take a single 128-frame period came out wrong (scsynth missed its deadline, since containers get no real-time scheduling). The device take has no such glitch. The reference norns' installed mods (fx mods) didn't change the result.

```sh
python3 parity.py run scenarios/audio.json --host norns.local --out runs/device/audio
python3 audio_compare.py report runs/device/audio
python3 audio_compare.py compare runs/device/audio runs/cloud-audio-1
```

Still open in phase 0: photos of the screen (`scenarios/photo.json` puts a test pattern up and leaves it there), and optionally the hardware round trip with a loopback cable.

## Portable build (2026-11-23, cloud)

The branch adds a portable platform layer to matron (`./waf configure --portable`, on by default on macOS): no ALSA, udev, evdev, gpiod or Linux-only sleep calls, with CoreMIDI and IOKit backends for the Mac and a plain fallback elsewhere. Built in the cloud with `--desktop --portable --psleep-fallback` (the fallback stands in for the Mac's `mach_wait_until`):

- **Screens:** 13 of 13 identical to the device run, 0 px.
- **Audio:** softcut bit-identical to the device, PolyPerc -134 dB, the same as the stock build.
- **`refresh()` now fires** (about 60 Hz). The stock desktop build never calls a script's `refresh()`, because the 60 Hz tick comes only from the OLED driver thread, which quits when there's no SPI device. The portable driver keeps the thread and records the panel state instead of sending it.
- **Tests:** norns' C tests pass apart from `test_matron_clocks_clock_internal`, which is flaky upstream too (the stock build fails it 8 runs in 20, the portable one 3 in 20).
- **Not compiled yet:** the Darwin-only files (CoreMIDI, IOKit, mach sleep). That needs the Mac.

## Run it against your norns (Mac)

The norns on the same network, booted as normal. The scenario clears the loaded script, plays menu keys, and writes screenshots to `dust/data/parity/` on the norns.

```sh
# copy the kit from project files to the Mac, then:
cd phase0
python3 parity.py run scenarios/menu.json --host norns.local --out runs/device/menu
python3 parity.py run scenarios/draw.json --host norns.local --out runs/device/draw
python3 parity.py compare runs/device/menu runs/cloud-c116/menu --diff runs/diffs/menu
python3 parity.py compare runs/device/draw runs/cloud-c116/draw --diff runs/diffs/draw
```

`run` reads each screenshot back through the same REPL connection (matron prints the PNG as hex), so no ssh or password is needed. `--fetch scp` uses `scp we@norns.local:...` instead.

`compare` prints `same` or the number of differing pixels per screen, writes a white-on-black diff PNG for any that differ, and exits 1 if anything differs.

What to expect: `draw` should be identical, including the text (if the device's 1.16 matches our 1.16). `menu` should be identical except possibly where the menu shows live values; none of the home screens in this scenario do, so any difference there is a real finding.

## Build findings (v2.9.4 off the device)

1. **`-mfpu=neon` is unconditional** in `matron/wscript` (a 32-bit ARM GCC flag). Fails on x86 and on clang arm64. Patched: only with `--release`.
2. **The OLED driver uses NEON intrinsics** unconditionally (`ssd1322.c`, `arm_neon.h`). Patched: a plain C fallback with the same maths (green channel, or the 64/160/32 luminance mix for colour images, then the doubled upper nibble), used only when NEON isn't available. On ARM, including Apple Silicon, the original NEON code still runs.
3. **The bundled waf 2.0.14 needs Python older than 3.11.** Used waf 2.0.27 instead; it reads the same wscripts unchanged.
4. **Newer toolchains are stricter than the device's** (GCC 13 vs bullseye's 10): `-Werror` trips on fortify warnings, and `BufDiskWorker.h` relies on `<string>` arriving through another header. Handled with build flags, no source change.
5. **`device_hid.c` includes `glib.h`** without a configure check; needs `libglib2.0-dev` and its include path.
6. **Ubuntu's Cairo is 1.18.** Text at fractional positions differs from the device. Build 1.16.0 and FreeType 2.10.4 from source (checksums in `build-norns.sh`). pixman stays Ubuntu's 0.42 (the device has bullseye's 0.40); no difference seen yet, worth keeping in mind.
7. **The official desktop screen (`screen:sdl`) draws through a 16-bit RGB565 surface** and skips the panel's grey mapping. Screenshots here come from `screen_export_screenshot`, which reads matron's real 8-bit Cairo surface, so they are exact on both sides.
8. **JACK in a container has no real-time scheduling**, so the dummy driver reports xruns. Fine for screens and Lua; audio and timing tests need the Mac or another approach.

## Writing scenarios

JSON with `name`, `about` and `steps`. Steps: `{"lua": "..."}`, `{"key": [n, z]}`, `{"enc": [n, delta]}` (one per detent), `{"wait": s}`, `{"print": "expr"}`, `{"shot": "name"}`. Before every scenario the driver turns encoder acceleration off and sets sensitivity to 1, because acceleration depends on the time between ticks, which differs between the device and a scripted run.

Keys and encoders go in through `_norns.key` and `_norns.enc`, the same Lua entry points the hardware events reach, so the system menu and scripts handle them as real presses. What this skips is the C side of the hardware input (debounce and the encoder glitch filter in `gpio.c`).

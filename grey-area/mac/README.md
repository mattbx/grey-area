# Grey Area on the Mac

How the macOS build was set up on Matt's Mac (macOS 27.0.1, arm64, Apple clang 21, Homebrew 7), and what it matches. Everything except Homebrew packages goes into a private prefix, so nothing system-wide changes and Matt's own SuperCollider.app is untouched:

```
~/Github/audio-apps/grey-area-deps/          sources, waf 2.0.27, logs, reports (mac-build-N.md)
~/Github/audio-apps/grey-area-deps/prefix    $P: everything we build
~/Github/audio-apps/grey-area-deps/we        the emulator's HOME (dust/, matronrc.lua, logs/)
```

## Dependencies

Homebrew: `pkg-config liblo nanomsg libsndfile jack sdl2 pixman libpng ncurses findutils coreutils` (and meson for jack-example-tools).

Built into `$P`, at the device's versions where it matters for pixels or sound:

| What | Version | Notes |
| --- | --- | --- |
| FreeType | 2.10.4 | `--without-harfbuzz --without-brotli --without-bzip2 --without-png` |
| fontconfig | 2.13.1 | Against our FreeType, macOS's expat. Configure with `CPPFLAGS="-include AvailabilityMacros.h"`: its fcatomic.h checks a macro today's SDK no longer defines and otherwise does a 32-bit compare-and-swap on 64-bit pointers (fc-cache segfaults). Built here because Homebrew's fontconfig would load a second FreeType into matron |
| Cairo | 1.16.0 | Same configure flags as `phase0/build-norns.sh`, against our fontconfig and FreeType |
| Lua | 5.3.6 | `make macosx`, `make install INSTALL_TOP=$P`, plus a hand-written `lua53.pc` |
| libmonome | 1.4.11 | Its own waf, run with python3 |
| SuperCollider | 3.13.0 (tag `Version-3.13.0`, 3188503) | JACK build, see below |
| jack-example-tools | 4 | For `jack_connect`, `jack_lsp`, `jack_disconnect` (Homebrew's jack ships only jackd); Crone.sc calls jack_connect |

## SuperCollider 3.13.0 on JACK

The device runs scsynth on JACK, and so must we (SuperCollider.app uses CoreAudio).

```
cmake -DCMAKE_INSTALL_PREFIX=$P -DCMAKE_PREFIX_PATH=/opt/homebrew -DCMAKE_BUILD_TYPE=Release \
  -DAUDIOAPI=jack -DSC_QT=OFF -DSC_IDE=OFF -DSUPERNOVA=OFF -DSC_EL=OFF -DSC_VIM=OFF -DSC_ED=OFF \
  -DSC_ABLETON_LINK=OFF -DNO_X11=ON -DENABLE_TESTSUITE=OFF -DSC_HIDAPI=OFF -DINSTALL_HELP=OFF \
  -DCMAKE_POLICY_VERSION_MINIMUM=3.5 ..
```

- Two edits to SC's bundled Boost 1.74, both upstream Boost fixes, no SC code changed: Boost commit 50a1eae (numeric_conversion, in Boost 1.81; clang 21 rejects out-of-range enums in `mpl::integral_c`), and the `that_=x.that` typo in `future.hpp` (`x.that_`). The patch is `grey-area-deps/sc-3.13.0-boost-clang21.diff` on the Mac.
- On macOS, SC's CMake installs the class library only inside the Qt IDE bundle, so SCClassLibrary is copied into `SuperCollider.app/Contents/Resources` by hand, without the GUI and Ableton folders (as the Linux install leaves them out).
- `$P/bin/sclang` and `$P/bin/scsynth` are small wrapper scripts, not symlinks: sclang run through a symlink can't find its class library.

## Build and run

```
source grey-area/mac/env-mac.sh
python3 $WAF configure --portable -o build-mac      # no --desktop yet: SDL windows need the main thread on macOS
python3 $WAF build
python3 $WAF test
grey-area/phase0/run-norns-mac.sh                   # jackd (CoreAudio), crone, sclang + scsynth, matron; REPL on localhost:5555
open http://127.0.0.1:5557                          # the face window (grey-area/face/README.md)
grey-area/phase0/run-norns-mac.sh "" stop
```

To get a stack sample without turning on Developer Mode, re-sign matron with the `com.apple.security.get-task-allow` entitlement (`codesign -s - -f --entitlements <plist> build-mac/matron/matron`); `sample <pid> 3` then works. Any rebuild drops the entitlement.

## Sound

`run-norns-mac.sh` runs JACK on CoreAudio, output only, through the Mac's default output (`GA_JACK_DEVICE=<name>` picks another; `jackd -d coreaudio -l` lists them). The microphone stays closed by default, since it picks up typing and touches on the Mac: norns' inputs are then silent. `GA_MIC=on` opens the default input as well (macOS may ask to let Terminal use the microphone). `GA_AUDIO=dummy` gives the silent dummy driver, which the parity runs use, so the audio references stay comparable.

For a quick check, SELECT > GREY-AREA-HELLO (`grey-area/scripts/hello`, copied into dust at each boot) plays PolyPerc: K2 plays a note, K3 starts a little tune, E2 sets the pitch and E3 the brightness.

crone used to abort unless JACK had two physical inputs; it now connects what there is (none, or the one channel of a Mac's built-in microphone).

## Results (2026-11-23)

- C tests 10 of 10, Lua tests all pass.
- Screens: menu 10 of 10 and draw 3 of 3 identical to Matt's norns, 0 px, text included.
- Audio: softcut bit-identical to the device at rates 1, 0.5, -1 and 1.37. PolyPerc within 1 LSB of 24-bit (residual -124 dB, 95.1 % of samples bit-identical). Note onsets land on JACK periods as on the device (sd 1.27 ms vs 1.23).
- Idle CPU: matron 0.5 %, crone 1.6 %, scsynth 0.5 %, jackd 0.4 %.

## Open

- **Lua timing jitter.** `clock.sleep(0.01)` sd 0.41 ms (device 0.049), metro at 10 ms sd 2.03 ms, range 5.5-14.9 ms (device 0.025). A 16.67 ms `mach_wait_until` takes about 23 ms. Likely macOS timer coalescing on ordinary threads; thread QoS or real-time policy for the timing threads is the next design step.
- The face window (`grey-area/face`) is a browser page for now; a native window around it comes later.
- SLEEP, RESET, RESTART, the update screen and the password screen do nothing: norns runs them through sudo (`shutdown now`, `systemctl restart`, ...), and `run-norns-mac.sh` puts `grey-area/mac/bin/sudo` first on PATH, which refuses them with a line in `logs/matron.log`. Without it, sudo asks for the Mac's password in the terminal, and SLEEP would shut the Mac down. Making SLEEP stop the emulator and RESET restart it is a later step.
- `nmcli: command not found` from the WIFI status check (harmless).
- Seen once: `clock.lua:62: bad argument #1 to 'resume'` after a script clear; looks like a stale clock resume, probably not Mac-specific.

# Grey Area on the Mac

## Set up and run

```
grey-area/mac/setup.sh        # once: checks the tools, installs Homebrew packages, builds the rest
grey-area/run                 # start; then open http://127.0.0.1:5557
grey-area/run status          # what's running, one line per part
grey-area/run stop            # saves norns' state first; restart does stop then start
```

`setup.sh` needs the Command Line Tools (`xcode-select --install`) and Homebrew (brew.sh); it says so if either is missing. It runs in numbered steps, each with a spinner while it builds and its output in a log. Steps whose build counts its progress (SuperCollider, sc3-plugins, jack-example-tools, Grey Area) show a bar too. A step that fails shows its error lines and its log in a card. Run it again after fixing that: finished steps are skipped. The first run takes a while, most of it SuperCollider. A run longer than a minute ends with a sound and a notification (`GA_QUIET=1` turns them off). When it's done it asks whether to start Grey Area, and starts it after 15 seconds if nobody answers. `setup.sh --check` lists what is done and what is left without changing anything. gum (`brew install gum`) is optional: it only draws that question's buttons. The banner, bars and cards use soft colours from the face page; when the output isn't a terminal or `NO_COLOR` is set there is no colour, and when it isn't a terminal, plain lines only.

`grey-area/run` is `grey-area/phase0/run-norns-mac.sh` under a shorter name (`grey-area/run help` lists its commands). The old name works as before, so `run-norns-mac.sh "" restart` and `grey-area/run restart` are the same thing. A start prints one line per part (JACK, crone, SuperCollider, matron, face, maiden) with a tick or a cross once norns has finished starting, then the face page's address. Only one Grey Area can run at a time, since they share ports: a start first checks them (TCP 5555 to 5559, UDP 8888, 9999 and 10111) and, if another copy (one with a different work dir, say) or another app holds one, names it and starts nothing, rather than leaving matron or crone to die with "cannot find free port". `status` names it too.

## Where things go

Everything except Homebrew packages goes into Grey Area's own folder, so nothing system-wide changes and the Mac's own SuperCollider.app is untouched (`grey-area/mac/paths.sh` has the details):

```
~/Library/GreyArea/            GA_HOME (set it to move all three)
~/Library/GreyArea/prefix      GA_PREFIX, $P below: everything setup.sh builds
~/Library/GreyArea/src         sources setup.sh downloads and builds
~/Library/GreyArea/logs        setup's logs, one folder per run (waf-2.0.27 sits next to it)
~/Library/GreyArea/we          norns' home, HOME for matron, crone and sclang (logs/, settings/)
~/Documents/Grey Area          GA_USER_DIR: your norns files, norns' dust (see "Your files and setup")
```

**norns' home can't be used as is if its path has any of `- % ( ) [ * + ?` or a space.** The nb library, which many scripts carry, builds a Lua pattern from that path, where those characters are magic, and norns' own Lua hands paths to the shell unquoted (`os.execute("mkdir -p " .. path)`), so a space splits them. A macOS username with a hyphen in it puts one in `~/Library/GreyArea`. So `run` makes a link to such a home from a clean folder outside your home folder, `/Users/Shared/GreyArea/<user id>_<number>` (`GA_LINK_DIR` moves it), and runs norns from the link: matron, crone and SuperCollider only ever see the link's path. It refuses to start only if it can't make the link, and says why. Your files stay where they are.

Installs from before this layout kept everything in a `grey-area-deps` folder next to the clone. That prefix keeps working where it is (its libraries have its path built in, so it can't move), as long as `~/Library/GreyArea` has no prefix of its own. Its norns home is moved into `~/Library/GreyArea/we` at the next start (a copy still running from it is stopped first), and SuperCollider's `sclang_conf.yaml` is written again for the new path: the old one, set aside as `sclang_conf.yaml.before-move`, still lists the old folders, and sclang would find every norns class twice.

## Dependencies

What `setup.sh` does, step by step, for building by hand or when a step needs a closer look. It was first worked out on the test Mac (macOS 27.0.1, arm64, Apple clang 21, Homebrew 7).

Homebrew: `pkg-config liblo nanomsg libsndfile jack pixman libpng ncurses readline findutils coreutils`, meson for jack-example-tools, cmake for sc3-plugins and mi-UGens, go and yarn for maiden.

The face window's page is TypeScript built with Vite, so it also needs Node.js 22.12 or later and pnpm (`brew install node pnpm`). The run script builds it when it changes; see `grey-area/face/README.md`, "Building the page".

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
| sc3-plugins | 3.13.0 (tag `Version-3.13.0`) | Community UGens the norns image installs too; many engines need them. `grey-area/mac/build-sc3-plugins.sh`, see below |
| mi-UGens | commit 762548f | Mutable Instruments UGens (MiPlaits, MiClouds...) that mods like emplaitress and fx_grains need; on the device the mods fetch a Linux copy themselves. `grey-area/mac/build-mi-ugens.sh`, see below |

## SuperCollider 3.13.0 on JACK

The device runs scsynth on JACK, and so must we (SuperCollider.app uses CoreAudio).

```
cmake -DCMAKE_INSTALL_PREFIX=$P -DCMAKE_PREFIX_PATH=/opt/homebrew -DCMAKE_BUILD_TYPE=Release \
  -DAUDIOAPI=jack -DSC_QT=OFF -DSC_IDE=OFF -DSUPERNOVA=OFF -DSC_EL=OFF -DSC_VIM=OFF -DSC_ED=OFF \
  -DSC_ABLETON_LINK=OFF -DNO_X11=ON -DENABLE_TESTSUITE=OFF -DSC_HIDAPI=OFF -DINSTALL_HELP=OFF \
  -DCMAKE_POLICY_VERSION_MINIMUM=3.5 ..
```

- Two edits to SC's bundled Boost 1.74, both upstream Boost fixes, no SC code changed: Boost commit 50a1eae (numeric_conversion, in Boost 1.81; clang 21 rejects out-of-range enums in `mpl::integral_c`), and the `that_=x.that` typo in `future.hpp` (`x.that_`). The patch is `grey-area/mac/patches/sc-3.13.0-boost-clang21.diff`. The cmake line above also needs `-DCMAKE_CXX_FLAGS="-D_LIBCPP_ENABLE_CXX17_REMOVED_UNARY_BINARY_FUNCTION"` for today's libc++.
- On macOS, SC's CMake installs the class library only inside the Qt IDE bundle, so SCClassLibrary is copied into `SuperCollider.app/Contents/Resources` by hand, without the GUI and Ableton folders (as the Linux install leaves them out).
- `$P/bin/sclang` and `$P/bin/scsynth` are small wrapper scripts, not symlinks: sclang run through a symlink can't find its class library.

## Build by hand

`setup.sh` does all of this; for working on Grey Area's own code:

```
source grey-area/mac/env-mac.sh                     # bash or zsh
python3 $WAF configure --portable -o build-mac      # no --desktop yet: SDL windows need the main thread on macOS
python3 $WAF build
python3 $WAF test
grey-area/run                                       # jackd (CoreAudio), crone, sclang + scsynth, matron; REPL on localhost:5555
open http://127.0.0.1:5557                          # the face window (grey-area/face/README.md)
open http://127.0.0.1:5559                          # maiden (see "maiden" below)
```

While you test, `grey-area/run logs` in a second Terminal follows every log at once (matron, sclang, crone, jack, maiden, face and lifecycle), each line labelled, errors in red and warnings in yellow; `logs --errors` shows only those. Logs are in `~/Library/GreyArea/we/logs`, and each start moves the last run's into `logs/previous`, so a restart doesn't wipe what went wrong.

To check every installed script at once, run `grey-area/run sweep` with Grey Area running (`sweep benjolis awake` checks only those). It loads each script in turn, waits for its engine, and lists what failed and why: a Lua error, an engine that never reported back (usually a missing UGen class), an sclang error, or an engine that isn't installed. A hung engine blocks every later one, so the sweep restarts Grey Area without saving when that happens. At the end it loads the script you had, and the report is also in `logs/sweep.txt`. It says nothing about how a script sounds.

Starting it while it is already running stops the running copy first (saving its state), so there is only ever one. Only one start, stop or restart runs at a time: a second one, say a menu RESTART while you start it by hand, says so and does nothing.

To get a stack sample without turning on Developer Mode, re-sign matron with the `com.apple.security.get-task-allow` entitlement (`codesign -s - -f --entitlements <plist> build-mac/matron/matron`); `sample <pid> 3` then works. Any rebuild drops the entitlement.

## Sound

`run-norns-mac.sh` runs JACK on CoreAudio, output only, through the Mac's default output as it is at start (`GA_JACK_DEVICE=<name>` picks another, by its name in Sound settings or the UID `jackd -d coreaudio -l` lists). It hands JACK the device's UID, found by `grey-area/mac/audio-device.c` (built into `<work dir>/bin` on first use): JACK's own default would open the default input as well whenever it is a different device. Switching the output in Sound settings while Grey Area runs doesn't move or stop it; restart to follow the new output. The input stays closed by default, since the Mac's own microphone picks up typing and touches: norns' inputs are then silent. `GA_MIC=on` opens macOS's default input as well, whichever device Sound settings > Input names (macOS may ask to let Terminal use the microphone; expected to ask for an interface too, as macOS treats every input alike, but not yet checked); the Input menu on the face's control bar does the same and remembers it (in `<work dir>/settings/mic`), restarting Grey Area with it; at a start from the terminal, `GA_MIC` on the command line wins over the saved setting. The variable and the file keep the old name, mic, so settings saved before the rename still apply. `GA_AUDIO=dummy` gives the silent dummy driver, which the parity runs use, so the audio references stay comparable.

For a quick check, SELECT > GREY-AREA-HELLO (`grey-area/scripts/hello`, copied into dust at each boot) plays PolyPerc: K2 plays a note, K3 starts a little tune, E2 sets the pitch and E3 the brightness.

If JACK stops while Grey Area runs (it quits when its device's sample rate is changed, in Audio MIDI Setup or by another app), `grey-area/mac/jack-watch.sh` notices: an ERROR line in `jack.log`, a red banner on the face and a notification. Until a restart there's no sound, engines don't load and scripts can hang at init. Restart in the face's control bar, SYSTEM > RESTART, or `run-norns-mac.sh restart` brings it back.

crone used to abort unless JACK had two physical inputs; it now connects what there is (none, or the one channel of a Mac's built-in microphone).

## sc3-plugins

The norns image installs sc3-plugins next to SuperCollider, and many engines use its UGens (Benjolis needs `PulseDPW`, for one). Without it such an engine fails to build, never reports back, and its script sits on "loading..." for good; every script loaded after it hangs too, until a RESTART, exactly as on the device. `setup.sh` builds it; to build it on its own:

```
grey-area/mac/build-sc3-plugins.sh     # about a minute; needs cmake (brew install cmake)
```

It clones sc3-plugins at tag `Version-3.13.0` into `src/sc3-plugins` next to the prefix, compiles it against the SuperCollider 3.13.0 source already in `src/sc-3.13.0`, and installs it in `$P/sc3-plugins`. The run script links that folder into SuperCollider's Extensions folder at each start, so restart Grey Area after building. Without it the run script says so at start.

## mi-UGens (for mods)

Popular mods use Volker Boehm's SuperCollider ports of Mutable Instruments modules: emplaitress (Plaits, as an nb voice) and fx_grains (Clouds), for two. They aren't in the norns image: on the device each of those mods downloads a ready-built Linux copy into `/home/we/.local/share/SuperCollider/Extensions` the first time it starts. That can't work on a Mac, so `setup.sh` builds them; on their own:

```
grey-area/mac/build-mi-ugens.sh     # a minute or two; needs cmake (brew install cmake)
```

It clones mi-UGens at commit 762548f (the build those mods install on the device) into `src/mi-UGens`, compiles it against the SuperCollider 3.13.0 source, and installs it in `$P/mi-UGens`, which the run script links into SuperCollider's Extensions folder at each start. Restart Grey Area after building.

Without it, any mod in your folder that uses them stops SuperCollider from starting ("SUPERCOLLIDER FAIL" for every script), even when the mod is turned off, because sclang compiles every `.sc` file in dust. The run script warns at start when it sees one. The mods still print "installing mi-UGens ... PLEASE RESTART" at each start, because they look in `/home/we`; ignore it.

## maiden

maiden is monome's web editor for norns: browse and edit the scripts in your folder, run them, type into the matron and SuperCollider REPLs, and install scripts from the norns community catalog. It lives in its own repo (github.com/monome/maiden), so `setup.sh` builds it once into the deps prefix rather than keeping it here. On its own:

```
brew install go node yarn
grey-area/mac/build-maiden.sh          # clones maiden at the pinned commit next to the prefix, builds it into $GA_PREFIX/maiden
```

After that, `grey-area/run` starts it and lists it as `maiden http://127.0.0.1:5559`. The pin is maiden 1.1.6 plus one commit (5587f24, August 2023), the last before norns 260102, the release the reference norns runs; later maiden commits follow norns' newer service layout. Not yet confirmed against the device: `curl http://norns.local/api/v1` names the version it runs.

What is the same as on the device: the web app and the server, untouched; catalogs and their sources in `dust/data` (copied there on start, never replacing yours); the matron REPL on 5555 and the SuperCollider REPL on 5556. To match that, sclang now runs inside ws-wrapper with `-i maiden`, as the device's norns-sclang service runs it, and the face window's link moved from 5556 to 5558.

What differs: maiden listens on this Mac only (127.0.0.1:5559, `GA_MAIDEN_PORT` moves it, `none` turns it off). On the device it gets its socket from systemd; here `grey-area/mac/listen-local.py` binds the port and hands it over the same way (`--fd 3`). maiden can read, write and delete anything in your folder and checks nothing, so it must not be reachable from the network. Its restart buttons for matron and SuperCollider ask systemd, which the Mac doesn't have, so they answer with an error; RESTART in the norns menu does the job.

Ports in use, all on this Mac only: 5555 matron REPL, 5556 SuperCollider REPL, 5557 face page, 5558 face link, 5559 maiden.

## Your files and setup

Your norns files live in **`~/Documents/Grey Area`** (`GA_USER_DIR` moves it). It is norns' `dust`: `code` for scripts, `data` for settings and PSETs, `audio` for samples and `audio/tape` for TAPE recordings. Drop a script folder into `code` with Finder and it shows in SELECT. The work dir's `dust` is a link to it, so norns' own paths (`~/dust/...`) are unchanged.

The first start after this change moves an existing work dir `dust` into the folder (it only moves into a missing or empty one; if the folder already has files, the old `dust` is renamed `dust.before-user-folder` and left for you to copy from).

The setup is remembered the way the device remembers it. norns saves its state (last script, mix, reverb, compressor, clock) on SLEEP and RESTART, and at the next boot resumes the last script only after such a save. Here:

- `grey-area/run stop` asks matron to do SLEEP's save first (through the REPL, with `grey-area/mac/norns-lua.py`), then stops. The next start comes back to the same script and mix. `stop-nosave` skips the save, like pulling the power.
- **SLEEP** in the menu stops Grey Area (after norns' own save).
- **RESTART** restarts all of it, with no script loaded and the mix kept, as on the device.
- **RESET** clears the settings and restarts.

They work through `grey-area/mac/bin/sudo`, which stands in for sudo on PATH: norns runs those three as `sudo shutdown now` and `sudo systemctl restart ...`. The stand-in turns them into `run-norns-mac.sh stop-nosave` or `restart-nosave`, detached from matron, and still refuses every other sudo command (the update and password screens), so the Mac's own sudo never asks for a password. What it did is in `<work dir>/logs/lifecycle.log`.

## Tapes and audio files

TAPE and scripts that load sound files work as on the device: crone and matron read and write them with libsndfile, the same code as on the norns.

- **TAPE** (the menu page left of HOME) records what you hear, the whole output mix, into `audio/tape/NNNN.wav` (48 kHz, stereo, 24-bit), and plays any file under `audio`. The time under REC is the recording time left on the disk your folder is on, worked out the device's way: free MB divided by 0.192, minus a 250 s reserve. That sum assumes 16-bit files while TAPE writes 24-bit, so on the device too the real time left is about two thirds of what it shows.
- **monome's common audio** (`audio/common`: the 606, 808 and 909 kits and a wave) is on every norns, and scripts load samples from it by path. The first start downloads it from monome's norns v2.7.1 release, as norns' own update does, checks it, and never replaces the folder once it exists. Offline, it says so and tries again next start.
- **Your own samples** go in `audio`: drop them onto the face window, or use Finder (any folders you like; the face's "open: audio" link gets you there). Scripts' file browsers start there. See `grey-area/face/README.md`, "Files".
- **Use 48 kHz files.** As on the device, softcut reads a file into its buffer without resampling, so a 44.1 kHz file plays about 9 % fast and a semitone and a half sharp in softcut scripts. TAPE playback has the same limit. Convert with `afconvert -f WAVE -d LEI24@48000 in.wav out.wav` (built into macOS).
- **Check it** with Grey Area started and no script loaded: it loads the 808 kick into softcut, records 2 s with TAPE, plays it back and lists `audio`, printing PASS or FAIL for each, then deletes its recording.
  ```
  python3 grey-area/mac/norns-lua.py --until "check done" --timeout 20 "dofile(_path.home..'/norns/grey-area/phase0/scenarios/lua/audio_files_check.lua')"
  ```
- **With the input off** (the default), norns' inputs are silent. TAPE still records the output, and scripts that play files work fully; scripts that record or process the input (loopers, delays) run but hear silence. Two ways to feed them:
  - **A sound file as the input:** `GA_INPUT=file grey-area/run` loops a sound file into norns' inputs, as if another instrument were plugged in. You hear it straight away, because MIX's monitor level starts at 0 dB, as on the device; turn monitor down to hear only what a script does with it. The default is sc-kit's piano loop (the SuperCollider playgrounds' default too), or monome's common wave if sc-kit isn't next to the clone. `GA_INPUT_FILE=/path/to/any.wav` picks another file; any sample rate (it is converted to 48 kHz), mono or stereo, up to 5 minutes. It's `grey-area/mac/ga-input.c`, a small JACK client that the run script builds on first use.
  - **The Mac's sound input:** Input on in the control bar, or `GA_MIC=on`. norns hears whatever device is picked in Sound settings > Input, or, when `GA_JACK_DEVICE` is set, that device instead (the bar's Input menu then names it). Its first two channels go to norns' IN 1 and 2:
    - the built-in microphone (the default there);
    - an audio interface. Pick it as the input. If it is also the Mac's output, the bar's Input alone opens it for both, on its one clock. To use it for both while the Mac's output stays elsewhere, start with `GA_MIC=on GA_JACK_DEVICE="<its name>" grey-area/run` (Sound settings' input is then ignored; the setting sticks across the bar's restarts). When input and output are different devices, JACK joins them into one private device, and it stops if either changes its sample rate (see "Sound out" in `grey-area/learnings.md`);
    - another app's sound, through a loopback driver such as BlackHole: pick it as the input and set **the app's own output** to it, leaving the Mac's output on your speakers or headphones. Grey Area plays through the Mac's output as it is at each start, and turning Input on restarts it, so with the Mac's output on the loopback norns hears itself and feeds back (or plays nothing you can hear). `GA_JACK_DEVICE` can't pin the output here, since with the input on it opens that one device for input too. For an app with no output picker, a Multi-Output Device (Audio MIDI Setup) of your speakers and the loopback, chosen as the app's output, is one way; untried.

    The interface and loopback routes follow from the code (JACK opens the default input, crone connects its first two ports) and haven't been tried on a Mac yet. With a file and the input both on, you hear both.
- **Long file names** run over the labels in TAPE (over PLAY and REC) and in PARAMETERS (a file or long option over the parameter's name), as on the device: norns draws the whole name. `GA_TIDY_NAMES=1 grey-area/run` cuts them to fit with "...". It's off by default so the screens match the device; from maiden, `require('grey_area').tidy_names = true` (or `false`) changes it while running. Grey Area's own settings like this live in `lua/core/grey_area.lua`, and become toggles in the Grey Area panel later. The file browser already trims names on the device.

If iCloud's "Desktop & Documents" is on, the folder syncs, and "Optimize Mac Storage" can leave a file in the cloud until it is opened, which then waits for the download (not checked yet with norns: a long sample might stall a script's load). If that bites, turn optimizing off or set `GA_USER_DIR` to a folder outside Documents.

## Controllers: MIDI, grid and arc

matron talks to controllers itself, as on the device: MIDI through CoreMIDI (`matron/src/platform/midi_backend_coremidi.c`), grids and arcs through libmonome on their USB serial port, found by an IOKit scan (`serial_scan_iokit.c`). Both are checked twice a second, so plugging in and out while running works the way it does on a norns (not yet tried with real hardware: tracker C1).

**See what's connected** (with Grey Area running or not; it changes nothing):

```
grey-area/run devices
```

It lists the Mac's USB devices and serial ports with the programs that have each port open, whether serialosc is running and what it offers, and what norns made of it all: `midi.devices` and the MIDI ports, grids (with their size) and arcs. SYSTEM > DEVICES on the face shows the norns side too.

**serialosc.** Max and most other grid apps reach a grid through serialosc, which keeps every grid and arc open while it runs. libmonome opens the port without locking it (`open(dev, O_RDWR | O_NOCTTY | O_NONBLOCK)` in its `src/platform/posix.c`), so if matron opened the same port, each program would read part of what the grid sends: missed presses and LEDs that fight. So when serialosc runs, Grey Area goes through it:

- **serialosc not running:** matron opens grids and arcs directly, as a norns does.
- **After installing serialosc, replug the grid.** On the test Mac (Homebrew serialosc, 2026-11-24) serialosc didn't pick up a grid that was already plugged in and open in Grey Area: `devices` said it offered nothing until the grid was replugged.
- **serialosc lists a grid:** matron leaves its serial port alone and talks to it through serialosc (`matron/src/platform/monome_shim.c`; libmonome's own OSC module can't be used: it never learns the grid's size and has no brightness levels). It switches over by itself if serialosc starts or stops while Grey Area runs. `GA_SERIALOSC=off` never uses serialosc.
- **Taking turns.** That's serialosc's model: a grid sends its keys to the app that claimed it last. Grey Area claims a grid when it appears. If Max (or another app) takes it, unplug and replug the grid to bring it back. Grey Area doesn't change serialosc's prefix for the grid (serialosc saves it per grid, and other apps may rely on it); it reads it and uses it.
- To stop serialosc instead: the monome installer runs it as a launchd agent that restarts when it quits, so killing it isn't enough. `devices` prints the agent's label and the command, usually `launchctl bootout gui/$(id -u)/org.monome.serialosc` (it starts again at the next login). Installed with Homebrew: `brew services stop serialosc`.

**A virtual grid** (64, 128 or 256) and **a virtual arc** (2 or 4) can go under the face window: see `grey-area/face/README.md`, "Virtual grid" and "Virtual arc". Scripts see them as "monome 128 virtual" and "monome arc 4 virtual", beside any real grid or arc and with or without serialosc running.

**Without hardware:** `grey-area/mac/fake-serialosc.py` stands in for serialosc with one grid (or `--type "monome arc 4" --size 0 0` for an arc): it prints every LED message Grey Area sends, and `key X Y S`, `enc N D` or `enckey N S` typed into it send presses and turns (0-based, as serialosc's are). It takes serialosc's port, so quit the real one first.

**A DAW or another app on the Mac (the virtual port).** While Grey Area runs, it makes a MIDI source and a MIDI destination called **norns virtual** (CoreMIDI, `midi_backend_open_virtual`), the Mac's version of the norns' own virtual MIDI device. Any app that lists MIDI ports sees it: no IAC bus or other setup needed.

- **A DAW playing norns:** set a MIDI track's output to "norns virtual". Inside norns it is the device called `virtual`, and as on a norns it isn't put on one of the 16 MIDI ports by itself: SYSTEM > DEVICES > MIDI, pick a free port and choose `virtual`. Scripts listening on that port then hear the DAW.
- **norns playing a DAW:** set a MIDI track's input to "norns virtual". A script sends to it through the same port.
- **Clock:** to follow a DAW's tempo, have the DAW send MIDI clock to "norns virtual", then PARAMS > CLOCK: source `midi`, and "midi clock in" either `all` (the default) or the port `virtual` is on. To send norns' clock to the DAW, turn on that port under "midi clock out".
- The port goes while Grey Area is stopped and comes back when it starts. It keeps the same CoreMIDI unique ID each time (made from its name), so a DAW should find it again by itself after a restart (not yet tried with a DAW).

`grey-area/run midi` checks it without a DAW: `grey-area/mac/midi-probe.c` (a small CoreMIDI client, built on first use) lists the Mac's MIDI sources and destinations, then sends 33 messages to "norns virtual" while `midi_echo.lua` sends everything that arrives straight back out through Lua. All 33 should come back in order, byte for byte; it prints PASS or FAIL and the round trip.

**Checks**, with Grey Area started (both clear any loaded script first):

```
python3 grey-area/mac/norns-lua.py --until "check done" --timeout 40 "norns.script.clear() dofile(_path.home..'/norns/grey-area/phase0/scenarios/lua/grid_check.lua')"
python3 grey-area/mac/norns-lua.py --until "check done" --timeout 40 "norns.script.clear() dofile(_path.home..'/norns/grey-area/phase0/scenarios/lua/midi_check.lua')"
```

`grid_check.lua` lights a brightness ramp, then for 20 s lights and prints every key you press and counts presses against releases. `midi_check.lua` sends CC 0-15 on channel 1 as a ramp (a Midi Fighter Twister's rings show it) and prints every message that comes in for 20 s.

**Tried on the test Mac (2026-11-24):**
- A monome grid 128 (FTDI, 2016-18, `/dev/cu.usbserial-<serial>`): found with no changes to the PR 1 scan, 16x8 on port 1, keys and LEDs in the right places, 16 brightness levels, every press with its release, awake with the grid the same as on the norns.
- A Midi Fighter Twister, plugged into the AudioFuse's USB hub: MIDI port 1, CCs in (861 in 20 s, no gaps seen), CCs out (the rings follow). The AudioFuse's own MIDI shows up too, on port 2. Knobs set to the Twister's relative encoder mode send only 63 and 65 and their rings don't follow a value; that's the Twister's setup, not Grey Area.
- Plugging in and out while running: the grid came back by itself under awake (as a new device on the same port), and the Twister left (its MIDI port kept the name, "not connected", as on a norns) and came back on port 1.
- Grid through serialosc (Homebrew serialosc, 2026-11-24): after a replug, matron dropped the direct port and claimed the grid through serialosc (16x8, prefix /monome), still on port 1. grid_check: ramp right, 43 presses and 43 releases, keys right; awake plays as on the device. Taking turns with another app not tried yet (no Max installed).
- Not tried yet on hardware: an arc (none on hand; tried in the cloud against `fake-serialosc.py`: rings, deltas and presses).
- The virtual port (2026-11-24): `run-norns-mac.sh midi` listed "norns virtual" among the sources and destinations and got PASS, 33 of 33 back in order, byte for byte; round trip min 0.05 ms, median 0.06 ms, max 0.16 ms (CoreMIDI to matron, through Lua and back). Not tried yet with a DAW, nor whether a DAW finds the port again after a restart.

## Results (2026-11-23)

- C tests 10 of 10, Lua tests all pass.
- Screens: menu 10 of 10 and draw 3 of 3 identical to the reference norns, 0 px, text included.
- Audio: softcut bit-identical to the device at rates 1, 0.5, -1 and 1.37. PolyPerc within 1 LSB of 24-bit (residual -124 dB, 95.1 % of samples bit-identical). Note onsets land on JACK periods as on the device (sd 1.27 ms vs 1.23).
- Idle CPU: matron 0.5 %, crone 1.6 %, scsynth 0.5 %, jackd 0.4 %.

## Open

- **Lua timing jitter.** `clock.sleep(0.01)` sd 0.41 ms (device 0.049), metro at 10 ms sd 2.03 ms, range 5.5-14.9 ms (device 0.025). A 16.67 ms `mach_wait_until` takes about 23 ms. Likely macOS timer coalescing on ordinary threads; thread QoS or real-time policy for the timing threads is the next design step.
- The face window (`grey-area/face`) is a browser page for now; a native window around it comes later.
- The update and password screens do nothing: `grey-area/mac/bin/sudo` refuses them (see "Your files and setup"). Without it, sudo would ask for the Mac's password in the terminal.
- `nmcli: command not found` from the WIFI status check (harmless).
- Seen once: `clock.lua:62: bad argument #1 to 'resume'` after a script clear; looks like a stale clock resume, probably not Mac-specific.

# Grey Area learnings

Gotchas we hit and the rule each one taught, so nobody finds them twice. Each is "when you do
X, do Y, because Z", with the evidence. Add one in the same commit as the fix that needed it.
Diary entries and things the code already says don't belong here.
Bugs in stock norns itself that we fix (or found and left) are listed in `upstream-bugs.md`.

## Processes, start and stop

- **When run-norns-mac.sh starts anything after `export HOME="$WE"`, make sure it gets the real
  GA_HOME.** paths.sh takes GA_HOME from HOME when it isn't set, so a script run after that
  line (or from the sudo stand-in, the face server's restart) finds `$WE/Library/GreyArea`
  instead of `~/Library/GreyArea`. A restart started norns b in a fresh home there: its last
  script was gone, and `grey-area/run b stop` looked in the real home and found nothing to stop.
  GA_HOME is exported beside GA_WE now.

- **When you check whether a process has ended on Linux, use `kill -0`, not ps's state.** A
  process whose main thread has returned shows as a zombie (Z) while its other threads still
  run; jackd does that while it closes its server. A restart that trusted Z started a new
  jackd too early: "default server already active". (run-norns-mac.sh `alive`, PR 6)
- **When you wait for processes to end, wait on the pids you found before the kill, not on a
  fresh search by command line.** An ending process has an empty command line, so `pgrep -f`
  stops seeing it while it still holds its resources. A start with a lost pids file raced the
  old jackd this way and crone crashed. (PR 7)
- **When the script starts anything, it must be findable without the pids file.** Two starts at
  once (or a menu RESTART during a start by hand) lost the first copy's pids, left it running,
  and the second copy's crone segfaulted. Now: one start or stop at a time (a mkdir lock),
  start stops a running copy first, and every process is matched by command line too. (PR 7)
- **When you ask whether an extra norns is running, ask JACK, not the pids file.** A live
  first pid only says some process kept that number: a norns b whose crone had died (or whose
  JACK server had restarted) still said "already running", had no `b-` ports, and blocked
  every later start until a manual `extra stop 1`. Now `extra start` calls it running only when
  `b-crone:output_1` is on JACK, and clears a leftover pids file's processes first.
- **When you match sclang on the Mac, match its resolved path too.** `$P/bin/sclang` is a
  wrapper that execs `.../SuperCollider.app/Contents/MacOS/sclang`, so the running command line
  never shows the wrapper's path. (PR 7)
- **When matron must stop cleanly, save through the REPL first.** matron has no SIGTERM handler
  and its atexit cleanup doesn't run on a kill, so nothing is saved. `norns.state.save()` with
  `clean_shutdown = true` is what lets the next boot resume the script. `hook` is a local in
  norns.lua, so reach it with `require('core/hook')`. (PR 6)
- **When something is started from matron and outlives it (the restart behind RESTART), detach
  it with closed file descriptors and a new session.** Otherwise it inherits matron's sockets,
  holds the OSC port, and the new matron can't bind it (liblo "cannot find free port"). (PR 6)
- **Never let norns' sudo calls reach the real sudo.** SLEEP is `sudo shutdown now`; on the Mac
  the real sudo asks for a password in the terminal, and typing it would shut the Mac down.
  `grey-area/mac/bin/sudo` stands in and refuses all but SLEEP, RESTART and RESET. (PR 4, 6)

- **When a script starts something in the background after a `cd`, write
  `(cd dir && exec prog) &`, not `cd dir && prog &`.** The second form forks a bash that waits
  on prog and keeps the script's stdout open, so a start piped into `tee` or a log never seemed
  to end (it sat there until Grey Area stopped). Found in the cloud piping a start into `tail`.
  (setup PR)
- **When two Grey Areas could run at once, check the ports before starting, not the lock.**
  The lock and pids file are per work dir, so a copy with another work dir isn't seen, and the
  second matron and crone die with "liblo error 9904 cannot find free port" (UDP 8888, 10111 and
  9999 held by the first). Worse, the stop before a start matches jackd and sclang by their
  arguments alone and would kill the other copy's. Start now looks up who holds 5555-5559,
  8888, 9999 and 10111 with lsof first, skips holders with its own work dir on their command
  line, and names any other. Read the command line with `ps -ww -o args=`: macOS's ps cuts it
  to the terminal width (79 columns when piped) and the face server's work dir comes later than
  that, so plain `ps -o args=` would name this copy's own face page as another copy. Found on
  the test Mac with ~/GreyAreaTest/we beside the default. (setup PR)
- **Check sclang's and scsynth's ports (57120, 57110) before starting too: sclang never fails
  on a taken port, it just takes the next one.** With the SuperCollider app open, its own sclang
  held 57120, so ours quietly took 57121 (sclang.log: "OSC rx port: 57121"). matron sends to
  sclang on 57120 (its -e default), so its hello went to the app's interpreter, and the boot ended
  40 s later in SUPERCOLLIDER FAIL with nothing in any log saying why. The "Class extension for
  nonexistent class 'EnvelopeView'" error in sclang.log is a red herring: sc3-plugins extends a
  Qt class our GUI-less sclang doesn't have, and it shows on every boot. Start now names the
  SuperCollider app when it holds either port. Our own sclang and scsynth don't have the work
  dir on their command line, so that check skips our_pids' sclang and its child scsynth instead.
- **When a stop script kills sclang, follow the TERM with a KILL, and wait for its port before
  the next start.** `grey-area/run b restart` sent sclang a TERM only; it was still on its way
  out when the new one booted, so the new sclang took 57221 instead of 57220 ("OSC rx port:
  57221" in b's sclang.log) and b showed SUPERCOLLIDER FAIL on every restart. m0-mac.sh stop now
  kills sclang with -9 after the grace period, and start waits up to 10 s for 57120 + 100 n to
  be free, then names whoever still holds it. (two-norns v2)
- **When you write shell for the Mac, run it under bash 3.2 as well.** macOS ships bash 3.2:
  no associative arrays, no `${var,,}`, no `mapfile`, and `set -u` rejects an empty array. In
  the cloud, bash-3.2.57 from ftp.gnu.org builds in a minute with
  `./configure --without-bash-malloc CFLAGS="-O1 -std=gnu89 -Wno-implicit-function-declaration
  -Wno-int-conversion -Wno-implicit-int -Wno-incompatible-pointer-types"`. (setup PR)
- **When you use `gum spin`, pass `--spinner.foreground ""`.** It colours the spinner pink by
  default, and our terminal output keeps colour for pass, warn and fail only. (setup PR)

- **When the face page must tell a stop from a restart, have the run script say why before
  it kills anything.** Both end matron and the face server at the same moment, so from the
  page they look the same (the link drops and the server is gone), and the link line said
  "Reconnecting" forever after a stop. Now stop() writes stop or restart to
  `<work dir>/stopping`, and the face server reads it on SIGTERM and tells each page before it
  exits (it waits at most 0.5 s for the pages to be sent it).
- **When the face page needs something new from the face server, send it on a stream the page
  already holds rather than open another.** Browsers allow 6 connections per host to an
  HTTP/1 server and each open EventSource holds one: with the grid's, the arc's and a third
  stream, two tabs would use all 6 and every other request (the bar, file drops, a reload)
  would wait forever. The stop reason rides on the grid and arc streams for this reason.

- **When you give a run-norns-mac.sh command, check the argument order: the work dir comes
  first.** `run-norns-mac.sh restart` used to take "restart" as the work dir and start a second
  copy in ./restart, whose matron couldn't find its relative paths (so maiden had no REPL). A
  command on its own now means the default work dir, and a relative work dir is made absolute.
  Any other bare word that isn't a folder is refused too: `run-norns-mac.sh quit` started a
  whole norns home in ./quit inside the clone, and its logs and config (with home paths) were
  nearly committed. A new work dir has to be given as a path (`./name`).

## SuperCollider and engines

- **When a script sits on "loading..." forever, look in sclang.log for "Class ... not found"
  or an ERROR during the engine's alloc.** A failed engine never reports back, so
  `engine.is_loading` stays true and norns refuses every later engine load too: the next script
  hangs as well, until a RESTART. The device does exactly the same; it is stock norns.
- **When an engine needs a UGen that isn't in SuperCollider itself, it is usually sc3-plugins.**
  The norns image installs it next to SuperCollider 3.13.0; Benjolis needs its PulseDPW.
  `grey-area/mac/build-sc3-plugins.sh` builds tag Version-3.13.0 into the prefix and the run
  script links it into the user Extensions folder. On Linux it needs libfftw3-dev; macOS uses
  Accelerate. (PR 7)
- **When you configure an older CMake project with CMake 4 (the Mac has 4.4), pass
  `-DCMAKE_POLICY_VERSION_MINIMUM=3.5`.** CMake 4 refuses any `cmake_minimum_required` below
  3.5; sc3-plugins 3.13.0 asks for 2.8. The cloud's CMake 3.28 didn't show it. (PR 7)
- **When Apple clang 21 stops a third-party build on a warning-class error, compare with what
  the device's gcc does before patching.** It makes a chained comparison (`0<=x<=n`, in
  sc3-plugins' SMS.cpp) an error; gcc warns. We pass `-Wno-error=parentheses` rather than
  edit their source. Build with `-k` so one run lists every failing file. (PR 7)
- **Expect one "SUPERCOLLIDER FAIL" on the first start after installing sc3-plugins; RESTART
  clears it.** On the test Mac the first boot stopped at "AudioContext: initPolls" and matron's
  startup timed out (`norns.startup_status.timeout`); the next start was normal. Likely macOS
  checking 172 new, unsigned plugin bundles on their first load. Not seen in the cloud.
- **"Class extension for nonexistent class 'EnvelopeView'" in sclang.log is harmless.** It comes
  from sc3-plugins' BhobUGens/classes/osx (a GUI extension); our sclang has no GUI, like the
  device's (built with SC_QT=OFF), so the device very likely prints it too (unconfirmed).
- **When you check that an engine makes sound, read its defaults first.** Benjolis starts with
  amp 0, so silence right after loading is correct; set its amp before polling `amp_out_l`.
- **When a mod or script ships a `.sc` file, sclang compiles it at every start, turned on or
  not.** dust is an include path, so emplaitress's class (which needs MiPlaits) broke
  SuperCollider for every script while mi-UGens were missing: "Class 'MiPlaits' not found",
  then "SUPERCOLLIDER FAIL". Removing the mod's folder is the only way out short of building the
  UGens. (mods thread, 2026-11-26)
- **When a mod needs mi-UGens, build them with `grey-area/mac/build-mi-ugens.sh`; never use
  the copy the mod fetches.** emplaitress and fx_grains check
  `/home/we/.local/share/SuperCollider/Extensions` and download a Linux build (schollz/oomph,
  mi-UGens commit 762548f) if it isn't there. Here that folder doesn't exist and the binaries
  are Linux ones, so the script builds the same commit from source and the run script links it
  in. Pin that commit: newer mi-UGens has a newer Plaits (24 engines). Build the same ten
  plugins the device's copy has: MiRipples uses x86 SSE and fails on Apple silicon (`pmmintrin.h
  ... only meant to be used on x86`), and the device's ARM copy has no MiRipples or MiGrids
  plugin either. The mods' "installing mi-UGens ... PLEASE RESTART" line at each start is
  harmless here. (mods thread, 2026-11-26)
- **When you run sclang through a symlink, it can't find its class library.** `$P/bin/sclang`
  and `scsynth` are small wrapper scripts that exec the real path. (PR 3)
- **When you send code to sclang's REPL (port 5556), end it with ESC (`\x1b`), as maiden does.**
  Without it nothing comes back.
- **When sclang runs as root in the cloud, set `QT_QPA_PLATFORM=offscreen`,
  `QTWEBENGINE_CHROMIUM_FLAGS=--no-sandbox` and `QTWEBENGINE_DISABLE_SANDBOX=1`.** It aborts
  otherwise. Cloud only.

## macOS

- **When code relies on a zeroed pthread mutex, initialise it.** A zeroed mutex is valid on
  Linux and invalid on macOS, where the event loops spun at full CPU. (PR 2)
- **Avoid port 5000 for anything local.** macOS AirPlay Receiver holds it. Our ports are 5555
  matron REPL, 5556 SuperCollider REPL, 5557 face page, 5558 face link, 5559 maiden. (PR 7)
- **When you build maiden's web app on current Node, pass `--ignore-optional`.** fsevents 1.x
  (a dev-server file watcher) no longer compiles and floods the log; the built app is
  byte-identical without it. (PR 7)
- **When C++ streams a `char*` that can be null (`std::cerr << path`), guard it.** It is undefined
  behaviour: the device's libstdc++ sets badbit and that stream goes silent for good, macOS's
  libc++ calls strlen(NULL) and segfaults. crone's liblo error handler did this, and liblo passes
  a null path when a packet isn't OSC (for example error 9913, "Invalid message path", for a
  packet with no NUL byte), so any stray UDP packet on port 9999 killed crone while matron and
  SuperCollider carried on: the script ran with no sound. jack.log then says "client = softcut was not finished" and "Broken pipe" for
  crone, which is fallout, not the cause. 11 crash reports on the test Mac, all
  `handleLoError` -> `_platform_strlen`; reproduced in the cloud with crone built against libc++
  and `printf 'not osc' | nc -u -w1 127.0.0.1 9999`.
- **When a norns process dies on the Mac, read its crash report first.** They are
  `~/Library/Logs/DiagnosticReports/<process>-<date>.ips` (JSON after the first line; the
  faulting thread's frames name the function). The logs only show what the other processes saw.
- **To get a stack sample of matron without Developer Mode, re-sign it with
  `com.apple.security.get-task-allow`.** Any rebuild drops the entitlement.
- **When norns or a script uses a path as a Lua pattern, a `-` in the path breaks it.** On the
  device `_path.code` is `/home/we/dust/code/`, with no pattern characters, so code like
  `gsub(path, _path.code, "")` works there by luck. Under `grey-area-deps` (or `audio-apps`) the
  `-` is a quantifier and nothing matches. Stock norns did this in the mods scan (startup
  stopped before any mod loaded) and the file browser's pushd (now fixed, marked
  `grey-area:`), and the nb library does it on its first line (`debug.getinfo(1).source:match("@?"
  .. _path.code ..)`), so every script with nb in it fails to load. We can't fix nb or other
  scripts, so the folder matron sees as HOME must have no `-`, `%`, `(`, `)`, `[`, `*`, `+` or
  `?` in it (`.` is fine), and no space either: norns' own Lua hands paths to the shell
  unquoted (`os.execute("mkdir -p " .. path)` in util.make_dir, `ls` in TAPE, `rm` in RESET), so
  a space splits them. The default is `~/Library/GreyArea/we`; a home that breaks either rule
  (a macOS username with a hyphen) is run through a link from a clean folder,
  `/Users/Shared/GreyArea/<uid>_<cksum>`, so HOME is the link's path, and start refuses only if
  it can't make the link. Proven in the cloud: nb failed to load from a
  hyphenated work dir and loaded from a clean one. (mods thread, 2026-11-26)
- **When the folder matron uses as HOME moves, clear the old paths from `sclang_conf.yaml`.**
  norns-config.sc adds `~/norns/sc/core`, `~/norns/sc/engines` and `~/dust` with the new HOME
  and keeps the old ones, which point at the same files: "duplicate Class found" for every norns
  class, and SuperCollider fails. (mods thread, 2026-11-26)
- **When a mod or script opens `home/we/...` with no leading `/`, it relies on matron running
  from `/`.** The device's systemd unit sets no working directory; ours runs matron from `$WE`,
  so the run scripts make `$WE/home/we` a link back to `$WE`. nice-tapes does this
  (`dofile('home/we/dust/code/nice-tapes/lib/tape_inject.lua')`), and its error at start stopped
  every mod after it from loading. Absolute `/home/we/...` paths still fail on the Mac.
  (mods thread, 2026-11-26)

- **When testing setup in a second macOS account, expect two things that aren't Grey Area's.**
  Homebrew belongs to the account that installed it, so the second account can only use
  packages already there (`brew install` fails with "Cellar is not writable"): install any
  missing one from the first account. And scsynth's shared memory is named after its port
  (57110) for the whole Mac, so after Grey Area ran in the first account the second one's
  server failed with `Exception in World_New: Permission denied` and SUPERCOLLIDER FAIL. A
  restart cleared it, and everything started. (Fresh-account launch check, 2026-11-28.) Also:
  an account's name and its home folder can differ (`ga-test` in `/Users/tests`), so check the
  home folder when testing paths with a hyphen.

## Audio files and tape

- **When a norns figure comes from a Linux command, check what the port gives for it.** stat.c
  reads disk free from `df -l | grep /dev/root`, which matches nothing on a Mac (or in the
  cloud), and the portable stub sent 0: TAPE showed "-1:38:17" record time and HOME "disk 0M".
  The portable stat now reads statvfs on dust, scaled as the device does (1K-blocks / 1000).
- **When a script can't find a sample under `audio/common`, it expects monome's common audio.**
  Every norns has it (norns' update.sh downloads `dust-audio-common.tgz` from the v2.7.1
  release when the folder is missing); the run script now does the same on first start.
- **When you test anything that reads or writes sound files, run the round trip first.**
  softcut.buffer_read_mono then buffer_write_mono of 808-BD (32-bit float in, 24-bit out) left a
  -122 dB RMS residual and one frame fewer (the duration rounds down), so the load is right;
  a wrong one (offset, wrong channel, resampled) is tens of dB louder.
- **When sclang runs in the cloud from run-norns-mac.sh, its config and Extensions are the Linux
  ones** (`~/.config/SuperCollider`, `~/.local/share/SuperCollider/Extensions`). The script put
  norns-config.sc only in the macOS folder, so the cloud's sclang never compiled norns' classes
  and matron stopped at "SUPERCOLLIDER FAIL". (This PR)

- **When a level looks wrong after a chain of stages, measure each stage on its own.** A 0.5
  sine looped in with ga-input recorded into softcut at 0.593 (+1.5 dB) on both channels, a
  constant error; jack_rec on ga-input's own ports read 0.4999, so the gain is in norns' input to
  softcut path, stock code, not ours (not yet compared with the device). Stopped there.
- **When a helper you start must find JACK, let it retry for a few seconds.** ga-input once
  failed with "jack server is not running" (status 0x11) on a first boot although jackd and
  crone were up; the next start was fine. It now tries for 10 s.

## Sound out (JACK on CoreAudio)

- **When you want JACK on CoreAudio to open the output only, give it the device's UID with -P,
  never `-P none`.** With no UID, jack2 1.9.22 (JackCoreAudioDriver.mm, SetupDevices) asks for
  the default duplex device; when the default input and output are different devices (a
  display's microphone and its speakers) it builds a private aggregate of both, so the
  microphone is opened after all. jack.log says "Cannot open default device in duplex mode, so
  aggregate default input and default output". grey-area/mac/audio-device.c finds the UID.
- **When JACK's log ends with "Jack main caught signal 2" and nobody pressed Ctrl-C, its
  CoreAudio device changed under it.** jack2 sends itself SIGINT, with nothing else in its log,
  when the device's sample rate changes (DeviceNotificationCallback); an aggregate quits when
  either half changes. Everything after it is fallout: crone floods "failed to post a command
  (queue full, most likely)", engines never load, scripts hang at init. jack-watch.sh now says
  so in jack.log, on the face and in a notification.

## Controllers

- **When serialosc runs on the same Mac, expect it and matron to share a grid badly, not to
  refuse each other.** libmonome opens the serial port without `TIOCEXCL` or any lock
  (`src/platform/posix.c`: `open(dev, O_RDWR | O_NOCTTY | O_NONBLOCK)`), and serialosc's device
  process uses libmonome too, so both opens succeed and each read takes bytes from the other.
  `run-norns-mac.sh devices` lists who holds each port (lsof). From the source; now avoided by
  going through serialosc when it lists the grid. (C1)
- **When you stop serialosc on a Mac, stop its launchd agent, not the process.** The monome
  installer runs it as a user agent that is started again when it exits. (C1, unconfirmed:
  `devices` prints the label it finds.)

- **When a MIDI controller's knob sends only 63 and 65, it is in relative (encoder) mode**: 63
  is one step down, 65 one step up, so it has no value for an LED ring or a norns param to
  follow. On the test Twister two knobs did that while the rest sent 0-127; it's the controller's
  setup (Midi Fighter Utility), not Grey Area. `midi_check.lua` prints the raw values. (C1)
- **When you test a check against real hands, let a held key finish.** grid_check's first run
  counted 36 presses and 35 releases: the last press landed as the 20 s ended and its release
  came after the handler was gone. A false alarm from the check, fixed by waiting for held keys.
  (C1)

- **When you reach a grid through serialosc, don't use libmonome's OSC protocol for norns.** It
  never asks /sys/info, so rows and cols stay 0 (matron then takes a grid for an arc), it has no
  `led_level_*` functions (norns draws every LED with `monome_led_level_map`, so nothing lights),
  and `monome_open(url)` needs a local port vararg device_monome.c doesn't pass. Speak serialosc's
  protocol directly (platform/monome_shim.c). serialosc's keys are 0-based like libmonome's. (C1)
- **When serialosc has no devices, it doesn't answer `/serialosc/list` at all.** It sends one
  `/serialosc/device` per device, so silence means "not running" or "running with nothing
  plugged in"; tell them apart with pgrep, not the list. (C1)
- **When you install or start serialosc with a grid already plugged in, replug the grid.** On
  the test Mac serialosc ran (serialoscd and the detector) but offered nothing and started no
  serialosc-device until the grid was replugged; then it offered it and Grey Area switched over
  by itself. (C1, Homebrew serialosc, 2026-11-24)
- **When you look for who holds a Mac serial port, check its tty.* node as well as cu.*.** With
  serialosc-device running and the grid working through it, lsof showed nobody on
  /dev/cu.usbserial-<serial>. (C1)
- **Don't set a grid's serialosc prefix from Grey Area.** serialosc saves the prefix per grid in
  its config, and apps that assume the default `/monome` would break; read it with /sys/info and
  use it. (C1)

## Debugging

- **When you test anything by hand, run `grey-area/run logs` in a second Terminal.** It
  follows every log at once, labelled, with errors in red (`logs --errors` shows only those).
  Each start moves the last run's logs into `<work dir>/logs/previous`, so a crash's evidence
  survives the restart that follows it.
- **When scripts get installed or the build changes, run `grey-area/run sweep`.** It loads
  every script and lists Lua errors, hung engines and missing engines in one pass. Before it
  starts it waits out (or restarts past) an engine still loading from boot: a script resumed
  at boot whose engine hangs would otherwise make every load in the sweep look hung.
- **When something breaks, reproduce it in the cloud first and run the null case there**
  (Benjolis hung the same way without sc3-plugins before the fix was trusted).

- **When a compiler warns about upstream code (`-Wdangling-gsl` in crone's Client.h), check it
  with AddressSanitizer before calling it harmless.** Build into its own waf out dir with gcc and
  `-fsanitize=address` (clang's ASan runtime isn't installed in the cloud). ASan fills new heap
  memory with 0xbe, which turns uninitialised reads into crashes, so a run can stop on one before
  it reaches what you're checking; `ASAN_OPTIONS=max_malloc_fill_size=0` turns the fill off. Configuring another out dir rewrites waf's lock file, so configure your usual out dir
  again afterwards.

## The face window

- **When a local server takes requests that change things, check Host, Origin and a custom
  header.** Any web page open in the Mac's browser can POST to 127.0.0.1; a custom header forces
  a CORS preflight, which a server without an OPTIONS handler refuses (501), and the Host check
  stops a page reached by a DNS name pointed at this Mac. face-server.py does all three; tried
  with curl: no header, another Origin and another Host each give 403. (A4)

- **When a dim element shows on the device but not in the face, suspect the light model before
  the frame.** The frame's levels are exact (0 px against the device); only `light.ts` turns
  them into light, and level 1 is nothing but the pre-charge `GLOW`, a guess. At 0.004 awake's
  level-1 lines were near black (13/255); 0.03 gives 48/255. Photos of the device settle it.
- **When a page element uses the `hidden` attribute, make sure no CSS `display` rule beats it.**
  `#files { display: flex }` overrode `hidden`, so the files bar showed even under a plain static
  server where its links can't work, and the new grid bar did the same. index.html now has
  `[hidden] { display: none !important; }`. (C1)
- **When you add a virtual monome device, list it on its own port, not serialosc's 12002.** A real
  serialosc holds 12002 and has no way to add a device, so the face window's grid answers
  `/serialosc/list` on 12012 and matron asks both. Checked in the cloud with a fake serialosc on
  12002 and the virtual grid on 12012 at once: both listed, keys and LEDs reach the right one.
  (C1)
- **When page code maps a pointer into an SVG's viewBox with `getBoundingClientRect()`, keep
  padding and borders off the SVG itself.** The rect includes them but the viewBox fills only the
  content box, so every angle was off: a quarter turn dragged around an arc ring gave 282 ticks
  instead of 256. With the padding moved to the wrapper it gives 255 (the fraction carries over).
  (C1)
- **When the face still shows the old page after a git pull, check the server before the cache.**
  One "still the old one" was a `cd` to a path the clone isn't at, so the whole `&&` chain (pull,
  build, restart) never ran; `/api/info` without `"grid"` showed it. face-server.py now sends
  `Cache-Control: no-cache` for the page's files anyway, so a reload always revalidates. Write
  instructions to run from the repo folder, without a `cd` to a guessed path. (C1)

- **When comparing face screenshots across two builds of the page, let it settle before each
  shot: about 1.5 s after the frame arrives, then two animation frames.** At 0.5 s, about 12 px
  of the art's SVG edges came out 1-3 levels apart in one phone-width shot per run of the Vite
  build (twice even between two runs of the same build), while the old page happened to be
  steady. With the longer wait, 3 runs of 21 shots each matched the old page to 0 px. A
  stand-in matron (a WebSocket on 5558 sending one fixed frame on "h") and the real
  face-server.py give the page everything but norns. (Vite PR)
- **When a screenshot needs a norns key held or a knob turning, use the keyboard shortcuts, not
  the `down` class or `--act` set by hand.** face.ts puts its own key state back within half a
  second, so a hand-set `down` came and went between runs and two runs of the same build differed
  by about 1100 px round K1 and E1. Holding `1` and pressing `s` twice lights K1 and E2 every
  time. The knob's light still fades with time, so 33 px of its trail differ by 1 level in 255
  between two runs of the same build: that is the shot's precision there, not a change. (Theme
  tokens PR)
- **When you swap a Tailwind palette colour with an opacity, like `border-green-500/70`, for a
  token, `border-(--drop)/70`, expect the same pixels but a different fallback.** Tailwind writes a
  hex fallback (`#00c758b3`) for the palette colour, but can't work one out for a variable, so the
  fallback is the opaque colour. Only browsers without `color-mix()` (Safari before 16.2) would
  use it, and Tailwind v4 already needs Safari 16.4, so in practice nobody sees it; the shots
  matched to 0 px. Read the built CSS in `dist/assets/` to see both. (Theme tokens PR)
- **When a screenshot needs the sound-stopped banner, give face-server.py a status file, don't
  unhide the banner by hand.** `status.ts` asks `/api/status` every 2 s and hides it again, so a
  hand-shown banner was there in one run and gone in the next. A file holding
  `{"audio": "stopped", "at": "12:00:00"}` as face-server.py's 4th argument shows it every time.
  (Norns drawn in code PR)
- **When you swap Figma's SVG of a shape for the same shape drawn in code, expect only
  anti-aliasing to differ.** Figma draws circles as four Bezier curves and an inside line as a
  centred stroke masked by the shape; the browser's own circle and a half-width stroke set half
  way in cover the same band. Over the whole norns at 1x, 3485 edge pixels differed: 2032 by 1-2
  levels in 255, 39 by more than 10, at most 14; every flat fill matched exactly (Figma's
  `color(display-p3 ...)` fallbacks render as the same bytes as their hex). Drawing Figma's
  masked strokes in code instead barely changed that (3334 px, at most 16, measured before the
  banner was in the shots), so the simpler way
  stayed. (Norns drawn in code PR)

- **When a Radix tooltip wraps a dropdown menu's trigger, keep the tooltip shut while the menu
  is open and for about 300 ms after it closes.** Uncontrolled, the tooltip showed over the open
  menu, and again as soon as the menu closed, because Radix gives focus back to the trigger and
  a tooltip opens on focus. `src/bar/control-bar.tsx` (`BarMenu`) controls it. (control bar PR)
- **When adding Tailwind and shadcn to a page that has its own CSS, keep the page's CSS outside
  any layer and set its type on `main`, not `body`.** Tailwind's preflight and shadcn's base
  styles are in CSS layers, and unlayered rules beat layered ones whatever their order, so the
  face kept every pixel (21 shots, 0 px, with the bar hidden); the bar's menus and tooltips are
  drawn in `body`, outside `main`, so they keep shadcn's font. (control bar PR)
- **When something is scaled by setting its width, give its frame in `cqw` of a container
  round it, never in `%`.** Percent padding and margins are a share of the *containing block's*
  width, not the element's own, so the arc's 1.5% frame stayed the page's size while the arc
  shrank, its shape changed with every width and the layout had to measure it again. The arc's
  frame is now `2.4cqw` inside `#arc-wrap` (a size container), as the grid's always was. A
  container's own properties can't use its `cqw` (they resolve against the next container out,
  or the viewport), so its border radius stays in px. Absolutely placed blocks also stop a
  child's margin collapsing out of them. (device layout PR)

- **When the page turns something on in face-server, turn it on again after every reconnect, not
  once per page load.** The grid and arc remembered their size in the browser but only sent it
  on the first event after the page opened, so after Restart (a new face-server, with no grid or
  arc) the page showed norns alone until a manual reload. Clearing the "restored" flag on the
  EventSource error brings them back: tried by killing and restarting face-server under a page
  with a 128 and an arc 4 on (before: both gone; after: both back, in the saved order). (face
  lights PR)

- **When you add a shadcn component that only Base UI styles have (the toast), add it by its
  base-nova registry URL, then re-run Animate UI's CLI with `--exclude` for it.** Our style is
  radix-nova, which has no toast (shadcn.io's toast is the same code behind a sign-in).
  `pnpm dlx shadcn@latest add https://ui.shadcn.com/r/styles/base-nova/toast.json` adds
  `toast.tsx` and `@base-ui/react`, swaps the icon placeholders for lucide, and skips our own
  `button.tsx`. A dry run of `animate all` then showed it would strip the toast's CSS stack
  (the stacking, expand-on-hover and swipe transforms) for Animate UI's springs, so the drop
  toasts keep their design only with `animate all --exclude toast`. (drop toasts PR)
- **When a window-wide shortcut uses Space, stop its key up too, not just its key down.** A
  button presses itself on Space's key up, and a bar button clicked with the mouse keeps the
  focus, so Space would press it again; the key down is what scrolls the page. `face.ts`
  stops the down, and the up while Space was holding K1. Checked in Chromium
  (Playwright): Space with the Shortcuts button focused sent `k 1 1`, `k 1 0` and clicked
  nothing; Enter still clicked it. (Space as K1 PR)
- **When you write GIF frame delays, never go under 2/100 s.** Browsers (Chrome, Safari,
  Firefox) play a delay of 0 or 1 hundredth as 10 hundredths, so a 60 fps capture written frame
  for frame plays at a tenth of its speed. `gif.ts` merges frames closer than 20 ms and rounds
  each frame's time on the recording's own clock, so the GIF still lasts as long as the
  recording. (Capture menu PR)
- **When you draw the norns' SVG art into a canvas, write its colours into the copy first.** An
  SVG drawn as an image doesn't see the page's stylesheet, and the drawn art takes every colour
  from style.css classes, so it comes out black (measured in Chromium: rgb(0, 0, 0) where the
  page draws the body rgb(12, 12, 13)). `frame.ts` copies each shape's computed
  fill, stroke and opacity into its style before serializing. (Capture menu PR)

- **When you make a light theme, keep the bodies mid grey, put unlit keys and LEDs a step
  above the body, and give the LEDs a little hue.** A lit key mixes from its unlit colour up
  to `--led`, and nothing is brighter than `--led`. The first silver had light bodies
  (#E2E2E2) and dark unlit keys, so a mid level crossed the body's brightness and vanished.
  In the rework, a #A7A7A7 body with #BEBEBE unlit keys left only about 0.14 OKLCH lightness
  between unlit and full. With black's cream LED (#f4ecd8, chroma about 0.025), a level 4 row
  of grid keys was barely visible in a 2x screenshot. With a warmer `#FFE8B6` (chroma 0.07),
  the same row read clearly, because on neutral greys a small hue change is easier to see than
  a small brightness change. The maintainer's final pick, `#f2eec5` (chroma 0.05), sits between
  the two. Make the greys exactly neutral (R = G = B), so the LED is the only colour. (themes PR)

- **When you size a background in `cqw` on the element that is itself the container, use `%`
  instead.** An element's own properties resolve container units against its nearest ancestor
  container, not itself, and the arc's wrapper has no container above it. So `45cqw` there
  measured the window (about 650 px), and the arc's brushed grain came out half again as
  coarse as the grid's, whose background sits inside its container. `45% auto` is a share of
  the element's own box, which is what was meant. (textures PR)

- **When you put a layer behind an element's children, don't reach for `isolation: isolate`
  plus a `z-index: -1` pseudo-element if the null case has to stay exact.** That route moved
  120 px of the arc's LED glows by up to 2 levels against main, even with the layer empty,
  because the glows then composite inside a new group. A second background layer on the same
  element (`background-image` with `background-blend-mode`) is 0 px when it is `none`. It has
  no opacity of its own, so the texture builds its strength into its own contrast instead.
  (textures PR)

- **When many SVG elements each need a glow, blur a copy of them in a group, not a
  drop-shadow on each.** The arc's 4 rings of 64 LEDs, every LED changing every frame,
  measured in headless Chromium (software rendering, 2x, so the figures only compare the
  methods): 14.2 ms a frame with no glow, 20.9 ms with copies of the LEDs in two groups per
  ring each blurred once (near and far), 23.4 ms with the old single `drop-shadow` per LED,
  and 49.5 ms with two `drop-shadow`s per LED. The group gives the three layers for less
  than the one the page had. `box-shadow` does not apply to SVG shapes, and `drop-shadow`
  has no spread: a stroke twice the spread wide on the copies grows them before the blur.
  Each glow's strength is `color-mix(colour calc(var(--g) * N%), transparent)` on the copy,
  with `--g` worked out in CSS from the LED's own `--l`. Blur the groups with an SVG
  `<filter>` (`filter="url(#id)"`, `feGaussianBlur`), not CSS `filter: blur()`: the first
  version used the CSS one, which looked right in Chromium, but the maintainer's page showed
  the glows as sharp, scalloped blobs, so that browser took no blur from it (probably Safari,
  which ignores CSS filter functions on SVG shapes; not reproduced, since only Chromium is
  here). The two renders agree to within 4 of 255 in Chromium. (Arc ring PR)

- **When tokens have a default set for dark and one for light, wrap both sets in `:where()`.**
  `:root[data-mode="light"]` has more specificity than a theme file's plain `:root`, so a
  theme's own override of a token would lose to the light set, but only in light mode, which is
  easy to miss. `:where(:root)` and `:where(:root[data-mode="light"])` both count as zero, the
  light one wins by coming later, and any theme `:root` beats both. Checked in the page: with a
  light-set rule injected, Paper and Chalk took it and the dark themes did not. (Arc modes PR)

- **When you change shapes inside an SVG group that has a `filter`, change the filter too.**
  Each change repaints only the changed shape's own box, and a terminal app's built-in browser
  (where the maintainer had the page open) filled that box from the blur it had drawn before: while a ring turned fast, smeared rectangles of
  old LEDs showed until something redrew the whole arc (letting go of the drag). Opaque unlit
  LEDs had hidden most of it; see-through ones showed it. `arc.ts` now nudges each
  `feGaussianBlur`'s `stdDeviation` by 0.001 on every frame where an LED changed, which throws
  the old blur away. No cost in Chromium (median frame 38 ms vs 41 ms, software raster). Not
  reproduced in Chromium, which repaints correctly; kept as a cheap guard for embedded
  browsers. (Arc and theme tweaks PR)

## Terminal (setup.sh, grey-area/run)

- **When a step needs a progress bar, draw it yourself: gum 0.17 has none, and `gum spin`'s
  title can't change while it runs.** ui.sh's own spinner reads the step's log for cmake's
  `[ 45%]` or waf and ninja's `[123/456]` and draws the bar. (terminal polish PR)
- **When a box holds OSC 8 links, don't draw it with `gum style`.** It counts the link's escape
  codes as width, so the right border lands far out. `ui_card` draws it in bash and measures the
  lines with escapes stripped. (terminal polish PR)
- **When recording gum in a pseudo-terminal, answer its terminal queries.** gum asks for the
  background colour (OSC 11) and the cursor position (`ESC[6n`) and waits about 5 s for a reply,
  so every gum call stalled 5 s in a pty that didn't answer. A real terminal answers at once.
  (terminal polish PR)
- **When a variable is followed by a non-ASCII character in a string, brace it: `"${rule}─"`,
  never `"$rule─"`.** macOS's bash 3.2 under a UTF-8 locale reads the glyph's bytes as part of
  the name, so `set -u` stopped `grey-area/run` with `_rule?: unbound variable`. Linux bash 3.2
  (glibc) didn't, so the cloud tests missed it. `grep -nP '\$[A-Za-z_][A-Za-z0-9_]*[^\x00-\x7F]'`
  finds any left. (terminal polish fix PR)
- **When bash handles glyphs like `▁` or `▌`, keep them in arrays, not one string.** Under a
  non-UTF-8 locale bash slices `${s:i:1}` by bytes, cutting a glyph in half. Checked with bash
  3.2.57 and `LANG=C`. (terminal polish PR)

## Checking against the device

- **When a change makes Grey Area draw something the device doesn't (a convenience, like
  trimming long names), put it behind a switch in `lua/core/grey_area.lua` that is off by
  default, and check the off state against stock code with an A/B run**, because the device's
  reference runs only cover the screens their scenarios visit (none show TAPE or PARAMETERS).
  For tidy long names: the same scenario on upstream `tape.lua`/`params.lua` and on ours with
  the switch off was 0 px on all 4 shots; with it on, 88 and 454 px differ, as expected. A
  menu page left in a sub-mode (PARAMETERS in EDIT) stays there between runs, so reset
  `_menu.m['PARAMS'].mode` and `.pos` in the scenario's first step.
- **When a scenario runs on a norns that has been used, reset the menu state and load then
  clear an empty test script first.** A running norns keeps menu state between runs, and
  `_menu.locked` is only true on a fresh boot.
- **Screens are 0 px only with Cairo 1.16.0 and FreeType 2.10.4**, the device's versions.
- **When a launcher makes a norns home, copy `grey-area/version.txt` into it, and bump that
  file when the tree moves to a newer norns release.** norns reads `norns.version.update` from
  `~/version.txt`, which the device gets from each update tarball, not from git. Without it the
  version is "000000", so any script that sets `norns.version.required` (mlre: 231114) stops
  with "version 231114 required, try SYSTEM > UPDATE". The file holds the release number only:
  norns reads its first line. The home screen's stats view (K2) shows it too, as on the device.

- **When a check script cables or loads things on a shared JACK server, put them back at its
  end, because the next script's null case assumes a clean start.** `m0-test.py` left norns a
  cabled into b's input; `m0-restart.py` run straight after it then saw b's output move by
  -15.6 dBFS while a restarted, which looked like cross-talk. Unplugged at the end, all three
  pass in any order. (tabletop, 28 Nov 2026)

## CI

- **When a repository's workflows never run, look at its Actions tab before the workflow
  files.** grey-area's were valid and listed as active, but the API showed zero runs ever, even
  for merges to main: the Actions tab said "Workflows aren't being run on this repository" with
  an "Enable Actions on this repository" button, while Settings > Actions still showed "Allow
  all actions". Only the owner can press it. (CI PR)
- **When an upstream test is flaky, look for monome's fix on their main before writing one.**
  test_matron_clocks_clock_internal busy-waited a fixed number of loops for the clock thread:
  it failed 15 of 300 runs idle and 98 of 100 with the CPUs busy. monome fixed it after v2.9.4
  (fd80069, fc76920, sleeps in the polling loops); cherry-picked with `-x`, it passed 100 of
  100 idle and 30 of 30 busy, and drops out cleanly on the next rebase. (CI PR)
- **When our Lua under `lua/core` is required by a file norns' tests load, give the test the
  module itself.** `test-lua.sh` puts `lua/` and `lua/lib/` on the path but not `lua/core/`
  (matron adds that), so `require 'grey_area'` in tape.lua broke all 19 TestTape tests. The test
  now loads `lua/core/grey_area.lua` with its switch off, as on the device. (CI PR)
- **When a Motion list is anchored to the bottom of the window, give `AnimatePresence`
  `anchorY="bottom"` and hold the new item's fade until the others have moved.** `popLayout`
  pins a leaving item with top/left by default (framer-motion's PopChild), but a bottom-anchored
  list shrinks from the top, so pin it from the bottom instead (read from the source, not
  measured against the default). And an item added at the bottom lands where the blocks above still are
  (their layout glide has only started), so for its first ~100 ms its text sat over theirs in
  mid-animation screenshots. A 0.1 s wait on the entrance (about 80% of `spring.reflow`'s way)
  cleared it. (Face polish PR)
- **When two face PRs merge one after the other, run `pnpm typecheck` on main (or on a branch
  after merging main in), not only the tests.** Git merged capture (#58) and the TV switch-off
  (#59) without a conflict, but each had added a top-level `lastFrame` to `face.ts`: the
  duplicate declaration broke the "face page" check on main, while the tests still passed.
  Capture's is now `lastPixels`. (Tonalist themes PR)

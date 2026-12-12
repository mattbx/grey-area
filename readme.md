# Grey Area

norns port for macOS - monome's norns 2.9.4 running natively, with a playable face, grids, MIDI and maiden.

Grey Area runs the real [norns](https://monome.org/docs/norns) software on a Mac: matron, crone, softcut and the SuperCollider engines, built from [monome's source](https://github.com/monome/norns) at v2.9.4, the current stable release. It isn't an emulator of the hardware, so scripts run as they do on the device: the menus, PSETs, TAPE, engines, maiden and the community catalog are all there. You play it from a face in your browser with the mouse and keyboard, and plug in a grid, an arc or a MIDI controller as you would on a norns. If you don't have one, there's a virtual grid, arc and MIDI port. It's a way to try scripts, write them, or keep playing when your norns isn't with you. Plus its just actual fun. norns was made by [monome](https://monome.org) and its many contributors (see credits).

![Grey Area in a browser window: the norns face with a script on its screen, a 4-ring arc and a 128 grid, lit](grey-area/docs/face.png)

**early release** - it runs scripts, engines, softcut, TAPE, maiden, grids, arcs and MIDI on the Mac, and the screen matches a real norns pixel for pixel. The one-command setup is new, so expect rough edges (see known issues). The face, its settings and the install will change.

## requirements

- A Mac with Apple silicon. It's tested on macOS 27; Intel Macs haven't been tried.
- The Xcode Command Line Tools (`xcode-select --install`) and [Homebrew](https://brew.sh). Setup installs everything else, including Node.js 22.12 or later and pnpm for the face.
- A web browser for the face.
- Optional: a monome grid or arc, MIDI controllers, an audio interface.

## install

```
git clone https://github.com/mattbx/grey-area.git
cd grey-area
grey-area/mac/setup.sh
```

`setup.sh` installs the Homebrew packages it needs, fetches norns' submodules, then builds the rest at the versions a norns uses: FreeType, fontconfig, Cairo and Lua, SuperCollider 3.13.0 with sc3-plugins and the Mutable Instruments UGens, maiden, then Grey Area and its face. It runs in numbered steps with a log for each. The first run takes a while, most of it SuperCollider. If a step fails it shows the end of its log; fix what it says and run it again, and finished steps are skipped. `grey-area/mac/setup.sh --check` lists what's done without changing anything.

Everything except the Homebrew packages goes into `~/Library/GreyArea` (set `GA_HOME` to put it somewhere else), so nothing system-wide changes, and SuperCollider.app, if you have it, is left alone.

## quick start

```
grey-area/run                  # start Grey Area
open http://127.0.0.1:5557     # the face
open http://127.0.0.1:5559     # maiden: install scripts from the catalog, edit, run
grey-area/run stop             # save norns' state and stop
```

- **Your files** (scripts, PSETs, tapes, audio) live in `~/Documents/Grey Area`, the norns `dust` folder. The face's folder button opens it in Finder.
- **Scripts:** install them from maiden's catalog, or copy a script folder into `~/Documents/Grey Area/code`.
- **Sound files:** drop them onto the face and they land in `audio/`. Use 48 kHz files: softcut and TAPE play files at their own rate, as on a norns.
- **Quitting:** `grey-area/run stop`, or SLEEP in the norns menu. Either saves your setup, so the last script, mix and reverb come back at the next start. RESTART in the menu restarts Grey Area.
- **Everything else:** `grey-area/run help` lists `status`, `restart`, `logs` (every log at once, errors in red), `sweep` (loads each installed script and lists what fails), `devices` and `midi`.

## controls

The keyboard shortcuts show on the page with `?`.

| | mouse or trackpad | keyboard |
| --- | --- | --- |
| K1-K3 | click and hold; shift-click latches a key, so you can hold two | hold `1` `2` `3`; `Space` is K1 too |
| E1-E3 | scroll over a knob, or drag it | `Q`/`W`, `A`/`S`, `Z`/`X` |
| virtual grid | click a key; shift-click latches it | |
| virtual arc | scroll or drag a ring; Option and scroll for fine turns; click the middle to push | |

The bar at the top left has restart, Devices (the virtual grid, 64, 128 or 256, and arc, 2 or 4 rings), the input, your folders in Finder, maiden, themes, a screenshot, and the shortcuts. The norns, grid and arc fit themselves to the window. To change their order, drag the hidden spot in a device's top-right corner, or `Tab` to it and use the arrow keys.

Every control sends the same key and encoder events as the device's own, so the menus and scripts behave exactly as on a norns.

## controllers and audio

- **Grids** work over USB, as on the device. Arcs should too, but none has been tried yet (the virtual arc works). If serialosc is running, Grey Area goes through it, so other apps can share the grid.
- **MIDI** devices show up in norns' DEVICES menu, plus a `norns virtual` port that a DAW can play.
- **Sound** goes to your Mac's output through JACK, at 48 kHz and 128-frame blocks like the device. The input is off by default, so norns' inputs are silent. Turn Input on from the bar and norns hears whatever is picked in Sound settings > Input (or the one device `GA_JACK_DEVICE` names, see `grey-area/mac/README.md`): the Mac's microphone, an audio interface, or another app through a loopback driver such as BlackHole. For a loopback, set the app's own output to it, not the Mac's: Grey Area plays through the Mac's output as it is at each start, and turning Input on restarts it, so it would feed itself. `GA_INPUT=file grey-area/run restart` loops a sound file into the inputs instead (`GA_INPUT_FILE=/path/to/file.wav` picks it).

More settings are in the header of `grey-area/phase0/run-norns-mac.sh`.

## how close is it to a real norns?

Checked against a real norns running 2.9.4 with the kit in `grey-area/phase0/`:

- **Screen:** identical, 0 pixels different over 13 menu and drawing screens, text included. Grey Area builds the same Cairo and FreeType versions the device uses for this.
- **Audio:** softcut is bit-identical at several rates. The PolyPerc engine is within 1 bit of 24-bit. Note timing lands on the same 128-frame blocks.
- **Lua timing:** looser than the device for now (see known issues).
- **The face:** the art is a drawing of the 2022 black norns. The screen's glow is a guess until it's matched to photos of a real one.

**What you see is the script.** The screen draws each script exactly as its author wrote it for norns, so blocky pixels or soft, blurry edges are how it looks on a real norns too, not something Grey Area adds. A 128 x 64 screen with 16 shades of grey is a tiny, tricky canvas, and most norns scripts are made by hand by people who love the instrument. That's a big part of their charm.

A few stock norns bugs that only show on the Mac are fixed here. They're listed in `grey-area/upstream-bugs.md`.

## known issues

- **Mac only, on Apple silicon.** There's no Windows or Linux version. Intel Macs and older macOS haven't been tried; it's tested on macOS 27.
- **One Grey Area at a time.** Copies share ports, so a second start names whatever holds them and stops. That goes for other accounts on the same Mac too: if SuperCollider fails to start (`Permission denied` in `grey-area/run logs`) after Grey Area ran in another account, restart the Mac.
- **Lua timing is looser than on a norns.** Clocks and metros jitter several times more than on the device. Most scripts won't notice; tight rhythmic ones might.
- **The screen's brightness and glow are approximate.** The pixels are exact, but how lit they look isn't calibrated yet.
- **Some menu items do nothing:** WIFI, UPDATE and the password screen. SLEEP quits Grey Area, RESTART restarts it, and RESET clears norns' settings and restarts it, as on the device.
- **Some engines won't load.** Engines that need UGens beyond SuperCollider, sc3-plugins and the Mutable Instruments UGens, or that ship Linux-only `.so` files, can't run on the Mac. `grey-area/run sweep` shows which of your scripts fail and why.
- **Absolute `/home/we` paths don't work yet.** Scripts and mods with that path written into them (warmreload, for one) fail; relative paths are fine.
- **Sound files aren't resampled.** Use 48 kHz, as on a norns.
- **A grid that's already plugged in needs a replug** after serialosc starts.
- **The macOS firewall may ask about incoming connections** for crone and matron. Their OSC ports listen on the network, as on the device. Allowing them is only needed for OSC from other devices.
- **The Mac is much faster than a norns.** A script that runs smoothly here can still overload the real thing.

Found something else? Please open an issue with your macOS version, the script, the output of `grey-area/run status` and the logs from `~/Library/GreyArea/we/logs`.

## roadmap

Grey Area is an early release. Next, roughly in this order:

- **a settings panel** on the face: Grey Area's own options, tools (unstick a hung engine, reload, check every script) and docs, in one place
- **choose the input on the face**: pick the audio interface, loopback or microphone (and which two channels) from the face, instead of in Sound settings
- **closer to the device**: the screen's glow matched to photos of a real norns, a whole-pixel screen size, and tighter Lua timing
- **easier script installs**: drop a script folder or zip onto the face, or paste a GitHub link
- **better access**: the face, grid and arc usable from the keyboard and with a screen reader
- **arrange the page your way**: drag norns, grid and arc to anywhere on the screen
- **LED colour**: choose the warm or the bright white LEDs of different grid and arc editions
- **a Mac app**: one app to open, no Terminal
- **for script authors**: reload on save, editor hookup and quick checks, so you can write norns scripts without a norns to hand
- **later**: iPad, and a version that runs in the browser
- **always**: a cleaner, tighter design and feel, polished as we go

Ideas and bug reports are welcome in the issues.

## more docs

- [grey-area/mac/README.md](grey-area/mac/README.md) - the Mac build step by step, sound, controllers, your files
- [grey-area/face/README.md](grey-area/face/README.md) - the face page: layout, controls, the bar, skins
- [grey-area/learnings.md](grey-area/learnings.md) - gotchas we hit, as rules
- [grey-area/phase0/README.md](grey-area/phase0/README.md) - the kit that checks Grey Area against a real norns
- [readme-norns.md](readme-norns.md) - monome's own readme for norns

The repository is a fork of monome/norns: `main` started as the unmodified v2.9.4 import, and Grey Area's changes sit on top as commits, kept small so they can move to later norns releases. Our own tools live in `grey-area/`.

## how it was made

I made Grey Area with my buddy Claude, Anthropic's AI. Claude wrote most of the code in Grey Area's own changes. I decided what to build, ran, played, tinkered and broke it on the Mac and my norns, and nothing went in without my say-so. I 

How we worked: I said what was needed in plain, (often rambling) words. Claude read norns' source, made the change, built and tested it on Linux, and opened a pull request saying what it had checked and what it couldn't. Lots of back and forth It's also been how ive been learning dsp,and pretending to learn C. I did most of the graphics and ui/ux design and code too.

I'm saying all this plainly as it seems a lot of AI-written code gets shipped without proper testing and checking, and you should know how this was checked:

- **norns itself is monome's code.** matron, crone, softcut, the engines and the Lua library are theirs, and Grey Area's changes sit on top as small commits: about 3,000 lines outside `grey-area/`, most of them new files for the Mac (MIDI, grids, timing, the link to the face). Our tools and the face live in `grey-area/`.
- **It's measured against a real norns.** The kit in `grey-area/phase0/` runs the same steps on a norns and on Grey Area and compares the screen pixel for pixel, the audio sample by sample, and note timing. A change only counts if the results still match.
- **Every change is tested.** CI builds norns and runs its C and Lua tests on each pull request. The parts CI can't reach (sound, grids, MIDI, the face) are checked on the Mac, and scripts are played by ear.
- **The process is public.** Every change is a pull request in this repository that says what changed, what was checked and what wasn't.
- **What we learn is written down.** Gotchas go in `grey-area/learnings.md`, and bugs we found in stock norns go in `grey-area/upstream-bugs.md`, so they can be offered back to monome.

It's still an early release, so testing will have missed things. I'm [mattbx](https://github.com/mattbx) on GitHub, and I maintain it and read the issues.

## credits

- **norns** by [monome](https://monome.org) and its contributors: matron and crone by [catfact](https://github.com/catfact), maiden by [ngwese](https://github.com/ngwese), with [artfwo](https://github.com/artfwo), [antonhornquist](https://github.com/antonhornquist), [simonvanderveldt](https://github.com/simonvanderveldt), [ranch-verdin](https://github.com/ranch-verdin), [pq](https://github.com/pq), [markwheeler](https://github.com/markwheeler), [csboling](https://github.com/csboling) and many others. GPL-3. [github.com/monome/norns](https://github.com/monome/norns)
- **softcut** by monome. GPL-3. [github.com/monome/softcut-lib](https://github.com/monome/softcut-lib)
- **maiden** by monome. [github.com/monome/maiden](https://github.com/monome/maiden)
- **SuperCollider** and **sc3-plugins** by their communities. GPL. [supercollider.github.io](https://supercollider.github.io)
- **Mutable Instruments UGens** by Volker Böhm, ported from Émilie Gillet's Mutable Instruments code. [github.com/v7b1/mi-UGens](https://github.com/v7b1/mi-UGens)
- **libmonome** by monome.
- The fonts in `resources/` are norns' own, shipped as monome ships them: Roboto and Bitstream Vera with their licences beside them, and the norns pixel fonts.
- Cairo, FreeType, fontconfig, Lua, JACK, liblo, nanomsg, libsndfile and Ableton Link, each under its own licence.

Grey Area is an unofficial port. It isn't affiliated with or endorsed by monome. norns is monome's name and design.

## licence

GPL-3.0, like norns: see [LICENSE.txt](LICENSE.txt).

The name comes from Iain M. Banks' Culture novels, where Grey Area is one of the ships (in *Excession*). It also suits a norns that both is and isn't one.

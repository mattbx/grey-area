# The face window

The norns face in a browser window: the screen shows what matron sends the OLED, and the keys and encoders are clickable. It talks to matron over a local WebSocket, so the same page will later sit inside a native Mac (or iPad) window unchanged.

```
grey-area/run                           # builds the page if needed, serves it on http://127.0.0.1:5557
open http://127.0.0.1:5557              # ?skin=<folder> picks another skin
```

Any static server works on the built page (`python3 -m http.server 5557 --bind 127.0.0.1` in `dist/`), without dropping files or the bar's server buttons. The page can't be opened as a `file://` URL, because it fetches the skin.

## Building the page

The page is TypeScript, built with [Vite](https://vite.dev) into `dist/`, which the run script's face server serves. It needs Node.js 22.12 or later and pnpm (`brew install node pnpm` on a Mac). The run script builds it at start or restart when `dist/` is missing or older than any source, so after a `git pull` nothing else is needed. By hand, in this folder:

```
pnpm install            # once, and when pnpm-lock.yaml changes
pnpm build              # writes dist/
pnpm dev                # live-reloading page on http://localhost:5173, /api/ passed to the face server on 5557
pnpm typecheck          # tsc, strict
pnpm test               # Vitest: the light model, the layout and the GIF maker against numbers worked out by hand
```

CI (`.github/workflows/grey-area.yml`, "face page") runs typecheck, test and build on every pull request. `dist/` and `node_modules/` are never committed.

| Where | What |
| --- | --- |
| `index.html` | the page's markup |
| `src/main.ts` | the one entry: the styles, then each part below, one at a time in this order, so one that fails doesn't stop the rest |
| `src/face.ts` | the skin, the screen canvas, the keys and encoders, the link to matron |
| `src/norns-art.ts` | draws the norns from its skin's numbers (see "Skins") |
| `src/keys.ts` | the keyboard shortcuts' maps, and whether a key press is for the page's own menus and fields rather than the norns |
| `src/light.ts` | levels to light (see "Light") |
| `src/tv-off.ts` | the screen switching off like an old TV when Grey Area stops (see "Switching off") |
| `src/files.ts`, `src/status.ts` | dropping sound files in, and the sound-stopped banner |
| `src/grid.ts`, `src/arc.ts` | the virtual grid and arc |
| `src/devices.ts`, `src/layout.ts` | where the norns, grid and arc sit and how big, and their order (see "Layout") |
| `src/style.css` | the page's own styles |
| `src/theme.css` | the default theme, black: every colour the page's own parts draw with, as tokens (see "Colours") |
| `src/themes.ts`, `public/themes/` | picking and loading another theme (see "Themes") |
| `src/bar/` | the React parts: the floating control bar and the keyboard and mouse controls (see "The control bar"), and the screenshots and recordings |
| `src/components/ui/`, `src/lib/utils.ts`, `src/ui.css`, `components.json` | shadcn/ui: its components, theme and settings |
| `public/skins/` | the skins, copied into `dist/skins/` as they are |

The screen, the light model, the link and the grid and arc drawing are plain TypeScript working on the page directly, so the screen stays exact whatever UI is built around them.

## Writing the page's text

Every word on the page is short, since it sits beside a screen people are looking at. The rules from the text pass:

- A tooltip names the control in a word or two ("Screenshot", "Restart"); the menu or dialog it opens says the rest. A button's tooltip and its `aria-label` are the same string (`BarButton`, `BarMenu`), so screen readers and voice control use the same name you see.
- Status text (the link line, toasts) is sentence case, a word or a short phrase, like the rest of the page. The link line's dot and shimmer, and the shimmer on a toast's "Adding", already say "in progress", so no "..." or "retrying".
- Detail for debugging goes in the hover text or the console, not the line: matron's address, a skin's load error (hover and console).
- Point at what the page has now: the bar's Restart, not only SYSTEM > RESTART.
- One name for one thing: Input, Shortcuts, Settings.

## The control bar

A column of buttons sits at the top left of the window, under the logo (`src/bar/`, React and [shadcn/ui](https://ui.shadcn.com)). It stays put, and divider lines group it: power | Devices | Audio, folders, maiden | theme, capture, shortcuts, settings. The link to matron is a dot on the logo's top right corner; the logo's tooltip says it in words ("Connected to matron", "Reconnecting to matron", "Stopped") and, while connected, has an icon linking to maiden in a new tab (`src/bar/link-tip.tsx`). Every button has a tooltip, to its right, after 300 ms of hover (then at once while moving along the bar; `TooltipProvider` in `src/components/ui/tooltip.tsx`):

| Button | What it does |
| --- | --- |
| restart or quit | a power icon. Asks first (a shadcn alert dialog, Cancel focused and on its own at the left, away from Quit and Restart, since the button is easy to hit by mistake): Restart restarts Grey Area as `run-norns-mac.sh restart` does, saving norns' state first, and the bar waits for the face server to come back, then shows the new run's settings; Quit stops it as `grey-area/run stop` does, also saving first, and the link line says "Stopped". While it is stopped this button and the input are off; `grey-area/run` starts it again (norns' SYSTEM > SLEEP stops it too) |
| devices | Devices, a menu of every device that can be on the canvas. norns: A, or A and B, which starts or stops norns b as `grey-area/run b start` or `stop` does (stop saves its state first; only when the run script started Grey Area). A start takes a while, so the loader covers the page until the page sees B (Cancel stops it again), or a minute has gone. Then a submenu each. monome: Arc (off, 2 or 4, which arc's push it acts like, and how fine slow scrolling is, as "Virtual arc" below) and Grid (off, 64, 128 or 256, as "Virtual grid" below). MIDI: Twister and Keyboard, off or on (drawn only for now, no MIDI yet, remembered in this browser; `?midi=demo` turns both on). Then Tidy layout, which puts every device back where a fresh page has it (once something has been moved) |
| audio | Audio: sound lines, crossed out when the input is off, and never dimmed for that (dimmed means it can't be used). A menu: Input, and while two norns run, Patch (Separate, A into B, B into A, A into B with A heard too): the same change as dragging a cable, shown at once and put back if the face server says no. Input: off or on, and a note that the device is picked in Sound settings, or "Uses <device>" when `GA_JACK_DEVICE` names one (`device` in `/api/info`), since JACK then opens that device for input and output and Sound settings' input is ignored. On opens macOS's sound input, whichever device that is (the microphone, an audio interface, a loopback driver), into norns' inputs. Changing it asks first, as restart does, then saves the setting in `<work dir>/settings/mic` and restarts Grey Area with it, since JACK opens the input only at start. The setting kept its old name, mic, as did `/api/mic`. At a start from the terminal, `GA_MIC=on` or `off` wins over the saved setting; the restart button keeps whatever this run has |
| folder | a menu: open your folder (Grey Area), audio or tapes in Finder |
| maiden | opens maiden, the script editor, in a new tab (only when it is built) |
| camera | Capture, a menu: Screenshot saves what the screen shows as a PNG; Record GIF and Record MP4 record it until you click the stop button that takes the camera's place (its tooltip shows the time so far), or for 30 s at most, then save it. Frame picks what is round the screen, remembered in this browser: Screen, the screen in a black margin as wide as the glass round it on the skin (550 x 284 on the black skin, `glass` in `skin.json`), or Whole norns, the norns as the page draws it in the theme's colours (1260 x 824, transparent round it in a PNG, the page's background in a recording), without the page's light cues (held keys, turning knobs, the screen's spill), which a real norns doesn't have. Each screen pixel is 4 x 4 either way. Files are named `grey-area-<date>-<time>.png`, `.gif` or `.mp4` (see "Screenshots and recordings"). Last in the bar but two, since it is used less than the rest |
| palette | Theme, a menu: Black, then the flat themes made from Tonalist presets (below). Picking one reloads the page in it (norns carries on, the page reconnects) and this browser remembers it, as `?theme=<name>` does |
| keyboard | shows or hides the shortcuts, the keyboard and mouse controls (below); so does `?`. On until you turn it off, then remembered in this browser |
| sliders | Settings: opens the settings panel. A placeholder for now: the panel is the next step |

**Loader.** `showLoader({ label?, cancel?, anim? })` (`src/loader.ts`, drawn by `src/bar/loader.tsx`) dims and blurs the page and shows a small card: a 128 x 40 screen at 2x in the LED colour playing one of three animations (`src/loader-anim.ts`: `signal`, the default, a pulse running along a cable between two jacks; `bounce`, pixel balls hopping along a floor; `wave`, a drifting sine), then the label, shimmering, and Cancel if it was given one (Escape does the same). While it shows, the page takes no clicks or keys. It returns `done()` and `set(label)`. Labels for starts end in an ellipsis: "Starting norns B…".

The bar shows only what works where the page is served. With the run script's face server, everything (restart and the input need the run script to have started it; the folder menu needs macOS). With any other static server, only Devices (the MIDI controllers), theme, capture, the shortcuts and settings. It never sends norns events, and the screen, the light model, the link and the grid and arc drawing stay plain TypeScript outside React: the bar only calls them (`screenCanvas()`, `onScreenFrame()` and `deviceArt()` in `src/face.ts`, `onGrid` and `setGridSize` in `src/grid.ts`, `onArc`, `setArcSize`, `setArcPush` and `setArcFine` in `src/arc.ts`). Hiding the bar will be a setting in the full panel.

### Screenshots and recordings

`src/bar/frame.ts` lays out the picture (screen or whole norns, `frame-size.ts` has the sums), `screenshot.ts` saves a PNG and `record.ts` records.

- **GIF**: every frame matron sends is kept with its time (as palette indices, 8 KB a frame), and the GIF is made when you stop (`gif.ts`, with [gifenc](https://github.com/mattdesl/gifenc), MIT), so it plays at the script's own frame rate. The screen's colours are exact (16 levels need no dithering); the whole norns' art, with its smoothed edges, is fitted into the colours left. The first frame is the whole picture and every later one only the screen, drawn over it, so the art is stored once. Frames closer than 20 ms are merged, since browsers play a GIF delay under 2/100 s as 10/100 s; each delay is rounded on the recording's own clock, so the GIF lasts as long as the recording. A frame identical to the one before only lengthens it. Making a 30 s GIF takes a moment: the button says Saving meanwhile.
- **MP4**: the browser's MediaRecorder records a canvas the screen is drawn into, as H.264 in MP4 where the browser can (Chrome, Safari), else WebM (Firefox: the menu then says Record WebM). No sound: norns' audio is in JACK, not the page.
- 30 s at most, so a GIF stays a reasonable size (a few hundred KB a second while the screen moves).

Two other bits of the page use shadcn's look too. At the top left, the Grey Area logo on a small black rounded tile, then the link to matron, norns' main program, which draws the screen and takes the keys: a dot and one word, green with a ping (Tailwind's `animate-ping`, as in shadcn's examples) once the screen is live ("Connected"), amber while it connects or retries ("Loading", "Connecting", "Reconnecting", "Restarting"), grey and still once Grey Area is stopped ("Stopped", hover "Stopped - start again with grey-area/run"), red if the skin can't load. A stop and a restart both drop the link at once, so the page can't tell them apart by itself: the face server says which just before it goes, from what the run script's `stop()` wrote to `<work dir>/stopping`. It sends a "run" event on the grid and arc streams the page already holds, or on `/api/run/events` when there are none, since each open stream takes one of the browser's six connections to the server (`src/run-ending.ts`). A restart that hasn't come back after 60 s goes back to "Reconnecting". The page keeps trying, so the next start turns it back to "Connected". When matron goes on its own the line says "Reconnecting". The tile is as tall as the control bar, so the logo, the link line and the bar share one top edge and one middle. While the line waits its text shimmers (Animate UI's Shimmering Text). Hovering it shows matron's address too (`Connected - matron at ws://127.0.0.1:5558`); on a narrow window only the dot shows, and the hover text is all there is. `src/face.ts` sets it (`#link` in `index.html`).

The link line is two elements, through `src/live-text.ts`: a visually hidden live region (`role="status"`) that screen readers announce once per change, and the text you see, `aria-hidden`, which `src/bar/live-text.tsx` draws, shimmering while something is in progress. Until the bar's React code has loaded (or if it never does) the visible text is written as plain text, so the line never depends on React. The file drop's frame and toasts are React (`src/bar/drop-notice.tsx`), from what `src/files.ts` reports through `onFiles`; without the bar, dropping still adds the files, silently.

Pinned to the bottom left, the keyboard and mouse controls (`src/bar/controls-help.tsx`), as text on the background drawn with shadcn's `Kbd`: the norns' always, and the grid's and arc's while they are on. Each device is a block, in the same order as the devices on the page (see "Layout"), top to bottom, and the blocks stack up from the bottom, so a block coming in pushes the ones above it up. The keys come from `src/keys.ts`'s own key maps, so the list can't drift from what the keys do. Windows narrower than 1280 px have no room beside the face, so there the list sits under the face instead (both places are drawn; CSS shows one).

### Switching off

When Grey Area stops (Quit, `grey-area/run stop`, or norns' SYSTEM > SLEEP), the screen goes off like an old TV, from the last frame matron sent: static takes over (160 ms), squashes into a bright line across the middle (to 420 ms), the line shrinks to a dot (to 560 ms), and the dot fades out (to 800 ms), leaving the screen dark (`src/tv-off.ts`, tested in `tv-off.test.ts`). It is drawn through the light model in 16 greys, like matron's own frames, and the screen's light on the panel follows it. It starts when the face server says the run is stopping (`src/run-ending.ts`), so it plays on the page alone and never holds up the stop. A restart doesn't play it. It makes no sound. Under reduced motion the last frame only fades to dark over 300 ms, without the static.

### Animation

Animations come from [Animate UI](https://animate-ui.com) (`@animate-ui/react`, built on Motion). Its CLI (`pnpm dlx @animate-ui/cli@latest animate all`) swapped the shadcn components' Radix imports for Animate UI's, so the menus, tooltips, dialogs and the sheet open and close on Motion springs instead of CSS classes; run it again after adding a shadcn component, as `pnpm dlx @animate-ui/cli@latest animate all --exclude toast`. The drop toasts (`src/components/ui/toast.tsx`, shadcn's Base UI toast) keep shadcn's own CSS stack transitions, the ones the stacked, expand-on-hover design was made with; without `--exclude toast` the CLI swaps them for Animate UI's springs. Our own motion takes its values from Animate UI's tokens (`@animate-ui/react/utils/motion`): the controls help follows its list recipe (a new block waits 0.1 s for the others to glide up, then fades in and rises 8 px on `spring.reflow`; a block that goes fades and shrinks to 0.96 while the others close the gap), and the status lines use its Shimmering Text. Every animation honours reduced motion: the shimmer holds still, the menus and the help only fade, and nothing slides or glides.

### Logo and favicon

The logo is inline SVG in `index.html` (white on a black tile). The favicon is `public/favicon.svg`, the same logo on a black rounded square, with `public/favicon-32.png` and `public/apple-touch-icon.png` (180 px) for browsers without SVG icons. If the logo changes, update both SVGs and render the PNGs again from `favicon.svg` at those sizes (any SVG renderer; a browser screenshot of the SVG at 32 and 180 px with a transparent background does it).

Its look is shadcn's own (the `radix-nova` style, as in Weft's editor, dark theme): the theme is `src/ui.css`, the components are in `src/components/ui/` and are ours to edit (`pnpm dlx shadcn@latest add <name>` adds another). Tailwind and shadcn's base styles sit in CSS layers, so the page's own `src/style.css` always wins over them, and the page's type is set on `main` so the bar's menus and tooltips keep shadcn's.

## Layout

The norns, the grid and the arc are placed and sized to fit the window (`src/devices.ts` measures and moves them; the sums are in `src/layout.ts`, tested with numbers worked out by hand in `layout.test.ts`). All three are scaled by one factor, so they keep their sizes relative to each other, never larger than they were drawn before (norns and the grid 128 at most 760 px wide). Two arrangements are tried and the one that draws them bigger wins:

- **column**: one above the other, each centred, as the page always was;
- **split**: the first device on the left, the others stacked on its right.

On windows 768 px wide or more the devices are fitted to the window's height: on a 1440 x 900 window with the grid 128 and arc 4 on, that is norns on the left and the grid and arc on its right, with no scrolling. A column is never shrunk below 40% of its size; on a window too short for that, the page scrolls. Between 768 and 1279 px wide the shortcuts sit under the devices, so they are a scroll away. If they would cover the shortcuts at the bottom left, they fit beside them or above them, whichever is bigger (hiding the shortcuts gives them the room back). Narrower windows keep one column that scrolls, each device fitting the window on its own. The 128 x 64 screen is only moved and scaled with the face; its pixels are never touched.

**Changing the order.** Each device has a hidden grab spot in its top-right corner, as big as the grid's frame there, the same size on every device, so it never covers a key, ring or knob. Nothing is drawn: hovering it shows the grab cursor and a tooltip ("Move grid"), and only while two or more devices are on. Drag it onto another device's place and the others make room; let go and it settles there. `Escape` while dragging puts everything back. A spot can also be reached with `Tab` (it shows a focus ring then): the arrow keys move its device earlier (left, up) or later (right, down), `Home` and `End` to the first or last place, and a screen reader hears where it went ("Moved grid, 2 of 3"). A double click on any spot goes back to norns, grid, arc. The first device in the order is the one on the left. The order is remembered in this browser (`ga-device-layout`, kept as `{ "order": [...] }` so positions can be added beside it when devices can be dragged anywhere), the page's `Tab` order follows it, and so does the shortcuts list. If `src/devices.ts` fails to load, the devices fall back to one plain column.

Moves glide on Animate UI's `spring.reflow` (Motion's `animate`, run on the plain page, so the layout doesn't need React): each block is drawn where it was and springs to its new place (the FLIP technique), and a device turned on fades in. Under reduced motion they jump.

## Controls

| | Mouse or trackpad | Keyboard |
| --- | --- | --- |
| K1-K3 | press and hold; shift-click latches a key down (click again to let go), so two keys can be held with one mouse | hold `1` `2` `3`; `Space` is a second K1, so you can hold it and tap `2` or `3` |
| E1-E3 | scroll over a knob (up is clockwise), or drag up or right; each detent is its own event, as on the device | `Q`/`W`, `A`/`S`, `Z`/`X` (left key turns anticlockwise; hold to keep turning) |

The real knobs have no marker, so each encoder shows only a short rounded line on its top (5 by 15 units in the skin, in the LED colour), to show it turning. Every control sends the same key and encoder events as the device's own, so the menu and scripts behave exactly as on the norns. `Space` holds K1 wherever the shortcuts work, so it never scrolls the page or presses a focused bar button (`Enter` still does). The keyboard shortcuts (and `?`) are ignored while a bar menu, the panel or a text field has the focus (`src/keys.ts`), so typing there never plays the norns; a key let go there still reaches it. If the window loses focus, held keys are let go; if the link drops, the page sends their key up when it reconnects.

**Lights** (`src/face-lights.ts`). The real norns has no lights on its keys and knobs; these are cues for the mouse and keyboard, in the LED colour of the virtual grid and arc (`--norns-light`, which is `--led`, in `src/theme.css`), drawn in the dark gap round each control, with the tops shaded a little darker. Nothing is lit at rest. A key's ring lights while it is held down, pressed or latched. A knob's ring lights softly while it turns, brighter the faster it turns, with a short bright trail behind the marker on the side it came from; it holds for a quarter of a second after the last detent, then fades out over about a second. While the page waits for matron, every ring breathes faintly. The screen's light spills faintly onto the glass round the canvas, by how lit the screen is (a blurred rectangle behind the canvas, so the screen's own pixels are never touched). With reduced motion on, the knob ring is simply on while turning and off a moment after, and nothing breathes or fades. The brightness numbers are guesses picked by eye, not taken from anything.

## Files

When the page is served by the run script's `grey-area/mac/face-server.py` (`src/files.ts`):

- **Drop sound files anywhere on the window** (wav, aiff, flac, ogg) and they are saved into your folder's `audio/`, where TAPE's and scripts' file browsers find them. While files are dragged over the window, a dashed frame round the whole window (lightly tinted green, fixed to the window so it fits however tall the page is) says "Drop to add to audio" at its bottom right, in the page's text colour. How it went shows as shadcn's toast (built on [Base UI's Toast](https://base-ui.com/react/components/toast), `src/components/ui/toast.tsx`, drawn by `src/bar/drop-notice.tsx`) at the bottom right, text only. Up to three files (`PER_FILE_MAX` in `src/files.ts`, the stack's limit) get a toast each, one line with a semibold heading before the file name: "Adding:" (shimmering), then "Added:" or "Failed:". Something to check about the file (its sample rate, why it failed) goes on a muted second line. Each line is cut with an ellipsis, and hovering it shows it whole. Files that aren't sound files share one "Failed:". They come in one after another, at least 350 ms apart even when the uploads are instant (and "Adding:" shows at least that long), and stack with the earliest behind; pointing at the stack (or F6 to focus it) spreads it into separate cards, and leaving folds it back, on shadcn's own transitions. A bigger drop gets one toast that counts through the files ("Adding 12 of 100:"), then says how many were added ("Added 100 files:"), with anything to check on its second line. Each goes on its own after 5 s (Base UI's default; the timers pause while the pointer is over the stack or the window is in the background), with no close button. The viewport is a polite live region, so screen readers hear each one. The toasts have no icons: the page is minimal and keeps colour for the link dot, so icons and text stay in the theme's text colours unless a design asks for more. A file never replaces one already there: a number is added (`kick 2.wav`). If a file isn't 48 kHz the toast says so, because softcut and TAPE play files at their own rate, as on the device. mp3 is left out because the device's libsndfile can't read it.
- The control bar's folder menu opens your folder, audio or tapes in Finder (macOS only; elsewhere it isn't shown).

The server's `/api/` answers only the face page itself: the Host must be `127.0.0.1` or `localhost`, an Origin must be its own, and the page sends an `X-Grey-Area` header that another site's page can't add without a CORS preflight, which the server never approves. File names are cut down to a plain name with a sound extension, so nothing lands outside `audio/`. With any other static server dropping does nothing and the face works as before. None of it sends norns events.

## When the sound stops

If jackd quits while Grey Area runs (most often because its output device changed sample rate under it), a red banner above the face says so, until the next start: there is no sound, engines won't load and scripts may hang at init, while the screen carries on. `src/status.ts` asks the face server's `/api/status` every 2 s; `grey-area/mac/jack-watch.sh` writes what it reports. The control bar's Restart (or SYSTEM > RESTART) brings the sound back; `jack.log` has the details. With any other static server nothing shows.

## Virtual grid

The control bar's grid menu (**off · 64 · 128 · 256**) puts a monome grid beside or under the norns (`src/grid.ts`, placed as in "Layout"), shown only when the page is served by `grey-area/mac/face-server.py`. Scripts see it as "monome 64/128/256 virtual" in `grid.devices`, on the first free grid port, exactly like a grid plugged in. Turning it off removes it within half a second, as unplugging would. The size you picked last is remembered in the browser and turned on again when the page opens or Grey Area restarts.

- Click and hold a key to press it; shift-click latches a key down (click again to let go), so one mouse can hold several. Touch screens press several keys at once. Leaving the window lets go of held keys.
- 16 brightness levels and `led/intensity` (`g:intensity`) are drawn; level 1 still shows. The colours are guesses, not matched to a real grid.
- `g:rotation(1)` on a 128 makes it 8 wide and 16 tall, drawn that way up, as a real grid reached through serialosc would behave (the device's matron sends the same LED data either way).

How: face-server.py runs the grid as a serialosc device (`grey-area/mac/serialosc_device.py`, shared with `fake-serialosc.py`) and answers serialosc's `/serialosc/list` on UDP `127.0.0.1:12012`, where matron asks besides serialosc's own 12002 (`matron/src/platform/monome_shim.c`). So matron opens it the same way as a real grid through serialosc and has no grid code of its own, and the virtual grid works beside a running serialosc and a real grid. The page reads the LEDs from `GET /api/grid/events` (server-sent events, at most 60 updates a second) and presses keys with `POST /api/grid/key`. If 12012 is taken (a second Grey Area), there is no virtual grid and the control bar has no grid menu.

## Virtual arc

The control bar's arc menu (**off · 2 · 4**) puts a monome arc beside or under the norns (`src/arc.ts`), the same way: scripts see "monome arc 2/4 virtual" in `arc.devices`, on the first free arc port, and it can be on together with the virtual grid. Its rings draw 64 LEDs each as thin rounded bars pointing out from the middle, like a real arc's, LED 0 at the top counting clockwise, with the same levels and colours as the grid.

- **Turn a ring** with the scroll wheel or a trackpad over it, the same way round as the face's knobs (about a full turn per 1000 px of fast scroll), or by dragging around it, which follows the pointer's angle one to one. A turn is 1024 ticks, as on a real arc.
- **Fine control.** Slow scrolling turns a ring less, so small movements can be placed finely, while the fast part of a scroll turns it exactly as before (`src/wheel-accel.ts`). Each wheel event is scaled by a gain that depends on the scroll's speed: `fine` at or below 150 px/s, exactly 1 at or above 1500 px/s, and an S-shaped ramp (smoothstep) between, so there is no step to feel. The speed is the lower of a running rate that forgets with a 50 ms time constant and the last event's pixels over the time since the one before, so a mouse wheel's big notches read at their real speed and each new gesture starts fine. A trackpad flick's momentum tail slows through the ramp too, so a flick coasts a little less far than before. **Fine control** in the arc menu picks `fine`: off (1, every event as it comes, as before this setting), light (0.5), medium (0.25) or strong (0.1, the default, picked by trying them on a trackpad); it is remembered in the browser. Holding Alt (Option on a Mac) scales a turn down 10 times more, whatever the setting. A real arc has no acceleration at all (norns hands its deltas to scripts as they come); this makes up for macOS's own scroll curve, which the page sees after it. The face's norns knobs don't get it, because norns already accelerates its own encoders from the timing of their clicks (`lua/core/encoders.lua`).
- **Tuning it.** Add `?wheel=1` to the page's address for a corner readout of each scroll over the arc: deltaMode, deltaY as the browser sent it, ms since the last one, the running speed, the gain and the ticks it turned (`src/wheel-readout.ts`). Above the rows, a summary of the latest move (events less than 200 ms apart, the coast after a flick included): its length, peak speed, deltaY in all and ticks out, since a move's peak soon scrolls off the rows. 150 and 1500 px/s come from that readout on a MacBook trackpad (events every 8 ms, deltaY 1-4 px): a slow creep read 13-81 px/s, an everyday turn peaked near 800 px/s and a fast swipe near 2200. FAST was briefly lowered to 1000, because at 1500 that swipe turned only 75% as far as before (495 ticks from 658 px), but after two days' use a flick at 1000 ran away too easily, so it went back to 1500. Not yet tried with a mouse.
- **Push a ring** by clicking its middle; shift-click latches the push. Arcs differ in their keys, so **Push** in the arc menu picks which arc it acts like: each ring is the 2011 arc (a key in each encoder, keys 1-4, the default), one key is the 2025 arc (any middle sends key 1), none is the 2012, 2016 and 2019 arcs (no keys; the middle turns like the rest). The choice is remembered in the browser. Editions per monome's norns study 4b.
- Big turns reach matron as several deltas of at most 8 ticks (`ARC_MAX_STEP` in face-server.py), because a real arc reports small deltas often and some scripts act once per delta. 8 is a guess, not measured on an arc.

The page turns rings with `POST /api/arc/enc?n=&d=`, pushes with `POST /api/arc/key`, and reads the rings from `GET /api/arc/events`. The arc is listed on 12012 beside the grid, one `/serialosc/device` answer each. With norns b running, each norns has its own grid and arc (norns b's listed on 12112), and the page shows the one `grey-area/run grid|arc a|b` picks (`POST /api/assign`; grey-area/tabletop/README.md).

**How a ring looks.** Each ring sits in a darker round well, as on a real arc (`--arc-well`: the body's own hue and saturation, `--arc-well-drop` HSL lightness points darker, never below black, with a thin highlight round it, `--arc-well-edge`). Unlit LEDs are `--arc-led` (`--shade-5`; a light theme makes it a step darker than the well, as `paper.css` does). A lit LED mixes from there up to `--led-core` (`--led`; white in the light themes) and gains three layers, all scaled by how lit it is and none at all below `--arc-glow-from` (a third of full), so dim tails stay clean and only the bright head blooms: a rim (`--led-rim`), a small glow (`--led-glow-near`) and a larger, purer one (`--led-glow-far`). The two glows are copies of the LEDs, drawn under them in the glow's colour and blurred once per ring (an SVG filter, since Safari ignores CSS `blur()` on SVG shapes), not once per LED: with every LED changing every frame that costs about the same as the single drop-shadow before it, where a drop-shadow per LED for both glows cost twice as much (`grey-area/learnings.md`). Shapes come from the design concept (a ring 100 across, the well 44.3 in radius, LEDs 29 to 39 from the middle; `src/arc.ts`).

**Colours are per theme, numbers are per mode.** A theme sets the colours above (`--led`, `--led-core`, `--arc-led`...). The strengths, widths and blur sizes (`--arc-rim-strength`, `--arc-near-strength`, `--arc-near-spread`, `--arc-near-blur`, the same for `far`, `--arc-glow-from`, `--arc-well-drop` and the well's edge) come from one of two sets at the end of `src/theme.css`: the dark set, which every theme except the light ones gets, and the light set for Paper and Chalk, chosen by `mode` in `THEMES` (`src/themes.ts`, which sets `data-mode` on `<html>`; a theme not in `THEMES` is dark, and `themes.test.ts` checks `mode` against each file's `color-scheme`). The two sets started equal, so splitting them moved nothing; tune each for its own kind of theme. They are inside `:where()`, so a theme file can still set any one of them for itself with a plain `:root` rule. A new light theme: add it to `THEMES` with `mode: "light"` and give its file `color-scheme: light`.

## The link

matron's portable build listens on `ws://127.0.0.1:5558` (`GA_FACE_URL` changes it, `none` turns it off), a nanomsg bus socket like the REPL's. See `matron/src/platform/face_link.h`.

- matron sends a binary frame (8214 bytes) when the pixels are refreshed, when a panel setting changes (contrast, invert, gamma), and when the page says hello: the panel settings (on, display mode, contrast, pre-charge, gray table), then 128 x 64 levels, exactly the data the driver sent the OLED.
- The page sends `k <n> <z>`, `e <n> <d>` and `h`.

Like the REPL on 5555, the socket is on this Mac only but can't check which web page is connecting, so a page open in a browser here could read the screen and press keys. The REPL (which runs any Lua) is the bigger door.

Frames come from the ssd1322 driver, so matron must be built **without** `--desktop` (the Mac build is). With `--desktop`, `run-norns.sh` gives it the SDL screen instead.

## Light

`src/light.ts` turns levels into light: the gray table (gamma) and contrast as the SSD1322 datasheet describes them, then sRGB. Two numbers in it are choices, not measurements: `EXPOSURE` (default contrast puts a full level just under white) and `GLOW` (level 1 still glows from pre-charge; raised from 0.004 to 0.03 on 2026-11-24 because awake's level-1 lines were invisible here but clear on the reference norns; `?glow=0.05` on the page tries another value, for matching the device by eye). Both get calibrated against photos of the reference norns (`scenarios/photo.json`). Pre-charge (`screen.brightness`, SYSTEM > DISPLAY brightness) isn't modelled yet: the frame carries it, but until the photos show how much it dims, changing it does nothing here while the device dims. `pnpm test` checks the model against numbers worked out by hand.

## Colours

Every colour the page's own parts draw with is a token in `src/theme.css`: the page, the logo's tile, the link dot and the drop frame, the norns (its body, jacks, glass, keys and knobs, the screen's lit and unlit pixels, and the lights), the virtual grid and the virtual arc. `style.css` and the few Tailwind classes that colour things (`bg-(--link-ok)`, `border-(--drop)/70`) only read them, the screen reads `--screen-pixel` and the screenshot's margin `--screen-off`, so a theme is one set of values (see "Themes"). There are two levels, as in shadcn's theme: the base (five device greys, `--shade-1` to `--shade-5`, and the LED colour `--led`), and the roles (`--norns-cap`, `--grid-key`, `--page-bg` and so on), most of which point at the base. Setting the six base values recolours the norns, the grid and the arc together; setting a role changes that part alone. The control bar, menus, dialogs and toasts take shadcn's own tokens (`src/ui.css`). The debug overlays (`?hits=1`, `?wheel=1`) keep their own colours.

`--screen-pixel` is the colour of a fully lit pixel: the page reads it once, as the skin loads, and the light model dims it for each level (`src/light.ts`). Any CSS notation works, but keep it opaque and near grey: its alpha is dropped, and the glow round the glass judges brightness from the red channel alone.

## Themes

A theme is one CSS file in `public/themes/`, setting any of the tokens in `src/theme.css` on `:root`; whatever it leaves out stays black's. Open the page with `?theme=moss` to use `public/themes/moss.css`; the browser remembers it, and `?theme=black` goes back to the default and forgets it (`src/themes.ts`). The file is loaded before the face, the grid and the arc start, so nothing is drawn in black first (one that takes over 3 s stops holding the page, and its colours land when it does, all but `--screen-pixel`, which waits for a reload). A theme that fails to load, or a name that can't be a theme, is forgotten and the page stays black (the console says which file failed). Vite copies `public/` into `dist/` as it builds, so a new or changed theme shows under `pnpm dev` on a reload, and on the Mac after `run-norns-mac.sh build-face` or a restart. The control bar's Theme menu (`THEMES` in `src/themes.ts`, kept in step with the folder by `themes.test.ts`) does the same with a click.

| Theme | What |
| --- | --- |
| `black` (default, `src/theme.css`) | the black norns sold from 2022, with the grid and arc in the same dark greys |
| `ash-violet`, `warm-grey`, `ember`, `night-blue`, `prism`, `amber-fm`, `moss` | dark, flat themes made from the Tonalist presets of those names (see "Themes from Tonalist") |
| `paper`, `chalk` | the same, light: a light page and light devices, no accent on the face. The LEDs are pale grey when unlit, going up to a cool white when lit. A lit key is close to the body's own colour, so it reads as a pale gap more than a light (the norns' cues are dark, since white wouldn't show on its light body) |

**Themes from Tonalist.** [Tonalist](https://github.com/mattbx/tonalist) makes colour themes as roles (a page colour, panel steps, text steps, an accent). The nine flat themes are its presets, written out as plain values in the same files as the others (no link to Tonalist at run time). The roles map like this: `--page-bg` is Tonalist's page colour and `--page-fg` its text; `--shade-1` to `--shade-5` are its Sunken, Surface, Raised, Hover and Off steps, so bodies are Surface, key and knob tops Hover, and unlit grid keys and arc LEDs Off; `--led` is the accent (or, with no accent, the strongest text). The two light themes part from this: they show no accent on the face, and take a pale grey for unlit keys and LEDs and a cool white `--led`; the control bar, menus and toasts take Tonalist's own shadcn export, with the focus ring in the strongest text (white or black if that is too faint) so it holds 3:1 on the page at the 50% it is drawn at. Flat means no outlines or texture on the devices (edges take the body's colour, rims the recess's) and the screen stays black with white pixels, as on the device. Each file's header says which preset it came from. Unlit against lit varies by theme: the lit-to-unlit contrast (WCAG ratio) is 2.0 in Night blue, 2.0 in Paper and Chalk, 2.2 in Ash violet, 2.7 in Prism, 3.3 in Ember, 3.5 in Warm grey and 3.8 in Amber FM and Moss, against about 15 in black, so in those at 2.2 or below the dim levels sit close together. Tonalist's Olive preset was left out for this (1.6). Not judged by eye yet.

**Making a theme.** Copy `public/themes/moss.css` (or any other) to `public/themes/<name>.css` (lower case letters, digits and dashes) and change its values, then run `pnpm dev` and open `?theme=<name>`; a reload picks up each change (on the Mac, rebuild with `run-norns-mac.sh build-face` instead). Start with the base: the five greys and `--led` recolour the norns, the grid and the arc together. Then set a role where a part should part ways with the base, as `paper.css` does for its lighter rims. Keep the gap round the keys and knobs (`--norns-well`, which is `--shade-1`) dark enough for the key and knob lights to show in it, and `--screen-pixel` opaque and near grey (see "Colours"). For a light theme, keep the bodies mid grey rather than light, since a lit LED has to be brighter than what is round it; put the unlit keys and LEDs a step above the body; and expect the dim levels to need a warmer `--led` than black's (see `grey-area/learnings.md`). A light theme might also set `--norns-cap-shade`, which darkens each key's and knob's top at 30%, and the shadcn tokens in `src/ui.css`, if the page round the devices should change too.

## Skins

A skin is a folder in `public/skins/` holding `skin.json`, which gives the size of every part of the norns, all in one set of units (the `viewBox`):

```json
{
  "viewBox": [0, 0, 1575, 1030],
  "body": { "x": 1, "y": 15, "w": 1573, "h": 1014, "r": 16, "edge": 3.10855 },
  "jacks": { "x": [110, 284, 458, 632, 808], "y": 0, "w": 81, "h": 26, "r": 6 },
  "glass": { "x": 125, "y": 586, "w": 687, "h": 355, "r": 6, "edge": 4.14474 },
  "screen": { "x": 149, "y": 604, "w": 640, "h": 320 },
  "key": { "well": 48, "rim": 2.90132, "cap": 38.526, "bevel": 6.2171 },
  "enc": { "well": 76, "rim": 2.90132, "cap": 64.5, "bevel": 6.2171 },
  "controls": { "k1": { "cx": 176, "cy": 417, "r": 48 }, "e1": { ... }, ... }
}
```

`src/norns-art.ts` draws the norns from these numbers: the body and the glass as rounded rectangles (`r` is the corner radius, `edge` the outline's width, centred on it), a jack at each `x` along the top, and round each control's centre in `controls` a key or a knob: the dark gap in the shell (`well`, its radius), a line round the gap's outer edge (`rim`, its width, drawn inside the gap), the top (`cap`, its radius) and a line round the top's edge (`bevel`, drawn inside it). Each part is coloured by its theme token (`--norns-body`, `--norns-well` and so on, set in `style.css`), so the skin holds no colours. The same numbers place the screen canvas, the hit areas (`r` in `controls`) and the lights, so the drawing and what you click can't drift apart. `glass` is also the screenshot's margin. `?hits=1` on the page shows the hit areas in red.

A skin whose art isn't made of these shapes can bring its own SVG instead: `"art": "file.svg"` in `skin.json`, in the same units (its `viewBox` must match), with `screen`, `controls` and, for the screenshot's margin, `glass`. The page then shows the SVG as it is, so its colours are its own and themes don't reach it.

`black` (the default) is the black norns sold from 2022, drawn flat in the page's own palette, like the virtual grid and arc. 1 unit is 0.1 mm and the body is 1575 x 1016, monome's published 6.2 x 4.0 in. The controls, screen glass and jacks were measured from a front product photo scaled to that size (the body's 1.55 ratio in the photo matches the published size), so they are within about half a millimetre; nothing was measured on a device. The 128 x 64 canvas is kept at exactly 2:1 (64 x 32 mm) inside the glass. It replaces the earlier `silver` skin, a traced drawing whose sizes weren't measured. The maintainer redrew it in Figma on 2026-11-24 (the dark gap in the shell around each key and knob, a bevelled rim on their tops, softer body and glass edges, K1 and E1 on one line), and until 2026-11-28 the page showed that Figma export as an SVG. Its numbers were then read off the export into `skin.json`; drawn from there, it matches the export everywhere but the anti-aliasing at the shapes' edges. The glass is the colour of an unlit pixel (`--norns-glass` is `--screen-off`), so the unlit screen and the glass read as one and the screen's contents keep their margins inside the glass, as on the device.

### Changing the black norns

1. Design the change in Figma as before (the design base file has the norns), then read the new numbers off it: each key's and knob's centre and radii, the body's and glass's corners and outlines, the jacks' positions.
2. Put them in `public/skins/black/skin.json`. Each control's `r` in `controls` is its hit area: the outer edge of a key's gap (the same as `key.well`) or, for an encoder, just inside its gap (72, which keeps the turn marker on the knob's top). The screen sits 24 units inside the glass at the left and 18 at the top. `pnpm test` checks these (`src/norns-art.test.ts`).
3. A colour change goes in `src/theme.css`, not the skin.
4. Open the page with `?hits=1` and check each red circle sits on its control and the screen canvas inside the glass, then take before and after screenshots for the PR.

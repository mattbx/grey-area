# The face window

The norns face in a browser window: the screen shows what matron sends the OLED, and the keys and encoders are clickable. It talks to matron over a local WebSocket, so the same page will later sit inside a native Mac (or iPad) window unchanged.

```
grey-area/phase0/run-norns-mac.sh       # also serves this folder on http://127.0.0.1:5557
open http://127.0.0.1:5557              # ?skin=<folder> picks another skin
```

Any static server works (`python3 -m http.server 5557 --bind 127.0.0.1` in this folder). The page can't be opened as a `file://` URL, because it fetches the skin.

## Controls

| | Mouse or trackpad | Keyboard |
| --- | --- | --- |
| K1-K3 | press and hold; shift-click latches a key down (click again to let go), so two keys can be held with one mouse | hold `1` `2` `3` |
| E1-E3 | scroll over a knob (up is clockwise), or drag up or right; each detent is its own event, as on the device | `Q`/`W`, `A`/`S`, `Z`/`X` (left key turns anticlockwise; hold to keep turning) |

Every control sends the same key and encoder events as the device's own, so the menu and scripts behave exactly as on the norns. If the window loses focus, held keys are let go; if the link drops, the page sends their key up when it reconnects.

## The link

matron's portable build listens on `ws://127.0.0.1:5558` (`GA_FACE_URL` changes it, `none` turns it off), a nanomsg bus socket like the REPL's. See `matron/src/platform/face_link.h`.

- matron sends a binary frame (8214 bytes) when the pixels are refreshed, when a panel setting changes (contrast, invert, gamma), and when the page says hello: the panel settings (on, display mode, contrast, pre-charge, gray table), then 128 x 64 levels, exactly the data the driver sent the OLED.
- The page sends `k <n> <z>`, `e <n> <d>` and `h`.

Like the REPL on 5555, the socket is on this Mac only but can't check which web page is connecting, so a page open in a browser here could read the screen and press keys. The REPL (which runs any Lua) is the bigger door.

Frames come from the ssd1322 driver, so matron must be built **without** `--desktop` (the Mac build is). With `--desktop`, `run-norns.sh` gives it the SDL screen instead.

## Light

`light.js` turns levels into light: the gray table (gamma) and contrast as the SSD1322 datasheet describes them, then sRGB. Two numbers in it are choices, not measurements: `EXPOSURE` (default contrast puts a full level just under white) and `GLOW` (level 1 still glows from pre-charge; raised from 0.004 to 0.03 on 2026-11-24 because awake's level-1 lines were invisible here but clear on Matt's norns; `?glow=0.05` on the page tries another value, for matching the device by eye). Both get calibrated against photos of Matt's norns (`scenarios/photo.json`). Pre-charge (`screen.brightness`, SYSTEM > DISPLAY brightness) isn't modelled yet: the frame carries it, but until the photos show how much it dims, changing it does nothing here while the device dims. `node test-light.mjs` checks the model against numbers worked out by hand.

## Skins

A skin is a folder in `skins/` holding an SVG and `skin.json`:

```json
{
  "art": "norns-silver.svg",
  "viewBox": [0, 0, 1400, 920],
  "screen": { "x": 140, "y": 540, "w": 560, "h": 280 },
  "pixel": "#ffffff",
  "controls": { "k1": { "cx": 162.5, "cy": 370, "r": 46.25 }, "e1": { ... }, ... }
}
```

Everything is in the SVG's own coordinates. The page lays the screen canvas and the control hit areas over the art, so the art needs no ids or hooks and can be swapped freely. `pixel` is the colour of a fully lit pixel.

`silver` is Matt's drawing, traced from a photo, so the shapes are right but the sizes are not measured (the screen mock that was inside it is removed, since the canvas covers it). The plan for exact art is a parametric SVG built from measurements of Matt's norns.

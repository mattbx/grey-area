# CLAUDE.md - Grey Area

Read this first in every session, then `grey-area/learnings.md`,
`grey-area/phase0/README.md` and the
plan (project files `research/norns-emulator-plan.md`).

## What this is

**Grey Area** is a port of monome norns to the Mac (and later the iPad): the
real norns userland (matron, crone, softcut, the SuperCollider engines) built
for another platform, not a hardware emulator. It is a fork of
[monome/norns](https://github.com/monome/norns) at `v2.9.4` (release 260102),
the version on the reference device (a stock norns).

- `main` holds the unmodified v2.9.4 import. Our changes are commits on top,
  kept as a clean patch series so they can be rebased onto later norns releases.
- `grey-area/` holds our own tools: the phase 0 parity kit (scenarios, the
  REPL driver, screen and audio comparison, device reference runs).

## Commands

Cloud (Ubuntu 24.04). `grey-area/phase0/build-norns.sh` builds the
dependencies (Cairo 1.16.0, FreeType 2.10.4, from source) and shows the exact
environment flags. The bundled waf 2.0.14 needs Python older than 3.11, so use
waf 2.0.27 (`WAF` below), which reads the same wscripts:

```
$WAF configure --desktop --portable --psleep-fallback -o build-portable
$WAF build -o build-portable
$WAF --alltests test -o build-portable   # --alltests: rerun tests whose binaries didn't change
./test-lua.sh                     # norns' Lua tests

# boot headless (the work dir needs a link called norns to this tree),
# then compare against the device's reference runs
mkdir -p /tmp/ga && ln -sfn "$PWD" /tmp/ga/norns
NORNS_BUILD=build-portable bash grey-area/phase0/run-norns.sh /tmp/ga
python3 grey-area/phase0/parity.py run grey-area/phase0/scenarios/draw.json --host localhost --local-dust /tmp/ga/we/dust --out /tmp/draw
python3 grey-area/phase0/parity.py compare /tmp/draw grey-area/phase0/runs/device-draw
```

CI (`.github/workflows/grey-area.yml`) runs on every pull request and push to
main, on Linux: the build and C/C++ tests (portable on x86-64 and arm64, stock
on arm64), `./test-lua.sh`, luacheck, norns' clang-format style, and parse
checks for our Python and shell tools. It doesn't run macOS, SuperCollider,
JACK or the parity runs, so paste the Mac and parity results in the PR too.
Actions was switched off until 2026-11-25 (the "Enable Actions on this
repository" button on the Actions tab; Settings > Actions still said "Allow
all actions"), which is why earlier PRs never showed checks.

Mac: see `grey-area/mac/README.md` (deps in a private prefix, SuperCollider 3.13 on JACK, `run-norns-mac.sh`). On macOS, `--portable` is on by default.

## Hard rules

- **GPL-3.** norns is GPL-3.0, so everything in this repo is too. **No code from
  here ever goes into capstan, sleeper or any other of the maintainer's repos.** Ideas
  only, written fresh.
- **The screen and Lua behaviour stay exact.** A change is checked against the
  device's reference runs (0 px difference) before it counts.
- **Usability beats copying the hardware** for controls (e.g. two keys at
  once), as long as helpers send the same key and encoder events.
- **Small, rebasable commits** on top of upstream. Keep platform code in
  `matron/src/platform/` and `*_portable.c` files where possible, so upstream
  files change as little as they can.
- **Workflow level: Light, until the maintainer says otherwise.** Commit or push only
  when the maintainer asks; a request for work in a thread covers the thread's own
  branch and one draft PR. Never commit to `main`, merge, tag or force push.

## How we verify

1. Build-check after every edit, then run the tests.
2. Run the null case before trusting a harness (two runs of the same build
   must match).
3. Measure behaviour, don't assume it; record the result in the kit README.
   A gotcha that cost time goes in `grey-area/learnings.md` as a rule, in the
   same commit as its fix.
4. Say plainly what was checked on the device, in the cloud, or not at all
   (anything Darwin-only needs the Mac).

## Working with the maintainer

- Experienced product designer and developer, fluent in TypeScript, learning
  C++ and DSP. Explain a C or C++ concept briefly the first time it comes up.
- Small steps, one at a time. Honest and direct, but kind.
- In anything you write: **short hyphens, never em dashes.**

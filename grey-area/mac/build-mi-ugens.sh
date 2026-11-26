#!/bin/bash
# Builds mi-UGens (Volker Boehm's SuperCollider ports of Mutable Instruments modules: MiPlaits,
# MiClouds, MiRings and more) for this Mac and installs them in the deps prefix
# ($GA_PREFIX/mi-UGens). run-norns-mac.sh links that folder into SuperCollider's Extensions
# folder when it is there, as it does sc3-plugins.
#
# Popular norns mods need them: emplaitress (Plaits, an nb voice) and fx_grains (Clouds). Their
# SuperCollider classes sit in dust/code, which sclang compiles at every start whether the mod
# is turned on or not. Without the UGens, StartUp stops on the missing class and norns says
# "SUPERCOLLIDER FAIL" for every script until the mod is removed.
#
# On the device those mods fetch a ready-built Linux copy themselves (schollz/oomph's
# prereqs, built from mi-UGens commit 762548f) into /home/we/.local/share/SuperCollider/
# Extensions. That path doesn't exist on a Mac and the binaries are Linux ones, so here we build
# the same commit from source instead. The mods still look in /home/we at each start and print
# "installing mi-UGens ... PLEASE RESTART"; that line is harmless here, ignore it.
#
# mi-UGens is its own repo (github.com/v7b1/mi-UGens, GPL-3), cloned into the deps folder,
# never into this repo. It compiles against SuperCollider's own source: the 3.13.0 tree the
# Mac build already uses.
#
# Needs cmake (brew install cmake).
# Usage: grey-area/mac/build-mi-ugens.sh            (again after a commit change; it rebuilds)
set -eu
MI_COMMIT=762548fd3d1fcf30e61a3176c1b764ec1cc82020   # the build the mods install on the device
GA_CLONE=$(cd "$(dirname "$0")/../.." && pwd)
. "$GA_CLONE/grey-area/mac/paths.sh"   # GA_PREFIX: ~/Library/GreyArea/prefix unless set
ga_paths
P=$GA_PREFIX
DEPS=$(dirname "$P")
SRC=${GA_MI_UGENS_SRC:-$DEPS/src/mi-UGens}
SC_SRC=${GA_SC_SRC:-$DEPS/src/sc-3.13.0}
JOBS=$(sysctl -n hw.ncpu 2>/dev/null || nproc)

command -v cmake > /dev/null || { echo "build-mi-ugens.sh: needs cmake (brew install cmake)" >&2; exit 1; }
[ -f "$SC_SRC/include/plugin_interface/SC_PlugIn.h" ] || {
  echo "build-mi-ugens.sh: no SuperCollider source at $SC_SRC (set GA_SC_SRC)" >&2; exit 1; }

if [ ! -d "$SRC/.git" ]; then
  git clone https://github.com/v7b1/mi-UGens.git "$SRC"
fi
cd "$SRC"
git cat-file -e "$MI_COMMIT^{commit}" 2>/dev/null || git fetch -q origin   # offline rebuilds work
git checkout -q --detach "$MI_COMMIT"
git submodule update -q --init --recursive

# One CMake project per UGen at this commit: the ten in the device's copy (its build.sh's list
# minus MiRipples). MiRipples uses x86 SSE code that doesn't build for ARM, neither the device
# nor Apple silicon, so the device's copy has its class but no plugin, and so does ours; the
# same goes for MiGrids, which build.sh never built. MiBraids needs its libsamplerate built
# first. The CMakeLists ask for old CMake versions, which CMake 4 refuses unless told the 3.5
# rules are fine.
CM="-DCMAKE_BUILD_TYPE=Release -DCMAKE_POLICY_VERSION_MINIMUM=3.5"
log="$SRC/build.log"; : > "$log"
echo "build-mi-ugens.sh: building libsamplerate"
cmake -S MiBraids/libsamplerate -B MiBraids/libsamplerate/build $CM \
  -DLIBSAMPLERATE_EXAMPLES=OFF -DBUILD_TESTING=OFF >> "$log" 2>&1 \
  && cmake --build MiBraids/libsamplerate/build -j "$JOBS" >> "$log" 2>&1 \
  || { echo "build-mi-ugens.sh: libsamplerate failed (all in $log):" >&2; tail -20 "$log" >&2; exit 1; }

STAGE="$SRC/stage"
rm -rf "$STAGE"; mkdir -p "$STAGE/plugins"
for U in MiBraids MiClouds MiElements MiMu MiOmi MiPlaits MiRings MiTides MiVerb MiWarps; do
  echo "build-mi-ugens.sh: building $U"
  rm -rf "$U/build"
  ulog="$SRC/build-$U.log"
  cmake -S "$U" -B "$U/build" $CM -DSC_PATH="$SC_SRC" > "$ulog" 2>&1 \
    && cmake --build "$U/build" -j "$JOBS" >> "$ulog" 2>&1 \
    || { echo "build-mi-ugens.sh: $U failed (all in $ulog):" >&2; grep -n -A3 "error:" "$ulog" | head -40 >&2; exit 1; }
  # .scx on macOS, .so on Linux
  bin=$(ls "$U/build/$U".scx "$U/build/$U".so 2>/dev/null | head -1)
  [ -n "$bin" ] || { echo "build-mi-ugens.sh: $U built but left no $U.scx or $U.so in $U/build" >&2; exit 1; }
  cp "$bin" "$STAGE/plugins/"
done
cp -R sc/* "$STAGE/"

D="$P/mi-UGens"
mkdir -p "$P"; rm -rf "$D"
mv "$STAGE" "$D"
echo "build-mi-ugens.sh: mi-UGens ${MI_COMMIT:0:7} installed in $D ($(find "$D/plugins" -name '*.scx' -o -name '*.so' | wc -l | tr -d ' ') plugins)"

#!/bin/bash
# Builds sc3-plugins, the community UGen collection the norns image installs next to
# SuperCollider, for this Mac and installs it in the deps prefix ($GA_PREFIX/sc3-plugins).
# Many norns engines use its UGens (Benjolis uses PulseDPW, for one); without it their
# SynthDefs fail to build, the engine never reports back, and the script sits on "loading...".
# run-norns-mac.sh links it into SuperCollider's Extensions folder when it is there, where
# sclang finds the classes and scsynth the plugins.
#
# It is its own repo (github.com/supercollider/sc3-plugins, GPL), cloned into the deps folder
# at the tag matching the SuperCollider the device runs (3.13.0), never into this repo. It
# compiles against SuperCollider's own source: the 3.13.0 tree the Mac build already uses.
#
# Needs cmake (brew install cmake).
# Usage: grey-area/mac/build-sc3-plugins.sh            (again after a tag change; it rebuilds)
set -eu
SC3_TAG=Version-3.13.0
GA_CLONE=$(cd "$(dirname "$0")/../.." && pwd)
. "$GA_CLONE/grey-area/mac/paths.sh"   # GA_PREFIX: ~/Library/GreyArea/prefix unless set
ga_paths
P=$GA_PREFIX
DEPS=$(dirname "$P")
SRC=${GA_SC3_PLUGINS_SRC:-$DEPS/src/sc3-plugins}
SC_SRC=${GA_SC_SRC:-$DEPS/src/sc-3.13.0}

command -v cmake > /dev/null || { echo "build-sc3-plugins.sh: needs cmake (brew install cmake)" >&2; exit 1; }
[ -f "$SC_SRC/include/plugin_interface/SC_PlugIn.h" ] || {
  echo "build-sc3-plugins.sh: no SuperCollider source at $SC_SRC (set GA_SC_SRC)" >&2; exit 1; }

if [ ! -d "$SRC/.git" ]; then
  git clone https://github.com/supercollider/sc3-plugins.git "$SRC"
fi
cd "$SRC"
git fetch -q --tags origin
git checkout -q --detach "$SC3_TAG"
git submodule update -q --init --recursive

# the norns image builds SuperCollider without supernova, so the plugins need no supernova
# versions either. IN_PLACE_BUILD=OFF so the macOS build installs where we say. Its CMakeLists
# asks for CMake 2.8, which CMake 4 refuses unless told the 3.5 rules are fine. Apple clang 21
# makes a chained comparison an error (NCAnalysisUGens/SMS.cpp: `0<=bufnum<= n`, a real bug
# upstream); the device's gcc only warns, so it is turned back into a warning here.
STAGE="$SRC/build/stage"
rm -rf "$SRC/build"
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DSC_PATH="$SC_SRC" -DSUPERNOVA=OFF \
  -DCMAKE_POLICY_VERSION_MINIMUM=3.5 -DCMAKE_CXX_FLAGS="-Wno-error=parentheses" \
  -DIN_PLACE_BUILD=OFF -DCMAKE_INSTALL_PREFIX="$STAGE" > build-cmake.log 2>&1 \
  || { tail -20 build-cmake.log; exit 1; }
# -k: on a failure, carry on with the rest, so one run lists every file that fails
if ! cmake --build build -j "$(sysctl -n hw.ncpu 2>/dev/null || nproc)" -- -k > build-make.log 2>&1; then
  echo "build-sc3-plugins.sh: the build failed; the errors (all in $SRC/build-make.log):" >&2
  grep -n -A3 "error:" build-make.log | head -60 >&2
  exit 1
fi
cmake --install build > build-install.log

# one folder holding classes and plugins together. macOS installs it like that (SC3plugins/);
# Linux (the cloud checks) splits the plugins out into lib/, so they are moved in
D="$P/sc3-plugins"
rm -rf "$D"
if [ -d "$STAGE/SC3plugins" ]; then
  mv "$STAGE/SC3plugins" "$D"
else
  mv "$STAGE/share/SuperCollider/Extensions/SC3plugins" "$D"
  mkdir -p "$D/plugins"
  mv "$STAGE"/lib*/SuperCollider/plugins/* "$D/plugins/"
fi
echo "build-sc3-plugins.sh: sc3-plugins $SC3_TAG installed in $D ($(find "$D" -name '*.scx' -o -name '*.so' | wc -l | tr -d ' ') plugins)"

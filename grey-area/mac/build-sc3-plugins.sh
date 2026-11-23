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
P=${GA_PREFIX:-$HOME/Github/audio-apps/grey-area-deps/prefix}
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
# asks for CMake 2.8, which CMake 4 refuses unless told the 3.5 rules are fine.
STAGE="$SRC/build/stage"
rm -rf "$SRC/build"
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DSC_PATH="$SC_SRC" -DSUPERNOVA=OFF \
  -DCMAKE_POLICY_VERSION_MINIMUM=3.5 -DIN_PLACE_BUILD=OFF -DCMAKE_INSTALL_PREFIX="$STAGE" > build-cmake.log
cmake --build build -j "$(sysctl -n hw.ncpu 2>/dev/null || nproc)" > build-make.log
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

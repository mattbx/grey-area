#!/bin/bash
# Builds maiden, monome's web editor for norns, for this Mac and installs it in the deps prefix
# ($GA_PREFIX/maiden), laid out as monome's release (tool/release.sh) lays it out on the device:
#   maiden          the server (Go)
#   app/build       the web app (React)
#   maiden.yaml     its config: catalogs and dust under $HOME/dust, which run-norns-mac.sh makes
#                   the user folder
#   dist/sources    the catalog sources (norns-community), copied into dust/data/sources on start
# run-norns-mac.sh starts it when it is there.
#
# maiden is its own repo (github.com/monome/maiden, GPL-3), not part of the norns tree, so it is
# cloned at a pinned commit into the deps folder, next to the prefix, and never into this repo.
# The pin is the last commit before norns 260102 (2.9.4, the release the reference norns runs): later
# commits follow norns' newer service layout.
#
# Needs Go, Node and yarn: brew install go node yarn
# Usage: grey-area/mac/build-maiden.sh            (again after a pin change; it rebuilds)
set -eu
MAIDEN_COMMIT=5587f2448c64a9868a9d3fdc386549ed2aea924d   # v1.1.6-1-g5587f24, 2023-08-02
GA_CLONE=$(cd "$(dirname "$0")/../.." && pwd)
. "$GA_CLONE/grey-area/mac/paths.sh"   # GA_PREFIX: ~/Library/GreyArea/prefix unless set
ga_paths
P=$GA_PREFIX
SRC=${GA_MAIDEN_SRC:-$(dirname "$P")/maiden-src}

for t in go node; do
  command -v "$t" > /dev/null || { echo "build-maiden.sh: needs $t (brew install go node yarn)" >&2; exit 1; }
done
if command -v yarn > /dev/null; then YARN=yarn; else YARN="npx --yes yarn@1.22.22"; fi

if [ ! -d "$SRC/.git" ]; then
  git clone https://github.com/monome/maiden.git "$SRC"
fi
cd "$SRC"
git fetch -q origin
git checkout -q --detach "$MAIDEN_COMMIT"

# the server, with the version maiden reports (as monome's Makefile sets it)
go build -ldflags="-X github.com/monome/maiden/cmd.version=$(git describe --tags) -X github.com/monome/maiden/cmd.compileTime=$(date -u +%Y-%m-%dT%H:%M)" -o maiden-built .

# the web app (gen-version.sh writes src/version.js from git describe). --ignore-optional skips
# fsevents 1.x, a file watcher for the dev server only, which no longer compiles against current
# Node and fills the log with C++ errors; the built app is byte-identical without it
(cd web && rm -rf build && $YARN install --frozen-lockfile --ignore-optional && $YARN build)
git checkout -q -- web/src/version.js 2>/dev/null || true

D="$P/maiden"
rm -rf "$D"
mkdir -p "$D/dist/sources" "$D/app"
mv maiden-built "$D/maiden"
cp maiden.yaml "$D/"
cp sources/*.json "$D/dist/sources/"
cp -R web/build "$D/app/"
echo "build-maiden.sh: maiden $(git describe --tags) installed in $D"

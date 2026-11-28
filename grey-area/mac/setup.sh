#!/bin/bash
# Sets up Grey Area on a Mac in one go: checks the tools, installs the Homebrew packages, builds
# the libraries norns needs at the device's versions (FreeType, fontconfig, Cairo, Lua,
# libmonome), SuperCollider 3.13.0 on JACK with sc3-plugins and mi-UGens, maiden, then Grey
# Area itself and its face page. Everything except the Homebrew packages goes into Grey Area's
# own folder (GA_HOME, default ~/Library/GreyArea; see grey-area/mac/paths.sh), so nothing
# system-wide changes and SuperCollider.app, if you have it, is untouched.
#
# Safe to run again: a step that is already done is skipped, so after a failure, fix what it
# says and run it again. The first run takes a while (SuperCollider is most of it). Each
# step's output goes to a log in ~/Library/GreyArea/logs (grey-area-deps/logs next to the
# clone, for an install from before ~/Library/GreyArea); a failed step shows its last 20 lines.
#
# Usage: grey-area/mac/setup.sh            set up, or finish setting up
#        grey-area/mac/setup.sh --check    list each step as done or to do, change nothing
#
# What each step does by hand, and why, is in grey-area/mac/README.md.
set -u
N=$(cd "$(dirname "$0")/../.." && pwd)
GA_CLONE=$N
. "$N/grey-area/mac/paths.sh"
ga_paths
. "$N/grey-area/mac/ui.sh"
ui_init

CHECK=0
case "${1:-}" in
  --check) CHECK=1 ;;
  "") ;;
  -h|--help) sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) echo "setup.sh: unknown option $1 (--check or --help)" >&2; exit 2 ;;
esac

P=$GA_PREFIX
SRC=$GA_DEPS/src
WAF=$GA_DEPS/waf-2.0.27
PATCHES=$N/grey-area/mac/patches
if command -v brew > /dev/null 2>&1; then B=$(brew --prefix); else B=/opt/homebrew; fi
JOBS=$(sysctl -n hw.ncpu 2>/dev/null || nproc 2>/dev/null || echo 4)
export GA_PREFIX GA_HOME

# Homebrew packages: the norns build's libraries, GNU find and uniq for norns' Lua, meson and
# cmake for jack-example-tools, sc3-plugins and mi-UGens, Node and pnpm for the face page, Go
# and yarn for maiden
BREW_PKGS="pkg-config liblo nanomsg libsndfile jack pixman libpng ncurses readline findutils coreutils meson cmake node pnpm go yarn"
NODE_MIN=22.12

# --- helpers ----------------------------------------------------------------------------------
# a library's version as installed in the prefix, ignoring Homebrew's copies
pc() { PKG_CONFIG_LIBDIR="$P/lib/pkgconfig" pkg-config --modversion "$1" 2>/dev/null; }
sha256() { shasum -a 256 "$1" | cut -d' ' -f1; }
# fetch URL SHA256: download into $SRC once, checked against its sha256
fetch() {
  f="$SRC/$(basename "$1")"
  if [ ! -f "$f" ] || [ "$(sha256 "$f")" != "$2" ]; then
    curl -fsSL --retry 3 -o "$f.part" "$1"
    [ "$(sha256 "$f.part")" = "$2" ] || { echo "$(basename "$1"): sha256 doesn't match" >&2; rm -f "$f.part"; return 1; }
    mv "$f.part" "$f"
  fi
}
# a version at least as new as another: version_ge 22.14.0 22.12
version_ge() { [ "$(printf '%s\n%s\n' "$2" "$1" | sort -t. -k1,1n -k2,2n -k3,3n | head -1)" = "$2" ]; }
missing_brew() {
  for p in $BREW_PKGS; do
    [ -d "$B/opt/$p" ] || brew list --versions "$p" > /dev/null 2>&1 || printf '%s ' "$p"
  done
}
node_version() { node --version 2>/dev/null | sed 's/^v//'; }
SC_APP=$P/SuperCollider/SuperCollider.app

# --- the steps: done_X says whether X is in place, build_X builds it (in a subshell, set -e,
# its output in the step's log) ---------------------------------------------------------------
STEPS="brew:Homebrew packages
waf:waf 2.0.27
freetype:FreeType 2.10.4
fontconfig:fontconfig 2.13.1
cairo:Cairo 1.16.0
lua:Lua 5.3.6
libmonome:libmonome 1.4.11
jacktools:jack-example-tools 4
sc:SuperCollider 3.13.0
sc3plugins:sc3-plugins 3.13.0
miugens:mi-UGens
maiden:maiden 1.1.6
norns:Grey Area
face:face page"

done_brew() { [ -z "$(missing_brew)" ] && version_ge "$(node_version)" "$NODE_MIN"; }
build_brew() ( set -ex
  m=$(missing_brew)
  # shellcheck disable=SC2086
  [ -z "$m" ] || brew install $m
  # a Node older than the face page needs: Homebrew's can be upgraded; another one first on PATH
  # (nvm, say) is yours to change
  if ! version_ge "$(node_version)" "$NODE_MIN"; then
    [ "$(command -v node)" = "$B/bin/node" ] && brew upgrade node
    version_ge "$(node_version)" "$NODE_MIN" || {
      echo "node on PATH ($(command -v node)) is $(node_version); the face page needs $NODE_MIN or later" >&2; exit 1; }
  fi
)

# waf 2.0.27 reads norns' wscripts; the bundled 2.0.14 needs Python older than 3.11
done_waf() { [ -f "$WAF" ] && [ "$(sha256 "$WAF")" = fe10e266c05063752d098787a7b934cd0d61092c8b072884f8a679c1c596dd6a ]; }
build_waf() ( set -ex
  fetch https://waf.io/waf-2.0.27 fe10e266c05063752d098787a7b934cd0d61092c8b072884f8a679c1c596dd6a
  cp "$SRC/waf-2.0.27" "$WAF"
)

# FreeType 2.10.4, the device's: its pkg-config version is the libtool one, 23.4.17
done_freetype() { [ "$(pc freetype2)" = 23.4.17 ]; }
build_freetype() ( set -ex
  fetch https://download.savannah.gnu.org/releases/freetype/freetype-2.10.4.tar.xz 86a854d8905b19698bbc8f23b860bc104246ce4854dcea8e3b0fb21284f75784
  cd "$SRC" && rm -rf freetype-2.10.4 && tar xf freetype-2.10.4.tar.xz && cd freetype-2.10.4
  ./configure --prefix="$P" --without-harfbuzz --without-brotli --without-bzip2 --without-png
  make -j"$JOBS"
  make install
)

# fontconfig 2.13.1 against our FreeType: Homebrew's would load a second FreeType into matron.
# Its fcatomic.h checks a macro today's SDK no longer defines and then does a 32-bit
# compare-and-swap on 64-bit pointers (fc-cache segfaults); including AvailabilityMacros.h
# defines it
done_fontconfig() { [ "$(pc fontconfig)" = 2.13.1 ]; }
build_fontconfig() ( set -ex
  fetch https://www.freedesktop.org/software/fontconfig/release/fontconfig-2.13.1.tar.bz2 f655dd2a986d7aa97e052261b36aa67b0a64989496361eca8d604e6414006741
  cd "$SRC" && rm -rf fontconfig-2.13.1 && tar xf fontconfig-2.13.1.tar.bz2 && cd fontconfig-2.13.1
  CPPFLAGS="-include AvailabilityMacros.h" PKG_CONFIG_PATH="$P/lib/pkgconfig" \
    ./configure --prefix="$P" --disable-docs --disable-nls --disable-static
  make -j"$JOBS"
  make install
)

# Cairo 1.16.0, the device's, with the same configure flags as phase0/build-norns.sh
done_cairo() { [ "$(pc cairo)" = 1.16.0 ] && [ "$(pc cairo-ft)" = 1.16.0 ]; }
build_cairo() ( set -ex
  fetch https://cairographics.org/releases/cairo-1.16.0.tar.xz 5e7b29b3f113ef870d1e3ecf8adf21f923396401604bda16d44be45e66052331
  cd "$SRC" && rm -rf cairo-1.16.0 && tar xf cairo-1.16.0.tar.xz && cd cairo-1.16.0
  PKG_CONFIG_PATH="$P/lib/pkgconfig:$B/lib/pkgconfig" ./configure --prefix="$P" \
    --disable-xlib --disable-xcb --disable-gobject --disable-quartz --disable-win32 --enable-ft --enable-fc \
    --enable-png --disable-svg --disable-pdf --disable-ps --disable-script --disable-interpreter --disable-trace \
    --disable-valgrind
  make -j"$JOBS"
  make install
)

# Lua 5.3.6, static, with the lua53.pc the norns build looks for and a lua5.3 name for test-lua.sh
done_lua() { [ "$(pc lua53)" = 5.3.6 ] && [ -x "$P/bin/lua5.3" ]; }
build_lua() ( set -ex
  fetch https://www.lua.org/ftp/lua-5.3.6.tar.gz fc5fd69bb8736323f026672b1b7235da613d7177e72558893a0bdcd320466d60
  cd "$SRC" && rm -rf lua-5.3.6 && tar xf lua-5.3.6.tar.gz && cd lua-5.3.6
  make macosx
  make install INSTALL_TOP="$P"
  ln -sfn lua "$P/bin/lua5.3"
  mkdir -p "$P/lib/pkgconfig"
  cat > "$P/lib/pkgconfig/lua53.pc" <<EOF
prefix=$P
libdir=\${prefix}/lib
includedir=\${prefix}/include

Name: Lua
Description: Lua 5.3.6 built from source for Grey Area (static liblua.a)
Version: 5.3.6
Cflags: -I\${includedir}
Libs: -L\${libdir} -llua -lm
EOF
)

# libmonome 1.4.11, with its own waf (run with python3: its shebang says python)
done_libmonome() { [ -f "$P/lib/libmonome.1.4.11.dylib" ] && [ -f "$P/include/monome.h" ]; }
build_libmonome() ( set -ex
  cd "$SRC" && rm -rf libmonome
  git clone -q --depth 1 --branch v1.4.11 https://github.com/monome/libmonome.git
  cd libmonome
  CFLAGS="-I$B/include" LDFLAGS="-L$B/lib" python3 ./waf configure --prefix="$P"
  python3 ./waf
  python3 ./waf install
)

# jack_connect, jack_disconnect and jack_lsp (Crone.sc calls jack_connect): Homebrew's jack
# ships only jackd. Only those two programs are needed, so a target that fails to build (the
# jack_simdtests test does) doesn't matter
done_jacktools() { [ -x "$P/bin/jack_connect" ] && [ -x "$P/bin/jack_lsp" ] && [ -e "$P/bin/jack_disconnect" ]; }
build_jacktools() ( set -ex
  cd "$SRC" && rm -rf jack-example-tools
  git clone -q --depth 1 --branch 4 https://github.com/jackaudio/jack-example-tools.git
  cd jack-example-tools
  LDFLAGS="-L$B/opt/jack/lib" CFLAGS="-I$B/opt/jack/include" meson setup build --prefix="$P" \
    -Dalsa_in_out=disabled -Djack_net=disabled -Djack_netsource=disabled -Djack_rec=disabled \
    -Dopus_support=disabled -Dreadline_support=disabled -Dzalsa=disabled
  ninja -C build -k 0 || true
  mkdir -p "$P/bin"
  cp build/tools/jack_connect build/tools/jack_lsp "$P/bin/"
  ln -sfn jack_connect "$P/bin/jack_disconnect"   # jack_connect switches on its name
)

# SuperCollider 3.13.0 on JACK, as the device runs it (SuperCollider.app uses CoreAudio). Two
# upstream Boost fixes so clang 21 compiles its bundled Boost (patches/). On macOS its CMake
# installs the class library only inside the Qt IDE bundle, so it is copied in by hand, without
# GUI and Ableton as on Linux. sclang and scsynth get small wrapper scripts in $P/bin: through a
# symlink sclang can't find its class library
done_sc() {
  [ -x "$SC_APP/Contents/MacOS/sclang" ] && [ -x "$SC_APP/Contents/Resources/scsynth" ] \
    && [ -d "$SC_APP/Contents/Resources/SCClassLibrary" ] && grep -qF "$SC_APP" "$P/bin/sclang" 2>/dev/null
}
build_sc() ( set -ex
  cd "$SRC"
  if [ ! -d sc-3.13.0/.git ]; then
    rm -rf sc-3.13.0
    git clone -q --depth 1 --branch Version-3.13.0 --recurse-submodules --shallow-submodules \
      https://github.com/supercollider/supercollider.git sc-3.13.0
  fi
  cd sc-3.13.0
  patch=$PATCHES/sc-3.13.0-boost-clang21.diff
  if git apply --check "$patch" 2>/dev/null; then git apply "$patch"; else git apply -R --check "$patch"; fi
  rm -rf build && mkdir build && cd build
  cmake .. -DCMAKE_INSTALL_PREFIX="$P" -DCMAKE_PREFIX_PATH="$B" -DCMAKE_BUILD_TYPE=Release \
    -DAUDIOAPI=jack -DSC_QT=OFF -DSC_IDE=OFF -DSUPERNOVA=OFF -DSC_EL=OFF -DSC_VIM=OFF -DSC_ED=OFF \
    -DSC_ABLETON_LINK=OFF -DNO_X11=ON -DENABLE_TESTSUITE=OFF -DSC_HIDAPI=OFF -DINSTALL_HELP=OFF \
    -DCMAKE_POLICY_VERSION_MINIMUM=3.5 -DCMAKE_CXX_FLAGS="-D_LIBCPP_ENABLE_CXX17_REMOVED_UNARY_BINARY_FUNCTION"
  make -j"$JOBS"
  make install
  rsync -a --delete --exclude 'GUI/' --exclude 'Ableton/' ../SCClassLibrary "$SC_APP/Contents/Resources/"
  mkdir -p "$P/bin"
  for w in sclang:MacOS/sclang scsynth:Resources/scsynth; do
    printf '#!/bin/sh\n# SuperCollider 3.13.0 (JACK) lives in an app-bundle layout; sclang finds its class library\n# and scsynth its plugins only when started by its real path, not through a symlink\nexec "%s" "$@"\n' \
      "$SC_APP/Contents/${w#*:}" > "$P/bin/${w%%:*}"
    chmod +x "$P/bin/${w%%:*}"
  done
  "$P/bin/scsynth" -v
)

# the community UGens the norns image installs, and the Mutable Instruments ones popular mods
# need: their own scripts, which install into the prefix
done_sc3plugins() { [ -d "$P/sc3-plugins" ]; }
build_sc3plugins() { bash "$N/grey-area/mac/build-sc3-plugins.sh"; }
done_miugens() { [ -d "$P/mi-UGens" ]; }
build_miugens() { bash "$N/grey-area/mac/build-mi-ugens.sh"; }
# (the app is copied in after the binary, so a half-finished install has no app)
done_maiden() { [ -x "$P/maiden/maiden" ] && [ -d "$P/maiden/app/build" ]; }
build_maiden() { bash "$N/grey-area/mac/build-maiden.sh"; }

# Grey Area itself: its submodules fetched (softcut-lib and others, for a clone made without
# --recurse-submodules; quick when they are already there), configured once (again when the
# prefix moved), then built, which only compiles what changed
done_norns() { return 1; }
build_norns() ( set -ex
  cd "$N"
  if [ -e .git ]; then git submodule update --init --recursive; fi
  . grey-area/mac/env-mac.sh
  if [ ! -f build-mac/c4che/_cache.py ] || ! grep -qF -- "-L$P/lib" build-mac/c4che/_cache.py; then
    python3 "$WAF" configure --portable -o build-mac
  fi
  python3 "$WAF" build
)
# the face page (TypeScript, built by Vite): the run script builds it when it changes, so this
# only saves the first start the wait
done_face() { return 1; }
build_face() { bash "$N/grey-area/phase0/run-norns-mac.sh" build-face; }

# --- checks before building -------------------------------------------------------------------
ui_banner setup
FAILED=0
precheck_fail() { ui_fail "$1" "$2"; shift 2; for l in "$@"; do ui_note "$l"; done; FAILED=1; }
if [ "$(uname)" = Darwin ]; then
  if [ "$(uname -m)" = arm64 ]; then ui_ok "macOS" "$(sw_vers -productVersion), Apple silicon"
  else ui_warn "macOS" "$(sw_vers -productVersion), $(uname -m): only tried on Apple silicon"; fi
else
  precheck_fail "macOS" "this is $(uname): setup.sh is for macOS"
fi
if xcode-select -p > /dev/null 2>&1; then ui_ok "Command Line Tools"
else precheck_fail "Command Line Tools" "not installed" "Install them with: xcode-select --install"; fi
if command -v brew > /dev/null 2>&1; then ui_ok "Homebrew" "$B"
else precheck_fail "Homebrew" "not installed" "Install it from https://brew.sh, then run setup again"; fi
bad=$(ga_home_bad_chars "$GA_WE")
if [ -z "$bad" ]; then ui_ok "norns home" "$GA_WE"
elif link=$(ga_link_for "$GA_WE"); then
  # run-norns-mac.sh runs it through a clean link (paths.sh)
  ui_ok "norns home" "$GA_WE, run through $link (its path has: $bad)"
else
  precheck_fail "norns home" "$GA_WE has: $bad, and GA_LINK_DIR too" \
    "Scripts that use the nb library can't load from a path with - % ( ) [ * + ? in it," \
    "and norns' shell commands split paths at spaces. Set GA_LINK_DIR to a folder without them."
fi
if [ "$GA_PREFIX" = "$GA_OLD_DEPS/prefix" ]; then ui_ok "deps" "using the earlier build in $GA_PREFIX"
else ui_ok "deps" "$GA_PREFIX"; fi
echo

if [ "$CHECK" = 1 ]; then
  n=$(printf '%s\n' "$STEPS" | wc -l | tr -d ' ')
  i=0
  while IFS=: read -r key title; do
    i=$((i + 1))
    case "$key" in
      norns|face) ui_skip "$i/$n $title" "builds what changed, each run" ;;
      *) if "done_$key"; then ui_ok "$i/$n $title" "done"; else ui_skip "$i/$n $title" "to do"; fi ;;
    esac
  done <<EOF
$STEPS
EOF
  exit 0
fi
[ "$FAILED" = 0 ] || { echo; echo "Fix the line marked ✗ above, then run setup again."; exit 1; }

# --- the build --------------------------------------------------------------------------------
mkdir -p "$SRC" "$P"
LOGS="$GA_DEPS/logs/setup-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$LOGS"
echo "Logs: $LOGS"
echo
n=$(printf '%s\n' "$STEPS" | wc -l | tr -d ' ')
i=0
T0=$SECONDS
# the steps come in on fd 3, so a step's own reads can't eat the list
while IFS=: read -r key title <&3; do
  i=$((i + 1))
  label="$i/$n $title"
  if "done_$key"; then ui_ok "$label" "already done"; continue; fi
  log="$LOGS/$(printf '%02d' "$i")-$key.log"
  t=$SECONDS
  # sc3-plugins' build writes its own log; the bar reads that one
  UI_PROGRESS_LOG=""
  [ "$key" = sc3plugins ] && UI_PROGRESS_LOG=$SRC/sc3-plugins/build-make.log
  if ui_run "$label" "$log" "build_$key" && { [ "$key" = norns ] || [ "$key" = face ] || "done_$key"; }; then
    ui_ok "$label" "$(ui_time $((SECONDS - t)))"
  else
    ui_fail "$label" "$(ui_time $((SECONDS - t)))"
    echo
    [ $((SECONDS - T0)) -lt 60 ] || ui_chime fail "Setup stopped at step $i"
    if [ "$UI_TTY" = 1 ]; then
      lines=()
      while IFS= read -r l; do lines+=("$(ui_dim "$l")"); done <<ERRORS
$(ui_errors "$log" 6)
ERRORS
      ui_card fail "$(ui_bold "Setup stopped at step $i:") $title" "" "${lines[@]}" "" \
        "Log    $(ui_link "file://$log" "$(printf '%s' "$log" | sed "s|^$HOME/|~/|")")" \
        "Then   fix it and run setup again. Done steps are skipped."
    else
      ui_tail "$log" 20
      echo
      echo "Setup stopped at step $i. Fix what the log says, then run it again: finished steps are skipped."
    fi
    exit 1
  fi
done 3<<EOF
$STEPS
EOF

echo
took=$(ui_time $((SECONDS - T0)))
[ $((SECONDS - T0)) -lt 60 ] || ui_chime ok "Set up in $took"
case "$PWD/" in
  "$N"/*) run=$(python3 -c 'import os,sys; print(os.path.relpath(sys.argv[1]))' "$N/grey-area/run") ;;
  *) run="$N/grey-area/run" ;;
esac
case "$run" in */*) ;; *) run="./$run" ;; esac
if [ "$UI_TTY" = 0 ]; then
  ui_ok "Ready" "set up in $took"
  echo
  echo "Start Grey Area:   $run"
  echo "Then open:         http://127.0.0.1:5557"
  exit 0
fi
ui_card ok "$(ui_bold Ready)  set up in $took" "" "Start   $run" "Open    $(ui_link http://127.0.0.1:5557)"
echo
if ui_ask "Start Grey Area now?" Start Later 15; then
  echo
  GA_NO_BANNER=1 exec bash "$N/grey-area/run"
fi

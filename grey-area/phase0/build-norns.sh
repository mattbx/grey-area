#!/bin/bash
# Builds stock norns v2.9.4 (release 260102, as on the reference device) in desktop mode on Ubuntu 24.04 x86_64
# (a cloud thread), linked against the device's Cairo 1.16.0 and FreeType 2.10.4.
# Usage: build-norns.sh <work dir>     (needs root for apt and the libmonome install)
set -e
W=${1:?work dir}; mkdir -p $W; cd $W
P=$W/deps/prefix

apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq build-essential pkg-config git \
  libevdev-dev liblo-dev libudev-dev libcairo2-dev liblua5.3-dev lua5.3 \
  libavahi-compat-libdnssd-dev libasound2-dev libncurses-dev libsndfile1-dev \
  libjack-jackd2-dev jackd2 libnanomsg-dev libgpiod-dev libsdl2-dev libglib2.0-dev \
  libpixman-1-dev libpng-dev libfontconfig-dev \
  supercollider-language supercollider-server supercollider-dev xvfb

# libmonome, from source as norns' readme-setup.md says
[ -d libmonome ] || git clone -q --depth 1 https://github.com/monome/libmonome.git
(cd libmonome && ./waf configure --prefix=/usr/local && ./waf && ./waf install)
echo /usr/local/lib64 > /etc/ld.so.conf.d/local64.conf; ldconfig

# the device's Cairo and FreeType (Raspberry Pi OS bullseye: 1.16.0, 2.10.4)
mkdir -p deps && cd deps
[ -f cairo-1.16.0.tar.xz ] || curl -sfLO https://cairographics.org/releases/cairo-1.16.0.tar.xz
[ -f freetype-2.10.4.tar.xz ] || curl -sfLO https://download.savannah.gnu.org/releases/freetype/freetype-2.10.4.tar.xz
echo "00e81842ae5e81bb0343108884eb5205be0eac14  cairo-1.16.0.tar.xz" | sha1sum -c
echo "86a854d8905b19698bbc8f23b860bc104246ce4854dcea8e3b0fb21284f75784  freetype-2.10.4.tar.xz" | sha256sum -c
tar xf freetype-2.10.4.tar.xz && (cd freetype-2.10.4 && ./configure --prefix=$P --without-harfbuzz --without-brotli --without-bzip2 && make -j4 && make install)
tar xf cairo-1.16.0.tar.xz && (cd cairo-1.16.0 && PKG_CONFIG_PATH=$P/lib/pkgconfig ./configure --prefix=$P \
  --disable-xlib --disable-xcb --disable-gobject --disable-quartz --disable-win32 --enable-ft --enable-fc \
  --enable-png --disable-svg --disable-pdf --disable-ps --disable-script --disable-interpreter --disable-trace \
  --disable-valgrind && make -j4 && make install)
cd $W

# norns at the 260102 tag, plus the portable-build patch
[ -d norns ] || git clone -q --depth 1 --branch v2.9.4 https://github.com/monome/norns.git
cd norns
git submodule update --init --recursive --depth 1
git apply --check $(dirname $0)/patches/norns-v2.9.4-portable-build.patch 2>/dev/null && git apply $(dirname $0)/patches/norns-v2.9.4-portable-build.patch || true
# the bundled waf 2.0.14 needs Python < 3.11 ('imp', 'rU'); waf 2.0.27 reads the same wscripts
[ -f ../waf-2.0.27 ] || curl -sfL https://waf.io/waf-2.0.27 -o ../waf-2.0.27
export PKG_CONFIG_PATH=$P/lib/pkgconfig:/usr/local/lib64/pkgconfig
# newer gcc and libstdc++ than the device's: missing <string> include, -Werror on fortify warnings
LDFLAGS="-Wl,-rpath,$P/lib" CXXFLAGS="-include string -include cstdint" \
CFLAGS="-Wno-error=unused-result -Wno-error=stringop-truncation -Wno-error=format-truncation -Wno-error=format-security $(pkg-config --cflags glib-2.0)" \
  python3 ../waf-2.0.27 configure --desktop
python3 ../waf-2.0.27 build -j4
python3 ../waf-2.0.27 test
bash test-lua.sh
ldd build/matron/matron | grep -E "cairo|freetype"

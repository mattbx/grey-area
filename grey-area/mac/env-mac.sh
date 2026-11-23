# source this from the grey-area clone: sets the environment for the macOS build
# (deps built into ~/Github/audio-apps/grey-area-deps/prefix: FreeType 2.10.4, fontconfig
# 2.13.1, Cairo 1.16.0, Lua 5.3.6, libmonome; the rest from Homebrew)
D=$HOME/Github/audio-apps/grey-area-deps
P=$D/prefix
B=$(brew --prefix)
export WAF=$D/waf-2.0.27   # run as: python3 $WAF ...
export PKG_CONFIG_PATH=$P/lib/pkgconfig:$B/opt/ncurses/lib/pkgconfig:$B/lib/pkgconfig
# clang 21 turns these upstream-code warnings into errors under -Werror; same idea as the
# -Wno-error flags build-norns.sh passes for GCC 13
WNOERR="-Wno-error=deprecated-non-prototype -Wno-error=parentheses-equality -Wno-error=format-security"
# tests/wscript links no pkg-config libraries, so the tests find Lua, Cairo and liblo headers only
# through these paths (on Linux they are in /usr/include)
export CFLAGS="-I$P/include -I$B/opt/liblo/include -I$B/opt/readline/include $WNOERR"
export CXXFLAGS="-I$P/include -I$B/opt/liblo/include"
export LDFLAGS="-L$P/lib -L$B/opt/readline/lib -Wl,-rpath,$P/lib"
export FONTCONFIG_FILE=$P/etc/fonts/fonts.conf

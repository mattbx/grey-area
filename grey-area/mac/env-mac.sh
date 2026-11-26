# source this (bash or zsh): sets the environment for building Grey Area on macOS by hand.
# setup.sh does this for you. The deps (FreeType 2.10.4, fontconfig 2.13.1, Cairo 1.16.0,
# Lua 5.3.6, libmonome) are in GA_PREFIX, default ~/Library/GreyArea/prefix (paths.sh); the
# rest come from Homebrew.
# shellcheck disable=SC2296  # ${(%):-%x} is zsh's name for the sourced file
if [ -n "${BASH_SOURCE:-}" ]; then _ga_env=${BASH_SOURCE[0]}; elif [ -n "${ZSH_VERSION:-}" ]; then _ga_env=${(%):-%x}; else _ga_env=grey-area/mac/env-mac.sh; fi
GA_CLONE=$(cd "$(dirname "$_ga_env")/../.." && pwd)
. "$GA_CLONE/grey-area/mac/paths.sh"
ga_paths
D=$GA_DEPS
P=$GA_PREFIX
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
unset _ga_env

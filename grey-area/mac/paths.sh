# shellcheck shell=sh disable=SC2034  # sourced: its variables are for the caller
# Grey Area's folders on the Mac, in one place. Sourced (sh, bash or zsh) by setup.sh,
# env-mac.sh, the build scripts and run-norns-mac.sh, after they set GA_CLONE to this clone.
#
#   GA_HOME     Grey Area's own folder, default ~/Library/GreyArea:
#     prefix    GA_PREFIX: everything setup.sh builds (Cairo, SuperCollider, maiden...)
#     src       sources, waf and build logs, next to the prefix
#     we        GA_WE: norns' home (HOME for matron, crone and sclang): logs, settings,
#               the norns -> clone link and the dust -> user folder link
#   GA_USER_DIR your norns files (dust), default ~/Documents/Grey Area
#
# Each can be set on its own; GA_HOME moves all three of its folders at once.
#
# norns' home must not have any of - % ( ) [ * + ? or a space in it: the nb library, vendored
# into many scripts, builds a Lua pattern from that path (those characters are magic in one),
# and norns' own Lua passes paths to the shell unquoted (os.execute("mkdir -p " .. path) in
# lua/lib/util.lua), so a space splits them. ga_home_ok checks it. The user folder is reached
# through the dust link, so a space there is fine.
#
# An install made before GA_HOME existed kept everything in a grey-area-deps folder next to the
# clone. Its prefix can't move (the libraries and wrappers have its path built in), so it is used
# where it is as long as ~/Library/GreyArea has no prefix of its own; its norns home is moved
# into GA_HOME by run-norns-mac.sh (ga_old_we names it).
ga_paths() {
  GA_OLD_DEPS="$(dirname "$GA_CLONE")/grey-area-deps"
  if [ -z "${GA_HOME:-}" ]; then
    GA_HOME="$HOME/Library/GreyArea"
    if [ -z "${GA_PREFIX:-}" ] && [ ! -d "$GA_HOME/prefix" ] && [ -d "$GA_OLD_DEPS/prefix" ]; then
      GA_PREFIX="$GA_OLD_DEPS/prefix"
    fi
  fi
  GA_PREFIX=${GA_PREFIX:-$GA_HOME/prefix}
  GA_DEPS=$(dirname "$GA_PREFIX")
  GA_WE=${GA_WE:-$GA_HOME/we}
  GA_USER_DIR=${GA_USER_DIR:-$HOME/Documents/Grey Area}
}

# the characters in $1 that break a norns home, space separated ("" when it is fine)
ga_home_bad_chars() {
  _bad=""
  case "$1" in *-*) _bad="$_bad -" ;; esac
  case "$1" in *%*) _bad="$_bad %" ;; esac
  case "$1" in *\(*) _bad="$_bad (" ;; esac
  case "$1" in *\)*) _bad="$_bad )" ;; esac
  case "$1" in *\[*) _bad="$_bad [" ;; esac
  case "$1" in *\**) _bad="$_bad *" ;; esac
  case "$1" in *+*) _bad="$_bad +" ;; esac
  case "$1" in *\?*) _bad="$_bad ?" ;; esac
  case "$1" in *" "*) _bad="$_bad space" ;; esac
  printf '%s' "${_bad# }"
}
ga_home_ok() { [ -z "$(ga_home_bad_chars "$1")" ]; }

# the old norns home to move into GA_WE, when there is one and GA_WE doesn't exist yet
ga_old_we() {
  [ -d "$GA_OLD_DEPS/we" ] && [ ! -L "$GA_OLD_DEPS/we" ] && [ ! -e "$GA_WE" ] && echo "$GA_OLD_DEPS/we"
}

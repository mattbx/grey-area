# shellcheck shell=bash
# Grey Area's terminal output, shared by setup.sh and run-norns-mac.sh (bash, including the
# bash 3.2 macOS ships). Source it, then call ui_init.
#
# One line per step or part: a mark, a label, a detail.
#   green ✓    done or running
#   yellow !   works, with a caveat
#   red ✗      failed or not running
#   plain -    skipped or turned off
# On a terminal there is a little more: a banner, a spinner (with a bar when the step's log
# counts its progress), and cards for "ready", "running" and "stopped". Colours are soft, taken
# from the face page (style.css), and only ever on marks, bars, borders and dim text. None of it
# when the output isn't a terminal or NO_COLOR is set (no-color.org): then it's the plain lines.
# gum (Charm's terminal toolkit, MIT: brew install gum) is optional: it only asks setup's
# "Start Grey Area now?". GA_PLAIN=1 turns gum off.

ui_init() {
  UI_TTY=0 UI_GUM="" UI_OK="" UI_WARN="" UI_FAIL="" UI_OFF=""
  if [ -t 1 ] && [ "${TERM:-dumb}" != dumb ]; then UI_TTY=1; fi
  UI_DIM="" UI_LED="" UI_BAR="" UI_B=""
  if [ "$UI_TTY" = 1 ] && [ -z "${NO_COLOR:-}" ]; then
    UI_OFF=$'\033[0m' UI_B=$'\033[1m'
    if [ "$(tput colors 2>/dev/null || echo 8)" -ge 256 ]; then
      # 256-colour picks near the face page's link dot greens and amber, --page-alert and --led
      # (grey-area/face/src/theme.css)
      UI_OK=$'\033[38;5;108m' UI_WARN=$'\033[38;5;179m' UI_FAIL=$'\033[38;5;167m'
      UI_DIM=$'\033[38;5;243m' UI_LED=$'\033[38;5;230m' UI_BAR=$'\033[38;5;252m'  # bar = the Start button
    else
      UI_OK=$'\033[32m' UI_WARN=$'\033[33m' UI_FAIL=$'\033[31m' UI_DIM=$'\033[2m' UI_LED=""
    fi
  fi
  if [ "$UI_TTY" = 1 ] && [ -z "${GA_PLAIN:-}" ] && command -v gum > /dev/null 2>&1; then UI_GUM=gum; fi
  UI_W=${UI_W:-26}   # label column width
}

# ui_line COLOUR MARK LABEL [DETAIL]
ui_line() {
  if [ -n "${4:-}" ]; then
    printf '  %s%s%s %-*s %s\n' "$1" "$2" "$UI_OFF" "$UI_W" "$3" "$4"
  else
    printf '  %s%s%s %s\n' "$1" "$2" "$UI_OFF" "$3"
  fi
}
ui_ok()   { ui_line "$UI_OK" "✓" "$@"; }
ui_warn() { ui_line "$UI_WARN" "!" "$@"; }
ui_fail() { ui_line "$UI_FAIL" "✗" "$@"; }
ui_skip() { ui_line "" "-" "$@"; }
# an indented line under a step: a hint, a path, a command to run
ui_note() { printf '    %s\n' "$*"; }

# 75 -> 1m15s
ui_time() {
  s=$1
  if [ "$s" -ge 3600 ]; then printf '%dh%02dm' $((s / 3600)) $((s % 3600 / 60))
  elif [ "$s" -ge 60 ]; then printf '%dm%02ds' $((s / 60)) $((s % 60))
  else printf '%ds' "$s"; fi
}

# a process and everything it started, deepest first (pgrep -P is on macOS and Linux)
ui_kill_tree() {
  for c in $(pgrep -P "$1" 2>/dev/null); do ui_kill_tree "$c"; done
  kill "$1" 2>/dev/null
}

# ui_bar PERCENT WIDTH: a bar of blocks, eighths at the edge so it moves smoothly. (Arrays,
# not substrings: bash slices bytes, not characters, when the locale isn't UTF-8.)
UI_EIGHTHS=("" ▏ ▎ ▍ ▌ ▋ ▊ ▉)
ui_bar() {
  _p=$1 _w=$2
  [ "$_p" -gt 100 ] && _p=100
  _e=$((_p * _w * 8 / 100)) _j=0 _out="$UI_BAR"
  while [ $_j -lt $((_e / 8)) ]; do _out="${_out}█"; _j=$((_j + 1)); done
  if [ $_j -lt "$_w" ] && [ $((_e % 8)) -gt 0 ]; then _out="$_out${UI_EIGHTHS[$((_e % 8))]}"; _j=$((_j + 1)); fi
  _out="$_out$UI_DIM"
  while [ $_j -lt "$_w" ]; do _out="${_out}░"; _j=$((_j + 1)); done
  printf '%s%s' "$_out" "$UI_OFF"
}

# how far a build log says it is, in percent, or nothing: make via cmake prints "[ 45%]",
# ninja and waf print "[123/456]". Only the end of the log is read.
ui_log_pct() {
  tail -c 4000 "$1" 2>/dev/null | grep -oE '^\[ *[0-9]+(%|/ *[0-9]+)\]' | tail -1 | tr -d '[] ' |
    awk -F/ '{ if ($2 > 0) printf "%d", $1 * 100 / $2; else { sub("%", "", $1); printf "%d", $1 } }'
}

# ui_run TITLE LOG COMMAND...: runs COMMAND (a function or a program) with all its output in
# LOG, showing TITLE with a spinner and the time while it runs, and a bar when the log counts
# its progress (UI_PROGRESS_LOG reads another log for that, for a step whose build writes its
# own). Returns COMMAND's status. Prints nothing when done: the caller prints the result line.
# Ctrl-C stops COMMAND and everything it started.
ui_run() {
  _title=$1 _log=$2; shift 2
  _plog=${UI_PROGRESS_LOG:-$_log}
  _mark=""
  if [ "$UI_TTY" = 1 ] && [ "$_plog" != /dev/null ]; then
    # a progress log left by an earlier run doesn't count until it is written again
    _mark=$(mktemp "${TMPDIR:-/tmp}/ga-ui.XXXXXX" 2>/dev/null)
  fi
  "$@" > "$_log" 2>&1 < /dev/null &
  _pid=$!
  trap 'ui_kill_tree $_pid; [ "$UI_TTY" = 1 ] && printf "\r\033[K\033[?25h"; rm -f "$_mark"; exit 130' INT TERM
  if [ "$UI_TTY" = 1 ]; then
    _frames=(⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏)
    _i=0 _t0=$SECONDS _pct=""
    printf '\033[?25l'
    while kill -0 "$_pid" 2>/dev/null; do
      # the log is read every half second, the spinner moves every tenth
      if [ -n "$_mark" ] && [ $((_i % 5)) = 0 ] && [ "$_plog" -nt "$_mark" ]; then _pct=$(ui_log_pct "$_plog"); fi
      _el="$UI_DIM$(ui_time $((SECONDS - _t0)))$UI_OFF"
      if [ -n "$_pct" ]; then
        printf '\r  %s %-*s %s %3s%%  %s\033[K' "${_frames[$((_i % 10))]}" "$UI_W" "$_title" "$(ui_bar "$_pct" 24)" "$_pct" "$_el"
      else
        printf '\r  %s %-*s %s\033[K' "${_frames[$((_i % 10))]}" "$UI_W" "$_title" "$_el"
      fi
      _i=$((_i + 1))
      sleep 0.1
    done
    printf '\r\033[K\033[?25h'
  fi
  wait "$_pid"
  _st=$?
  trap - INT TERM
  [ -z "$_mark" ] || rm -f "$_mark"
  return $_st
}

# ui_link URL [TEXT]: a clickable link in terminals known to support them (OSC 8), plain TEXT
# elsewhere, Terminal.app included
ui_link() {
  case "${TERM_PROGRAM:-}" in
    iTerm.app|WezTerm|ghostty|vscode)
      # shellcheck disable=SC1003  # the \\ is OSC 8's string terminator, not an escaped quote
      [ -n "$UI_OFF" ] && { printf '\033]8;;%s\033\\%s\033]8;;\033\\' "$1" "${2:-$1}"; return; } ;;
  esac
  printf '%s' "${2:-$1}"
}

# ui_card COLOUR LINE...: a rounded box round the lines, its border in COLOUR (ok, warn, fail
# or dim). On a terminal only; callers print plain lines otherwise. Lines may hold colour and
# links: their width is counted without them. Keep lines ASCII apart from those, so the width
# is right in any locale.
ui_vis() { printf '%s' "$1" | sed -e $'s/\033\\]8;;[^\033]*\033\\\\//g' -e $'s/\033\\[[0-9;]*m//g'; }
ui_card() {
  case "$1" in ok) _c=$UI_OK ;; warn) _c=$UI_WARN ;; fail) _c=$UI_FAIL ;; *) _c=$UI_DIM ;; esac
  shift
  _w=0
  for _l in "$@"; do _v=$(ui_vis "$_l"); [ ${#_v} -gt "$_w" ] && _w=${#_v}; done
  _rule="" _j=0
  while [ $_j -lt $((_w + 4)) ]; do _rule="${_rule}─"; _j=$((_j + 1)); done
  printf '  %s╭%s╮%s\n' "$_c" "$_rule" "$UI_OFF"
  for _l in "$@"; do
    _v=$(ui_vis "$_l")
    printf '  %s│%s  %s%*s  %s│%s\n' "$_c" "$UI_OFF" "$_l" "$((_w - ${#_v}))" "" "$_c" "$UI_OFF"
  done
  printf '  %s╰%s╯%s\n' "$_c" "$_rule" "$UI_OFF"
}
ui_dim() { printf '%s%s%s' "$UI_DIM" "$*" "$UI_OFF"; }
ui_bold() { printf '%s%s%s' "$UI_B" "$*" "$UI_OFF"; }

# ui_banner SUBTITLE: Grey Area's name in a box, with a little norns screen whose level moves
# for a second. On a terminal only; elsewhere one plain line.
UI_WAVE=(▁ ▂ ▃ ▅ ▇ ▅ ▃ ▂ ▁ ▂ ▃ ▅)
ui_wave() { _wv="" _m=0; while [ $_m -lt 12 ]; do _wv="$_wv${UI_WAVE[$(((_m + $1) % 12))]}"; _m=$((_m + 1)); done; printf '%s' "$_wv"; }
ui_banner() {
  if [ "$UI_TTY" = 0 ]; then printf '\nGrey Area %s\n\n' "$1"; return; fi
  # the inside: 2 spaces, 12 wave cells, 4 spaces, the name, 2 spaces, the subtitle, 2 spaces
  _inner=$((2 + 12 + 4 + 9 + 2 + ${#1} + 2))
  _rule="" _j=0
  while [ $_j -lt "$_inner" ]; do _rule="${_rule}─"; _j=$((_j + 1)); done
  _frame() {
    printf '\r  %s│%s  %s%s%s    %s  %s  %s│%s' "$UI_DIM" "$UI_OFF" "$UI_LED" "$2" "$UI_OFF" \
      "$UI_LED$UI_B""Grey Area$UI_OFF" "$UI_DIM$1$UI_OFF" "$UI_DIM" "$UI_OFF"
  }
  echo
  printf '  %s╭%s╮%s\n' "$UI_DIM" "$_rule" "$UI_OFF"
  # the whole box first, then the screen moves on the middle line (cursor up 2, then back)
  printf '\033[?25l'
  _frame "$1" "$(ui_wave 0)"
  printf '\n  %s╰%s╯%s\n' "$UI_DIM" "$_rule" "$UI_OFF"
  _j=1
  while [ $_j -le 16 ]; do
    sleep 0.06
    printf '\033[2A'
    _frame "$1" "$(ui_wave $_j)"
    printf '\033[2B\r'
    _j=$((_j + 1))
  done
  printf '\n\033[?25h'
}

# ui_chime ok|fail TEXT: a sound and a notification on the Mac, for when someone has walked
# away from a long run. GA_QUIET=1 turns it off.
ui_chime() {
  [ "$(uname)" = Darwin ] && [ -z "${GA_QUIET:-}" ] || return 0
  case "$1" in ok) _snd=Glass ;; *) _snd=Basso ;; esac
  afplay "/System/Library/Sounds/$_snd.aiff" > /dev/null 2>&1 &
  osascript -e 'on run argv' -e 'display notification (item 1 of argv) with title "Grey Area"' \
    -e 'end run' "$2" > /dev/null 2>&1 &
}

# the last N lines of a log, indented, after a failed step
ui_tail() {
  printf '    last %s lines of %s:\n' "$2" "$1"
  tail -n "$2" "$1" | sed 's/^/    | /'
}

# ui_errors LOG N: the last N lines of LOG that look like errors (the last N lines when none
# do), ASCII only and cut to 72 characters, for a card
ui_errors() {
  _e=$(grep -iE 'error|fatal|failed|not found|No such file' "$1" 2>/dev/null | grep -v '^+' | tail -n "$2")
  [ -n "$_e" ] || _e=$(tail -n "$2" "$1" 2>/dev/null)
  printf '%s\n' "$_e" | LC_ALL=C tr -cd '\11\12\40-\176' | cut -c1-72
}

# ui_ask QUESTION YES NO SECONDS: yes or no on a terminal, YES by itself after SECONDS. gum's
# buttons when it is installed (light grey on dark, not its pink), a plain [Y/n] otherwise.
# Returns 0 for yes.
ui_ask() {
  if [ -n "$UI_GUM" ]; then
    gum confirm "$1" --affirmative "$2" --negative "$3" --default --timeout "${4}s" \
      --prompt.foreground 252 --selected.foreground 233 --selected.background 252 \
      --unselected.foreground 244 --unselected.background 235 --padding "0 1" --no-show-help
    _a=$?
    [ "$_a" = 130 ] && exit 130
    return $_a
  fi
  printf '  %s [Y/n] ' "$1"
  if read -r -t "$4" _a; then echo; else echo; echo; return 0; fi
  case "$_a" in [nN]*) return 1 ;; *) return 0 ;; esac
}


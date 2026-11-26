# shellcheck shell=bash
# Grey Area's terminal output, shared by setup.sh and run-norns-mac.sh (bash, including the
# bash 3.2 macOS ships). Source it, then call ui_init.
#
# One line per step or part: a mark, a label, a detail.
#   green ✓    done or running
#   yellow !   works, with a caveat
#   red ✗      failed or not running
#   plain -    skipped or turned off
# Colour is only ever on those marks, and only when the output is a terminal and NO_COLOR is
# unset (no-color.org). Long steps get a spinner on a terminal, nothing when piped or logged.
# With gum installed (Charm's terminal toolkit, MIT: brew install gum) the spinner is gum's;
# without it, our own; neither is coloured. GA_PLAIN=1 turns gum off.

ui_init() {
  UI_TTY=0 UI_GUM="" UI_OK="" UI_WARN="" UI_FAIL="" UI_OFF=""
  if [ -t 1 ] && [ "${TERM:-dumb}" != dumb ]; then UI_TTY=1; fi
  if [ "$UI_TTY" = 1 ] && [ -z "${NO_COLOR:-}" ]; then
    UI_OK=$'\033[32m' UI_WARN=$'\033[33m' UI_FAIL=$'\033[31m' UI_OFF=$'\033[0m'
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

# ui_run TITLE LOG COMMAND...: runs COMMAND (a function or a program) with all its output in
# LOG, showing TITLE with a spinner while it runs. Returns COMMAND's status. Prints nothing
# when done: the caller prints the result line. Ctrl-C stops COMMAND and everything it started.
ui_run() {
  _title=$1 _log=$2; shift 2
  "$@" > "$_log" 2>&1 < /dev/null &
  _pid=$!
  trap 'ui_kill_tree $_pid; [ "$UI_TTY" = 1 ] && printf "\r\033[K"; exit 130' INT TERM
  if [ "$UI_TTY" = 1 ] && [ -n "$UI_GUM" ]; then
    # gum takes the terminal while it spins, so Ctrl-C reaches gum, not COMMAND: gum then
    # exits 130 and COMMAND is stopped here
    # shellcheck disable=SC2016  # $1 is for the inner bash
    gum spin --spinner dot --spinner.foreground "" --title "$_title" -- \
      bash -c 'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done' _ "$_pid"
    if [ $? = 130 ]; then ui_kill_tree "$_pid"; exit 130; fi
  elif [ "$UI_TTY" = 1 ]; then
    _frames=(⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏)
    _i=0 _t0=$SECONDS
    while kill -0 "$_pid" 2>/dev/null; do
      printf '\r  %s %s  %s\033[K' "${_frames[$((_i % 10))]}" "$_title" "$(ui_time $((SECONDS - _t0)))"
      _i=$((_i + 1))
      sleep 0.1
    done
    printf '\r\033[K'
  fi
  wait "$_pid"
  _st=$?
  trap - INT TERM
  return $_st
}

# the last N lines of a log, indented, after a failed step
ui_tail() {
  printf '    last %s lines of %s:\n' "$2" "$1"
  tail -n "$2" "$1" | sed 's/^/    | /'
}

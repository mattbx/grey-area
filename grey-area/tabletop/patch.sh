#!/bin/bash
# The audio patch between norns a and norns b: which of their JACK wires exist.
#
#   grey-area/run patch                the patch and its wires now
#   grey-area/run patch <name>         switch to a patch (kept; norns b needn't be up)
#   grey-area/tabletop/patch.sh apply  make the kept patch's wires again
#
# Patches. The Mac's input (mic or interface) only ever goes to norns a.
#   separate      each norns to the Mac's output, nothing crossing (the default)
#   a-into-b      a plays into b's input and only b is heard: b as a's insert effect
#   b-into-a      the mirror: b into a, only a heard
#   a-into-b-dry  a into b, and a heard dry beside b. Turn b's monitor down, or a reaches the
#                 output twice, one block (2.7 ms) apart, and the two comb
#
# With norns b off, norns a is wired as stock crone wires it, whatever the patch. crone wires
# itself to the Mac each time it starts, so grey-area/run (start, stop, restart) and
# grey-area/run b run apply afterwards. Switching while both norns run fades:
# both norns' outputs dip to silence for about a tenth of a second while the wires change
# (patch-fade.py), so it doesn't click. GA_PATCH_FADE_MS=0 switches bare, which can click.
#
# Only wires between crone, b-crone and the Mac's first two inputs and outputs (the ones crone
# picks) change. Anything else (ga-input, norns c and d) is left alone. The patch is kept in
# norns a's settings folder (GA_PATCH_FILE moves it).
set -u
N=$(cd "$(dirname "$0")/../.." && pwd)
if [ -z "${GA_PATCH_FILE:-}" ]; then
  # shellcheck disable=SC2034  # read by paths.sh
  GA_CLONE=$N
  . "$N/grey-area/mac/paths.sh"
  ga_paths
  GA_PATCH_FILE=$GA_WE/settings/patch
  PATH="$PATH:$GA_PREFIX/bin"   # jack_lsp and jack_connect, as m0-mac.sh finds them
fi
PATCHES="separate a-into-b b-into-a a-into-b-dry"

say() { printf '%s\n' "grey-area: $*"; }
kept() {
  p=$(cat "$GA_PATCH_FILE" 2>/dev/null)
  case " $PATCHES " in *" $p "*) [ -n "$p" ] && { echo "$p"; return; } ;; esac
  echo separate
}

# read the graph once: every port, and every wire as "source>destination" (jack_lsp -c lists
# a wire under both its ends; the properties line after them says which end is the source)
read_graph() {
  PORTS=$(jack_lsp 2>/dev/null)
  WIRES=$(jack_lsp -c -p 2>/dev/null | awk '
    /^[^ \t]/ { p = $0; n = 0; next }
    /^\t/ { if (index($0, "properties: output,")) for (i = 1; i <= n; i++) print p ">" c[i]; next }
    { sub(/^ +/, ""); c[++n] = $0 }')
}
has_port() { printf '%s\n' "$PORTS" | grep -qxF "$1"; }
wired() { printf '%s\n' "$WIRES" | grep -qxF "$1>$2"; }

# the Mac's physical ports in the order crone takes them (its first two): $1 is "output"
# for the inputs (capture), "input" for the outputs (playback)
physical() {
  jack_lsp -p 2>/dev/null | awk -v dir="$1" '
    /^[^ \t]/ { port = $0; next }
    /properties:/ && index($0, "properties: " dir ",") && /physical/ { print port }' | head -2
}

# wire <source> <destination> <1 = wanted, 0 = not>
wire() {
  if [ "$3" = 1 ]; then
    wired "$1" "$2" || jack_connect "$1" "$2" || say "couldn't connect $1 to $2"
  else
    ! wired "$1" "$2" || jack_disconnect "$1" "$2" || say "couldn't disconnect $1 from $2"
  fi
}

apply() {
  read_graph
  has_port crone:output_1 || return 0   # no norns a: nothing to wire
  b_up=0; has_port b-crone:output_1 && b_up=1
  case $(kept) in
    separate)     a_out=1 b_out=1 a_to_b=0 b_to_a=0 ;;
    a-into-b)     a_out=0 b_out=1 a_to_b=1 b_to_a=0 ;;
    b-into-a)     a_out=1 b_out=0 a_to_b=0 b_to_a=1 ;;
    a-into-b-dry) a_out=1 b_out=1 a_to_b=1 b_to_a=0 ;;
  esac
  [ "$b_up" = 1 ] || a_out=1
  ins=$(physical output); outs=$(physical input)
  for i in 1 2; do
    in=$(printf '%s\n' "$ins" | sed -n "${i}p"); out=$(printf '%s\n' "$outs" | sed -n "${i}p")
    if [ -n "$out" ]; then wire "crone:output_$i" "$out" "$a_out"; fi
    if [ -n "$in" ]; then wire "$in" "crone:input_$i" 1; fi
    [ "$b_up" = 1 ] || continue
    if [ -n "$out" ]; then wire "b-crone:output_$i" "$out" "$b_out"; fi
    if [ -n "$in" ]; then wire "$in" "b-crone:input_$i" 0; fi
    wire "crone:output_$i" "b-crone:input_$i" "$a_to_b"
    wire "b-crone:output_$i" "crone:input_$i" "$b_to_a"
  done
}

show() {
  read_graph
  if ! has_port crone:output_1; then say "patch $(kept) (norns a isn't running)"; return 0; fi
  if has_port b-crone:output_1; then say "patch $(kept)"
  else say "patch $(kept), but norns b is off, so norns a is wired as usual"; fi
  printf '%s\n' "$WIRES" | grep -E '^(b-)?crone:[^>]*>|>(b-)?crone:' \
    | grep -vE 'softcut|SuperCollider|ga-input' | sed 's/>/ -> /; s/^/  /'
}

case "${1:-}" in
  "") show ;;
  apply) apply ;;
  -h|--help|help) sed -n '2,23p' "$0" | sed 's/^# \{0,1\}//' ;;
  *)
    case " $PATCHES " in *" $1 "*) ;; *) say "no patch \"$1\": $PATCHES" >&2; exit 2 ;; esac
    mkdir -p "$(dirname "$GA_PATCH_FILE")"
    echo "$1" > "$GA_PATCH_FILE"
    read_graph
    if has_port crone:output_1 && has_port b-crone:output_1 && [ "${GA_PATCH_FADE_MS:-60}" != 0 ]; then
      export GA_PATCH_FILE
      python3 "$(dirname "$0")/patch-fade.py" bash "$0" apply
    else
      apply
    fi
    show
    [ "$1" = a-into-b-dry ] && say "turn norns b's monitor down, or a is heard twice and combs"
    exit 0 ;;
esac

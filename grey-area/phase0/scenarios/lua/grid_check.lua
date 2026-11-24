-- Grey Area: grid check. Run with Grey Area started, a grid plugged in and no script loaded:
--   python3 grey-area/mac/norns-lua.py --until "check done" --timeout 40 \
--     "dofile(_path.home..'/norns/grey-area/phase0/scenarios/lua/grid_check.lua')"
-- It finds the grid on port 1, lights a brightness ramp across the columns (0 at the left,
-- 15 at the right; an older or non-varibright grid shows the right half on, the left off),
-- then for 20 s lights every key you press and prints it, then clears the grid.
-- What to look at: the ramp is smooth left to right, each press lights its own key (not a
-- mirrored or rotated one), and every press and release prints once (a missing release
-- leaves its key lit, a sign that something else is reading the grid too, like serialosc).
local function say(s) print("grey-area grid: " .. s) end

if norns.state.script and norns.state.script ~= "" then
  say("a script is loaded (" .. norns.state.name .. "); clear it first with norns.script.clear()")
  say("check done")
  return
end

local found = 0
for _, d in pairs(grid.devices) do
  found = found + 1
  say(string.format("FOUND %s, %dx%d, on port %s", d.name, d.cols, d.rows, tostring(d.port)))
end
if found == 0 then
  say("FAIL no grid in grid.devices (is it plugged in? run-norns-mac.sh devices)")
  say("check done")
  return
end

local g = grid.connect(1)
if not g.device then
  say("FAIL port 1 has no grid; SYSTEM > DEVICES > GRID, put it on port 1")
  say("check done")
  return
end
local cols, rows = g.device.cols, g.device.rows

clock.run(function()
  g:all(0)
  for x = 1, cols do
    local level = math.floor((x - 1) * 15 / math.max(cols - 1, 1) + 0.5)
    for y = 1, rows do g:led(x, y, level) end
  end
  g:refresh()
  say("ramp on: 0 at the left, 15 at the right")
  clock.sleep(3)
  g:all(0)
  g:refresh()
  local presses, releases, held = 0, 0, 0
  g.key = function(x, y, z)
    if z == 1 then presses = presses + 1; held = held + 1 else releases = releases + 1; held = held - 1 end
    say(string.format("key x=%d y=%d %s", x, y, z == 1 and "down" or "up"))
    g:led(x, y, z == 1 and 15 or 0)
    g:refresh()
  end
  say("press some keys for 20 s")
  clock.sleep(20)
  -- a key still down at the end would count as a press with no release: wait for it (up to 3 s)
  for _ = 1, 30 do
    if held <= 0 then break end
    clock.sleep(0.1)
  end
  g.key = nil
  g:all(0)
  g:refresh()
  say(string.format("%d presses, %d releases%s", presses, releases,
    presses == releases and "" or "  (they should match: something else may be reading the grid)"))
  say("check done")
end)

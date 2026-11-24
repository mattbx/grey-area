-- Grey Area: echo norns' virtual MIDI port back to where it came from, for a loopback check.
-- `run-norns-mac.sh midi` runs it beside grey-area/mac/midi-probe.c; by hand:
--   python3 grey-area/mac/norns-lua.py --until "echo done" --timeout 30 \
--     "dofile(_path.home..'/norns/grey-area/phase0/scenarios/lua/midi_echo.lua')"
-- For ga_echo_seconds (default 15) every message that comes in on the "virtual" device
-- (CoreMIDI's "norns virtual" destination) goes straight back out of it (the "norns virtual"
-- source), through the same Lua path a script uses: matron parses the bytes, Lua gets the
-- message, Midi:send sends it. It works on the device itself, so the virtual port needn't be
-- on one of the 16 MIDI ports, and a loaded script keeps its own MIDI handlers.
local function say(s) print("grey-area midi echo: " .. s) end

local dev
for _, d in pairs(midi.devices) do
  if d.name == "virtual" then dev = d end
end
if dev == nil then
  say("FAIL norns has no virtual MIDI device")
  say("echo done")
  return
end

local seconds = ga_echo_seconds or 15
local before = dev.event
local count = 0
dev.event = function(data)
  count = count + 1
  dev:send(data)
end
say(string.format("echoing the virtual port for %d s", seconds))
clock.run(function()
  clock.sleep(seconds)
  dev.event = before
  say(string.format("%d messages echoed", count))
  say("echo done")
end)

-- Grey Area: MIDI check. Run with Grey Area started, a USB MIDI controller plugged in and no
-- script loaded:
--   python3 grey-area/mac/norns-lua.py --until "check done" --timeout 40 \
--     "dofile(_path.home..'/norns/grey-area/phase0/scenarios/lua/midi_check.lua')"
-- It lists the MIDI devices norns sees, takes the first one that isn't norns' own "virtual"
-- device, and connects to whichever of the 16 MIDI ports it sits on.
-- Out: sends CC 0-15 on channel 1 with values rising from 0 to 127 across them. A controller
-- that shows received CCs (a Midi Fighter Twister's LED rings do, on its default setup) shows
-- a ramp, low on the first knob, full on the last.
-- In: for 20 s prints every message the controller sends (turn knobs, press keys).
local function say(s) print("grey-area midi: " .. s) end

if norns.state.script and norns.state.script ~= "" then
  say("a script is loaded (" .. norns.state.name .. "); clear it first with norns.script.clear()")
  say("check done")
  return
end

local dev
for id, d in pairs(midi.devices) do
  say(string.format("device %d %q on port %s", id, d.name, tostring(d.port)))
  if d.name ~= "virtual" and (dev == nil or id < dev.id) then dev = d end
end
if dev == nil then
  say("FAIL no MIDI controller (only norns' virtual device); is it plugged in? run-norns-mac.sh devices")
  say("check done")
  return
end
if dev.port == nil then
  say("FAIL " .. dev.name .. " is on no port; SYSTEM > DEVICES > MIDI, put it on a free port")
  say("check done")
  return
end
local m = midi.connect(dev.port)
say(string.format("using %q on port %d", dev.name, dev.port))

clock.run(function()
  for cc = 0, 15 do
    m:cc(cc, math.floor(cc * 127 / 15 + 0.5), 1)
  end
  say("sent CC 0-15 on channel 1, values 0 to 127 (a Twister's rings show a ramp)")
  local count = 0
  m.event = function(data)
    count = count + 1
    local msg = midi.to_msg(data)
    local parts = {}
    for k, v in pairs(msg) do
      if k ~= "type" then parts[#parts + 1] = k .. "=" .. tostring(v) end
    end
    table.sort(parts)
    say((msg.type or "?") .. " " .. table.concat(parts, " "))
  end
  say("turn knobs or press keys for 20 s")
  clock.sleep(20)
  m.event = nil
  say(string.format("%d messages in", count))
  say("check done")
end)

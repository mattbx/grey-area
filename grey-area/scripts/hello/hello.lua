-- hello
-- Grey Area's sound check
--
-- K2: play a note
-- K3: tune on / off
-- E2: pitch
-- E3: brightness

engine.name = 'PolyPerc'

local musicutil = require 'musicutil'

local scale = musicutil.generate_scale(48, 'major pentatonic', 3)
local note = 60
local cutoff = 1200
local playing = false
local last = '-'
local tune

function init()
  engine.release(1.2)
  engine.cutoff(cutoff)
  tune = metro.init(function() play(scale[math.random(#scale)]) end, 0.25)
  redraw()
end

function play(n)
  engine.hz(musicutil.note_num_to_freq(n))
  last = musicutil.note_num_to_name(n, true)
  redraw()
end

function key(n, z)
  if z == 0 then return end
  if n == 2 then
    play(note)
  elseif n == 3 then
    playing = not playing
    if playing then tune:start() else tune:stop() end
    redraw()
  end
end

function enc(n, d)
  if n == 2 then
    note = util.clamp(note + d, 24, 96)
    play(note)
  elseif n == 3 then
    cutoff = util.clamp(cutoff * (1 + d * 0.05), 100, 8000)
    engine.cutoff(cutoff)
    redraw()
  end
end

function redraw()
  screen.clear()
  screen.level(15)
  screen.move(0, 10)
  screen.text('grey area: hello')
  screen.level(4)
  screen.move(0, 24)
  screen.text('K2 play   K3 tune ' .. (playing and 'on' or 'off'))
  screen.move(0, 34)
  screen.text('E2 pitch   E3 brightness')
  screen.level(15)
  screen.move(0, 56)
  screen.text(last)
  screen.level(4)
  screen.move(127, 56)
  screen.text_right(math.floor(cutoff) .. ' hz')
  screen.update()
end

function cleanup()
  if tune then tune:stop() end
end

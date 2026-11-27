-- parity_photo: a still test pattern for photographing the norns screen
-- (to calibrate the face page's screen model, grey-area/face/src/light.ts). Loaded by
-- scenarios/photo.json and left on screen; press K1 for the menu as usual.

function init()
  redraw()
end

function redraw()
  screen.clear()
  screen.aa(0)
  -- the 16 levels, 8 px squares across the top
  for i = 0, 15 do
    screen.level(i)
    screen.rect(i * 8, 0, 8, 8)
    screen.fill()
  end
  -- single-pixel checkerboard and isolated pixels at full level
  screen.level(15)
  for y = 12, 27 do
    for x = 0, 15 do
      if (x + y) % 2 == 0 then screen.pixel(x, y) screen.fill() end
    end
  end
  for x = 20, 34, 2 do screen.pixel(x, 12) screen.fill() end
  -- lines: 1 px rows at levels 15, 8, 3
  for i, l in ipairs({ 15, 8, 3 }) do
    screen.level(l)
    screen.rect(40, 10 + i * 4, 40, 1)
    screen.fill()
  end
  -- a solid block and an outline
  screen.level(15)
  screen.rect(88, 12, 16, 16)
  screen.fill()
  screen.rect(108.5, 12.5, 15, 15)
  screen.stroke()
  -- text at three levels
  screen.font_face(1)
  screen.font_size(8)
  for i, l in ipairs({ 15, 8, 3 }) do
    screen.level(l)
    screen.move(0, 36 + i * 9)
    screen.text('norns 0123456789 ABC abc')
  end
  screen.update()
end

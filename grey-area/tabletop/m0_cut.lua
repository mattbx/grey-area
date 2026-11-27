-- m0_cut: the M0 spike's listener. Records its two inputs into softcut and plays them back
-- one loop (1 s) later. Monitor and engine are off, so everything at its output came
-- through softcut.

function init()
  audio.level_monitor(0)
  audio.level_eng(0)
  audio.level_cut(1)
  audio.level_adc_cut(1)
  audio.rev_off()
  audio.comp_off()
  softcut.buffer_clear()
  for v = 1, 2 do
    softcut.enable(v, 1)
    softcut.buffer(v, v)
    softcut.level(v, 1)
    softcut.pan(v, v == 1 and -1 or 1)
    softcut.level_input_cut(v, v, 1)
    softcut.level_input_cut(3 - v, v, 0)
    softcut.rate(v, 1)
    softcut.loop(v, 1)
    softcut.loop_start(v, 1)
    softcut.loop_end(v, 2)
    softcut.position(v, 1)
    softcut.fade_time(v, 0.01)
    softcut.rec_level(v, 1)
    softcut.pre_level(v, 0)
    softcut.rec(v, 1)
    softcut.play(v, 1)
  end
end

function redraw()
  screen.clear()
  screen.move(0, 10)
  screen.text('m0: input -> softcut, 1 s')
  screen.update()
end

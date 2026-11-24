-- Grey Area: tapes and audio files check. Run with Grey Area started and no script loaded:
--   python3 grey-area/mac/norns-lua.py --until "check done" --timeout 20 \
--     "dofile(_path.home..'/norns/grey-area/phase0/scenarios/lua/audio_files_check.lua')"
-- It loads monome's common 808 kick into softcut, loops it, records 2 s of the output with
-- TAPE into audio/tape/grey-area-check.wav, plays that back, lists audio/ like a file browser
-- does, then deletes the recording and resets softcut. Each line says PASS or FAIL.
local function check(name, ok, detail)
  print(string.format("grey-area check: %s %s%s", ok and "PASS" or "FAIL", name, detail and ("  (" .. detail .. ")") or ""))
end

-- a loaded script owns softcut (awake's delay, for one) and the check would reset it under the
-- script, so it waits for no script: norns.script.clear() first
if norns.state.script and norns.state.script ~= "" then
  print("grey-area check: a script is loaded (" .. norns.state.name .. "); clear it first with norns.script.clear()")
  print("grey-area check: check done")
  return
end

local bd = _path.audio .. "common/808/808-BD.wav"
local rec = _path.tape .. "grey-area-check.wav"

check("disk free reported", (norns.disk or 0) > 0,
  "norns.disk " .. tostring(norns.disk) .. " MB, TAPE shows " .. util.s_to_hms(audio.tape_compute_diskfree()))
local ch, frames, sr = audio.file_info(bd)
check("common audio present", util.file_exists(bd) and frames > 0, string.format("%d ch, %d frames, %d Hz", ch, frames, sr))

clock.run(function()
  softcut.buffer_clear()
  softcut.buffer_read_mono(bd, 0, 0, -1, 1, 1)
  clock.sleep(0.5)
  softcut.enable(1, 1); softcut.buffer(1, 1); softcut.level(1, 1.0); softcut.pan(1, 0)
  softcut.loop(1, 1); softcut.loop_start(1, 0); softcut.loop_end(1, 0.5); softcut.position(1, 0)
  softcut.rate(1, 1); softcut.fade_time(1, 0); softcut.play(1, 1)
  audio.tape_record_open(rec)
  clock.sleep(0.5)
  audio.tape_record_start()
  clock.sleep(2)
  audio.tape_record_stop()
  softcut.play(1, 0)
  clock.sleep(1)
  local rch, rframes, rsr = audio.file_info(rec)
  check("TAPE recorded", util.file_exists(rec) and rframes > 1.5 * 48000,
    string.format("%d ch, %.2f s, %d Hz", rch, rframes / math.max(rsr, 1), rsr))

  audio.tape_play_open(rec)
  clock.sleep(0.5)
  audio.tape_play_start()
  clock.sleep(1.5)
  local st = audio.tape.get_state()
  check("TAPE plays", st.play.state == audio.tape.constants.TAPE_PLAY_STATE_PLAYING and st.play.pos > 0.5,
    string.format("position %.2f of %.2f s", st.play.pos or 0, st.play.len or 0))
  audio.tape_play_stop()

  local list = table.concat(util.scandir(_path.audio), " ")
  check("file browser lists audio/", list:find("common/", 1, true) ~= nil, list)

  clock.sleep(0.5)
  os.remove(rec)
  softcut.reset()
  print("grey-area check: check done")
end)

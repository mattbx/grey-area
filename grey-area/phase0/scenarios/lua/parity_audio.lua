-- parity_audio: audio and timing probes for Grey Area's parity kit (phase 0)
--
-- Uploaded by parity.py to dust/code/parity/parity_audio.lua and loaded as a
-- script, so engine and softcut work as they do for any script. The scenario
-- calls the parity.* functions below and polls parity.done.
--
-- Everything is recorded with crone's tape recorder, which taps the mix
-- *before* the output level, so the outputs are muted for the whole test
-- (level_dac 0) and nothing is heard. The scenario ends with
-- norns.script.clear() and params:bang(), which puts the device's own mix
-- settings back (they live in norns.state.mix, which nothing here touches).

engine.name = 'PolyPerc'

parity = { done = false, ready = false }
local dir = _path.dust .. 'data/parity/'

function init()
  parity.ready = true
end

function redraw()
  screen.clear()
  screen.update()
end

local function write_file(name, text)
  local f = io.open(dir .. name, 'w')
  f:write(text)
  f:close()
end

-- A known mix: engine and softcut at unity, no input, no tape playback,
-- reverb and compressor off, outputs muted.
function parity.mix()
  audio.level_dac(0)
  audio.level_adc(0)
  audio.level_monitor(0)
  audio.level_tape(0)
  audio.level_eng(1)
  audio.level_cut(1)
  audio.rev_off()
  audio.comp_off()
end

-- Engine: n PolyPerc notes, all the same, gap seconds apart, scheduled with
-- clock.sleep. The recording gives the engine's sound and, from the note
-- onsets, the jitter of the whole path (matron clock -> OSC -> sclang ->
-- scsynth -> crone). The Lua times of each trigger are saved beside it.
function parity.engine(name, n, gap)
  parity.done = false
  engine.amp(0.5)
  engine.pw(0.5)
  engine.release(0.08)
  engine.cutoff(4000)
  engine.gain(1)
  engine.pan(0)
  clock.run(function()
    _norns.tape_record_open(dir .. name .. '.wav')
    _norns.tape_record_start()
    clock.sleep(0.5)
    local t = {}
    for i = 1, n do
      t[i] = util.time()
      engine.hz(220)
      clock.sleep(gap)
    end
    clock.sleep(0.5)
    _norns.tape_record_stop()
    local lines = { 'i,t' }
    for i = 1, n do lines[#lines + 1] = string.format('%d,%.6f', i, t[i]) end
    write_file(name .. '.csv', table.concat(lines, '\n') .. '\n')
    clock.sleep(0.5)
    parity.done = true
  end)
end

-- A 0.5 s burst of integer LCG noise at -6 dBFS, as a 16-bit mono WAV.
-- Integer maths only, so the file is bit-identical everywhere.
local function write_noise_wav(path, frames)
  local x = 12345
  local s = {}
  for i = 1, frames do
    x = (x * 1103515245 + 12345) % 2147483648
    s[i] = string.pack('<i2', ((x >> 15) - 32768) // 2)
  end
  local data = table.concat(s)
  local hdr = 'RIFF' .. string.pack('<I4', 36 + #data) .. 'WAVE'
    .. 'fmt ' .. string.pack('<I4I2I2I4I4I2I2', 16, 1, 1, 48000, 96000, 2, 16)
    .. 'data' .. string.pack('<I4', #data)
  local f = io.open(path, 'wb')
  f:write(hdr .. data)
  f:close()
end

-- Softcut: the noise burst sits at 1.0-1.5 s in buffer 1 with silence around
-- it. Voice 1 plays it four times: rate 1, 0.5, -1 and 1.37. Each pass starts
-- in the silence, so the fade at the jump and the start time don't matter;
-- the compare step aligns each pass by cross-correlation.
function parity.softcut(name)
  parity.done = false
  clock.run(function()
    write_noise_wav(dir .. 'noise.wav', 24000)
    softcut.buffer_clear()
    softcut.buffer_read_mono(dir .. 'noise.wav', 0, 1.0, -1, 1, 1)
    clock.sleep(0.5)
    local v = 1
    softcut.enable(v, 1)
    softcut.buffer(v, 1)
    softcut.level(v, 1)
    softcut.pan(v, 0)
    softcut.loop(v, 0)
    softcut.loop_start(v, 0.5)
    softcut.loop_end(v, 2.5)
    softcut.rate_slew_time(v, 0)
    softcut.level_slew_time(v, 0)
    softcut.post_filter_dry(v, 1)
    softcut.post_filter_lp(v, 0)
    softcut.post_filter_hp(v, 0)
    softcut.post_filter_bp(v, 0)
    softcut.post_filter_br(v, 0)
    softcut.rec(v, 0)
    softcut.play(v, 0)
    clock.sleep(0.2)
    _norns.tape_record_open(dir .. name .. '.wav')
    _norns.tape_record_start()
    clock.sleep(0.3)
    local passes = { { 1, 0.9, 0.75 }, { 0.5, 0.95, 1.25 }, { -1, 1.6, 0.8 }, { 1.37, 0.9, 0.6 } }
    for _, p in ipairs(passes) do
      softcut.rate(v, p[1])
      softcut.position(v, p[2])
      softcut.play(v, 1)
      clock.sleep(p[3])
      softcut.play(v, 0)
      clock.sleep(0.3)
    end
    _norns.tape_record_stop()
    clock.sleep(0.5)
    parity.done = true
  end)
end

-- Timing, Lua side only: wake-up times of clock.sleep(period) and of a metro
-- at the same period, n of each, one after the other.
function parity.timing(name, n, period)
  parity.done = false
  local lines = { 'kind,i,t' }
  clock.run(function()
    for i = 1, n do
      clock.sleep(period)
      lines[#lines + 1] = string.format('clock,%d,%.6f', i, util.time())
    end
    local m = metro.init()
    local i = 0
    m.time = period
    m.count = n
    m.event = function()
      i = i + 1
      lines[#lines + 1] = string.format('metro,%d,%.6f', i, util.time())
    end
    m:start()
    clock.sleep(period * n + 1)
    metro.free(m.id)
    write_file(name .. '.csv', table.concat(lines, '\n') .. '\n')
    parity.done = true
  end)
end

-- System facts that set the audio timing: the JACK server's command line,
-- the ALSA period and buffer, port latencies, thread priorities, CPU.
-- Read-only commands.
function parity.sysinfo(name)
  local cmds = {
    'uname -a',
    'cat /proc/device-tree/model 2>/dev/null; echo',
    'nproc; cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_governor 2>&1',
    'systemctl cat norns-jack.service 2>&1 | grep -iE "exec|jack"',
    'ps -eo pid,cls,rtprio,ni,comm 2>&1 | grep -E "jackd|crone|matron|scsynth|sclang|COMM"',
    'cat /proc/asound/cards 2>&1',
    'for f in /proc/asound/card*/pcm*/sub0/hw_params; do echo "== $f"; cat $f; done 2>&1',
    'jack_samplerate 2>&1; jack_bufsize 2>&1',
    'jack_lsp -l 2>&1',
  }
  local out = {}
  for _, c in ipairs(cmds) do
    local p = io.popen(c)
    out[#out + 1] = '$ ' .. c .. '\n' .. (p:read('a') or '')
    p:close()
  end
  write_file(name .. '.txt', table.concat(out, '\n'))
end

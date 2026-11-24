-- grey_area.lua - Grey Area's own settings. Not part of norns.
--
-- Everything here is off by default, so the screen and Lua behaviour match the device
-- (0 px against its reference runs) unless you turn something on.
--
-- tidy_names: long file names are cut to fit, with "...", where the device lets them run
-- over a label: the file names in TAPE (over PLAY and REC) and values in PARAMETERS (over
-- the parameter's name). The file browser already trims on the device. Turn it on with
-- GA_TIDY_NAMES=1 when starting Grey Area, or from maiden while it runs:
--   require('grey_area').tidy_names = true
local util = require 'util'

local ga = {
  tidy_names = os.getenv("GA_TIDY_NAMES") == "1",
}

-- s as it is, or when tidy_names is on, s cut to fit beside label on a line that ends at
-- right (128 for the screen's edge), with a 4 px gap between them.
-- util's trim never ends when the room is narrower than "..." itself, so it gets at least that.
function ga.fit(s, label, right)
  if not ga.tidy_names or s == nil then return s end
  local room = right - screen.text_extents(label) - 4
  return util.trim_string_to_width(s, math.max(room, screen.text_extents("...")))
end

return ga

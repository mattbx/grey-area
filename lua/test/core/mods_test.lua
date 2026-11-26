-- lua/test/core/mods_test.lua
-- grey-area: unit tests for the mods scan and the file browser's pushd on paths with '-' in
-- them (the Mac's default install sits under audio-apps/grey-area-deps). As Lua patterns those
-- paths matched nothing: the scan stopped norns' startup before any mod loaded, and pushd
-- crashed when the file browser reopened in the last folder.

local luaunit = require('lib/test/luaunit')

local ROOT = '/Users/x/Github/audio-apps/grey-area-deps/we/dust/code/'

local function load_mods(matches)
  norns = {
    system_glob = function(pattern)
      luaunit.assertEquals(pattern, ROOT .. '*/lib/mod.lua')
      return matches
    end,
  }
  package.loaded['core/mods'] = nil
  package.loaded['core/hook'] = { script_pre_init = {} }
  return require('core/mods')
end

TestModsScan = {}

local saved = {}

function TestModsScan.setUp()
  saved = { norns = norns, hook = package.loaded['core/hook'], root = ROOT }
end

function TestModsScan.tearDown()
  norns, ROOT = saved.norns, saved.root
  package.loaded['core/hook'] = saved.hook
  package.loaded['core/mods'] = nil
end

function TestModsScan.test_scan_names_mods_under_a_hyphenated_root()
  local mods = load_mods({ ROOT .. 'nb_plyprc/lib/mod.lua', ROOT .. 'nice-tapes/lib/mod.lua' })
  local found = mods.scan(ROOT)
  luaunit.assertEquals(found['nb_plyprc'], { 'nb_plyprc/lib/mod', ROOT .. 'nb_plyprc/lib/mod.lua' })
  luaunit.assertEquals(found['nice-tapes'], { 'nice-tapes/lib/mod', ROOT .. 'nice-tapes/lib/mod.lua' })
end

function TestModsScan.test_scan_on_the_device_path_is_unchanged()
  ROOT = '/home/we/dust/code/'   -- tearDown puts the Mac path back
  local mods = load_mods({ ROOT .. 'fx/lib/mod.lua' })
  luaunit.assertEquals(mods.scan(ROOT), { fx = { 'fx/lib/mod', ROOT .. 'fx/lib/mod.lua' } })
end

TestFileselectPushd = {}

function TestFileselectPushd.tearDown()
  package.loaded['fileselect'] = nil
end

function TestFileselectPushd.test_pushd_opens_subfolders_of_a_hyphenated_folder()
  package.loaded['fileselect'] = nil
  local fs = require('fileselect')
  fs.getlist = function() end
  fs.redraw = function() end
  fs.folder = '/Users/x/grey-area-deps/we/dust/audio/'
  fs.folders = {}
  fs.depth = 0
  fs.pushd('/Users/x/grey-area-deps/we/dust/audio/tape/old/')
  luaunit.assertEquals(fs.depth, 2)
  luaunit.assertEquals(fs.folders, { 'tape/', 'old/' })
end

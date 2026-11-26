# Bugs in stock norns that Grey Area works around

Grey Area changes upstream files as little as it can, so that its patch series rebases onto later
norns releases. Some changes are fixes for bugs that are in stock norns v2.9.4 too, not port
work. Each one is listed here, so that a rebase knows why the change is there, and so that each
can be offered to monome later (the maintainer's call). Each fix is marked `grey-area:` in a
comment where it is.

Add an entry in the same commit as the fix.

## Fixed here

### matron: mutexes used without being initialised

- **Where:** matron's event queue, screen queue, metros, clock link and crow (`evq.lock`,
  `screen_q_lock`, `stage_lock`, `status_lock`, `clock_link_shared_data.lock`,
  `crow_in_div_lock`).
- **Bug:** the code relies on zeroed memory being a valid mutex. That happens to be true on glibc,
  but POSIX doesn't promise it.
- **On the device:** works by luck.
- **On the Mac:** locking fails with EINVAL, and the event loops spin at 100% CPU. Racing pushes
  corrupted the event queue, so matron stopped answering.
- **Fix:** each mutex is initialised before its threads start, in commit 4c2bff3.

### crone: a null path printed in the liblo error handler

- **Where:** `crone/src/OscInterface.h`, `handleLoError`.
- **Bug:** liblo passes a null path when a packet isn't OSC, and the handler streams it with
  `std::cerr << path`. That is undefined behaviour.
- **On the device:** libstdc++ sets badbit, and crone's stderr goes silent from then on.
- **On the Mac:** libc++ calls `strlen(NULL)` and crone segfaults. Any stray UDP packet on port
  9999 took the sound away while the script kept running.
- **Fix:** print `(null)` instead. Merged in PR 26.

### crone: JACK port names read from a destroyed string

- **Where:** `crone/src/Client.h`, `setup()`.
- **Bug:** `const char *name = os.str().c_str();` points into a temporary string. The string is
  destroyed at the end of that line, before `jack_port_register` reads the name. Apple clang warns
  about it (`-Wdangling-gsl`).
- **On the device and the Mac:** works by luck. The bytes are usually still there when JACK copies
  the name.
- **Proof:** under AddressSanitizer, stock crone stops at its first port with
  "stack-use-after-scope" in `jack_port_register` (`Client.h:119`). With the fix it registers all
  16 ports with the right names.
- **Fix:** keep the string in a local until the port is registered.

### matron Lua: install paths used as patterns (mods scan, file browser)

- **Where:** `lua/core/mods.lua` (`Mods.scan`) and `lua/lib/fileselect.lua` (`fs.pushd`).
- **Bug:** both strip a folder from a path by using the folder as a Lua pattern
  (`gsub(path, root, "")`, `dir:match(fs.folder .. '(.*)')`). A `-`, `%`, `(`, `[`, `*`, `+` or
  `?` in the folder changes what the pattern means.
- **On the device:** works by luck: `/home/we/dust/...` has none of those characters.
- **On the Mac:** the default work dir sits under `audio-apps/grey-area-deps`, so the scan found
  no mod name (`table index is nil`) and stopped norns' startup before any mod loaded, and
  pushd crashed when the file browser reopened in the folder it was last in.
- **Fix:** both strip the folder as plain text, as `menu/select.lua` already did (PR 3).
  `lua/test/core/mods_test.lua` covers both. The nb library has the same bug and can't be fixed
  here (see learnings.md, macOS).

## Found, not fixed

Bugs in stock norns we know about but leave as they are, because the device behaves the same and
no Grey Area change needs them fixed. Each could become a fix (and move up) if it starts to bite.

### matron Lua: more of the mods scan and pushd (found with the fix above)

- `lua/core/mods.lua`: `gsub(relative, ".lua", "")` is a pattern too (`.` is any character), so
  a mod folder named like `moonlua_fx` becomes `moo_fx`. And a mod folder with a `.` or a space
  in its name gives no name, and `mods[nil] = ...` stops startup the same way as the bug above.
- `lua/lib/fileselect.lua`: when the remembered folder isn't under the browser's folder (a script
  that starts it in an absolute `/home/we/...` folder), `subdir` is nil and pushd still raises.


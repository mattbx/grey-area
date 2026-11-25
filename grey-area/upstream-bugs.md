# Bugs in stock norns that Grey Area works around

Grey Area changes upstream files as little as it can, so that its patch series rebases onto later
norns releases. Some changes are fixes for bugs that are in stock norns v2.9.4 too, not port
work. Each one is listed here, so that a rebase knows why the change is there, and so that each
can be offered to monome later (the maintainer's call). Each fix is marked `grey-area:` in a
comment where it is.

Add an entry in the same commit as the fix. If you find a bug and don't fix it, list it under
"Found, not fixed".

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

## Found, not fixed

### softcut-lib: fade curves built from fields that haven't been set yet

- **Where:** `crone/softcut/softcut-lib/src/FadeCurves.cpp`, `FadeCurves::init()`. It is in the
  softcut-lib submodule (monome/softcut-lib), so it can't be fixed without changing that
  submodule.
- **Bug:** `FadeCurves.h` gives none of its fields a default value, and every setter that
  `init()` calls rebuilds a curve straight away. The first, `setPreShape()`, builds the pre-fade
  curve from `preWindowMinFrames` and `preWindowRatio` before either is set. The second,
  `setRecShape()`, builds the rec-fade curve from `recDelayMinFrames` and `recDelayRatio` before
  either is set. With garbage in them, both `calcPreFade()` and `calcRecFade()` write past their
  1001-float stack buffers, and `calcRecFade()`'s `n - ndr` wraps around.
- **Seen:** only under AddressSanitizer, which fills new heap memory with 0xbe (crone stopped at
  `FadeCurves.cpp:100`). It can't go wrong in crone today: the curves sit inside the engine
  object, about 19 MB (`sizeof(softcut::Softcut<6>)` = 18930000), made once at crone's start, and an
  allocation that size gets fresh pages from the system on glibc and macOS (from how their
  allocators work, not measured), which are always zeroed. With zeros in
  the fields, the curves come out right. It would show if softcut were built somewhere smaller
  or reused memory.
- **Possible fix:** give all six fields (both shapes, both ratios, both minimum frame counts)
  default values in `FadeCurves.h`, or assign them before `init()` calls the first setter.
  Reordering the setters alone wouldn't do it, since each one rebuilds a curve.

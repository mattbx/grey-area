/*
 * face_link.h - the window's link to matron (emulator port, not in monome's code)
 *
 * Portable builds only. A WebSocket on ws://127.0.0.1:5558 (GA_FACE_URL
 * overrides it, "none" turns it off; not 5556, which is sclang's REPL on the
 * device and in maiden), nanomsg bus protocol like maiden's REPL socket:
 *
 *   matron -> window  binary frame message, sent when the panel changes and
 *                     when a window says hello (see face_link.c for the layout)
 *   window -> matron  "k <n> <z>"  key n (1-3) up (0) or down (1)
 *                     "e <n> <d>"  encoder n (1-3) moved d detents
 *                     "h"          hello: send the current frame now
 *
 * Keys and encoders are posted as EVENT_KEY and EVENT_ENC, the same events
 * the device's gpio driver posts, so the menu and scripts can't tell a click
 * from a press.
 *
 * Like the REPL on 5555, the socket listens on this machine only but checks
 * no Origin (nanomsg can't), so a web page open in a browser here could
 * connect too: it could read the screen and press keys. The REPL, which runs
 * any Lua, is the bigger door of the two.
 *
 * Frames come from the ssd1322 driver's record of what it sent the panel, so
 * they need a build without --desktop: with --desktop, screen_update paints
 * the SDL window and never reaches the driver (keys and encoders still work).
 */
#pragma once

void face_link_init(void);
void face_link_deinit(void);

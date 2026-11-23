/*
 * midi_backend.h - what a portable build needs from the system's MIDI
 * (emulator port, not in monome's code)
 *
 * Two implementations: midi_backend_coremidi.c (macOS) and
 * midi_backend_none.c (any other portable build: no MIDI devices, and a
 * virtual port that goes nowhere). device_midi_portable.c sits on top and
 * keeps the device's behaviour: one reader thread per port, the same parser.
 *
 * A device path names a MIDI device ("coremidi:<unique id>"). A device has
 * ports: port i pairs its i-th source with its i-th destination, like ALSA's
 * subdevices on the norns.
 */
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <sys/types.h>

// start the backend; must run before anything else here
int midi_backend_init(void);

// list the devices present now: calls found(path, name, ctx) for each.
// name is newly allocated for the callee to keep.
void midi_backend_scan(void (*found)(const char *path, char *name, void *ctx), void *ctx);

unsigned int midi_backend_port_count(const char *path);

// open port `port` of the device at `path`. Incoming bytes are written to
// fd_in. Returns a handle, or NULL.
void *midi_backend_open(const char *path, unsigned int port, int fd_in, bool *has_in, bool *has_out);

// the norns "virtual" port, which other apps can connect to
void *midi_backend_open_virtual(const char *name, int fd_in);

ssize_t midi_backend_send(void *handle, const uint8_t *data, size_t n);
void midi_backend_close(void *handle);

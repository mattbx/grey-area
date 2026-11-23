#pragma once

#if !defined(NORNS_PORTABLE)
#include <alsa/asoundlib.h>
#endif
#include <stdbool.h>
#include <stdint.h>
#include <sys/types.h>

#include "device_common.h"

struct dev_midi {
    struct dev_common dev;
    bool clock_enabled;
#if !defined(NORNS_PORTABLE)
    snd_rawmidi_t *handle_in;
    snd_rawmidi_t *handle_out;
#else
    // emulator port: the backend (CoreMIDI, or none) writes incoming bytes to
    // a pipe, and the device's reader thread parses them as on the device
    void *backend;
    int pipe_in[2];
    bool has_in;
    bool has_out;
#endif
};

extern unsigned int dev_midi_port_count(const char *path);

extern int dev_midi_init(void *self, unsigned int port_index, bool multiport_device);
extern int dev_midi_virtual_init(void *self);

extern void dev_midi_deinit(void *self);
extern void *dev_midi_start(void *self);
extern ssize_t dev_midi_send(void *self, uint8_t *data, size_t n);

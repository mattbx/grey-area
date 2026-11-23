/*
 * device_midi_portable.c - MIDI devices in portable builds
 * (emulator port, not in monome's code; the device's version is device_midi.c)
 *
 * Same shape as the ALSA driver: one dev_midi per port, a reader thread per
 * port with input, the shared parser in device_midi_parse.h. The system side
 * is platform/midi_backend.h. The backend writes incoming bytes into a pipe,
 * and the reader thread blocks on read(), which is also a cancellation point
 * for dev_delete(), as snd_rawmidi_read() is on the device.
 */
#include <errno.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include "device.h"
#include "device_midi.h"
#include "device_midi_parse.h"
#include "platform/midi_backend.h"

unsigned int dev_midi_port_count(const char *path) {
    return midi_backend_port_count(path);
}

static int open_pipe(struct dev_midi *midi) {
    if (pipe(midi->pipe_in) < 0) {
        fprintf(stderr, "dev_midi: pipe() failed: %s\n", strerror(errno));
        return -1;
    }
    return 0;
}

static void close_pipe(struct dev_midi *midi) {
    close(midi->pipe_in[0]);
    close(midi->pipe_in[1]);
}

int dev_midi_init(void *self, unsigned int port_index, bool multiport_device) {
    struct dev_midi *midi = (struct dev_midi *)self;
    struct dev_common *base = (struct dev_common *)self;

    if (open_pipe(midi) < 0) {
        return -1;
    }
    midi->backend = midi_backend_open(base->path, port_index, midi->pipe_in[1], &midi->has_in, &midi->has_out);
    if (midi->backend == NULL) {
        close_pipe(midi);
        return -1;
    }
    if (midi->has_in && midi->has_out) {
        fprintf(stderr, "device opened (bidirectional)\n");
    } else if (midi->has_out) {
        fprintf(stderr, "device opened OK, only output ports\n");
    } else {
        fprintf(stderr, "device opened OK, only input ports\n");
    }

    if (multiport_device) {
        char *name_with_port_index;
        if (asprintf(&name_with_port_index, "%s %u", base->name, port_index + 1) < 0) {
            fprintf(stderr, "failed to create human-readable device name for %s port %u\n", base->path, port_index);
            midi_backend_close(midi->backend);
            close_pipe(midi);
            return -1;
        }
        fprintf(stderr, "assigned device name with port: %s\n", name_with_port_index);
        base->name = name_with_port_index;
    }

    base->start = midi->has_in ? &dev_midi_start : NULL;
    base->deinit = &dev_midi_deinit;
    midi->clock_enabled = true;
    return 0;
}

int dev_midi_virtual_init(void *self) {
    struct dev_midi *midi = (struct dev_midi *)self;
    struct dev_common *base = (struct dev_common *)self;

    if (open_pipe(midi) < 0) {
        return -1;
    }
    midi->backend = midi_backend_open_virtual("norns virtual", midi->pipe_in[1]);
    if (midi->backend == NULL) {
        fprintf(stderr, "failed to open virtual midi device.\n");
        close_pipe(midi);
        return -1;
    }
    midi->has_in = true;
    midi->has_out = true;
    // as on the device, the virtual port leaves clock_enabled at its zero value
    base->start = &dev_midi_start;
    base->deinit = &dev_midi_deinit;
    return 0;
}

void dev_midi_deinit(void *self) {
    struct dev_midi *midi = (struct dev_midi *)self;
    if (midi->backend != NULL) {
        midi_backend_close(midi->backend);
        midi->backend = NULL;
    }
    close_pipe(midi);
}

void *dev_midi_start(void *self) {
    struct dev_midi *midi = (struct dev_midi *)self;
    struct dev_common *base = (struct dev_common *)self;
    midi_input_state_t state;
    memset(&state, 0, sizeof(state));

    for (;;) {
        ssize_t n = read(midi->pipe_in[0], state.buffer, DEV_MIDI_INPUT_BUFFER_SIZE);
        if (n < 0 && errno == EINTR) {
            continue;
        }
        if (n <= 0) {
            break;
        }
        if (dev_midi_consume_buffer(&state, n, midi) != n) {
            fprintf(stderr, "midi inconsistency for device: %s\n", base->name);
        }
    }
    return NULL;
}

ssize_t dev_midi_send(void *self, uint8_t *data, size_t n) {
    struct dev_midi *midi = (struct dev_midi *)self;
    if (midi->backend == NULL || !midi->has_out) {
        return -1;
    }
    return midi_backend_send(midi->backend, data, n);
}

/*
 * midi_backend_none.c - portable builds with no system MIDI
 * (emulator port, not in monome's code)
 *
 * No devices are ever found. The virtual port opens and swallows what is sent
 * to it, so scripts that send to it behave as on a norns with nothing
 * listening.
 */
#include <stdlib.h>

#include "midi_backend.h"

static int virtual_handle;

int midi_backend_init(void) {
    return 0;
}

void midi_backend_scan(void (*found)(const char *path, char *name, void *ctx), void *ctx) {
    (void)found;
    (void)ctx;
}

unsigned int midi_backend_port_count(const char *path) {
    (void)path;
    return 0;
}

void *midi_backend_open(const char *path, unsigned int port, int fd_in, bool *has_in, bool *has_out) {
    (void)path;
    (void)port;
    (void)fd_in;
    *has_in = false;
    *has_out = false;
    return NULL;
}

void *midi_backend_open_virtual(const char *name, int fd_in) {
    (void)name;
    (void)fd_in;
    return &virtual_handle;
}

ssize_t midi_backend_send(void *handle, const uint8_t *data, size_t n) {
    (void)handle;
    (void)data;
    return (ssize_t)n;
}

void midi_backend_close(void *handle) {
    (void)handle;
}

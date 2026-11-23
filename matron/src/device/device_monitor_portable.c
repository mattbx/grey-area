/*
 * device_monitor_portable.c - device hotplug without udev
 * (emulator port, not in monome's code; the device's version is
 * device_monitor.c)
 *
 * Polls twice a second: USB serial ports (platform/serial_scan.h) and MIDI
 * devices (platform/midi_backend.h). New ones are added and missing ones
 * removed through device_list, exactly as the udev monitor does, and serial
 * ports are told apart with the same tests (is_dev_monome_grid, is_dev_crow).
 *
 * Order matches the device: dev_monitor_init() starts the thread, but it
 * waits until main() has called dev_monitor_scan() once, which adds whatever
 * is plugged in at startup before the Lua startup handlers run.
 */
#include <pthread.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include "device.h"
#include "device_list.h"
#include "device_monitor.h"
#include "events.h"
#include "platform/midi_backend.h"
#include "platform/psleep.h"
#include "platform/serial_scan.h"

#define MAX_KNOWN 64
#define MAX_SERIAL 32
#define POLL_NS 500000000L

typedef struct {
    device_t type;
    char *path;
    bool seen;
} known_t;

static known_t known[MAX_KNOWN];
static int known_count = 0;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t started_cond = PTHREAD_COND_INITIALIZER;
static bool started = false;
static pthread_t watch_tid;

// the udev monitor's tests, on the same strings
static int is_monome(const serial_info_t *si) {
    if (strcmp(si->vendor, "monome") != 0) {
        return 0;
    }
    return strcmp(si->model, "grid") == 0 || strcmp(si->model, "arc") == 0 || strncmp(si->model, "monome", 6) == 0;
}

static int is_crow(const serial_info_t *si) {
    return strcmp(si->model, "crow:_telephone_line") == 0;
}

static known_t *find(device_t type, const char *path) {
    for (int i = 0; i < known_count; i++) {
        if (known[i].type == type && strcmp(known[i].path, path) == 0) {
            return &known[i];
        }
    }
    return NULL;
}

static bool remember(device_t type, const char *path) {
    known_t *k = find(type, path);
    if (k != NULL) {
        k->seen = true;
        return false; // already there
    }
    if (known_count == MAX_KNOWN) {
        return false;
    }
    known[known_count].type = type;
    known[known_count].path = strdup(path);
    known[known_count].seen = true;
    known_count++;
    return true;
}

static void add_serial(const serial_info_t *si) {
    device_t type = is_monome(si) ? DEV_TYPE_MONOME : is_crow(si) ? DEV_TYPE_CROW
                                                                  : DEV_TYPE_SERIAL;
    if (!remember(type, si->path)) {
        return;
    }
    char *name = strdup(si->name);
    if (type == DEV_TYPE_MONOME) {
        fprintf(stderr, "dev_monitor: TTY appears to be a monome\n");
        dev_list_add(DEV_TYPE_MONOME, si->path, name, NULL);
    } else if (type == DEV_TYPE_CROW) {
        fprintf(stderr, "tty is a crow\n");
        dev_list_add(DEV_TYPE_CROW, si->path, name, NULL);
    } else {
        // as on the device: Lua decides whether a script claims the port
        fprintf(stderr, "dev_monitor: unmatched TTY device %s at %s\n", name, si->path);
        union event_data *ev = event_data_new(EVENT_SERIAL_CONFIG);
        ev->serial_config.vendor = strdup(si->vendor);
        ev->serial_config.model = strdup(si->model);
        ev->serial_config.path = strdup(si->path);
        ev->serial_config.name = name;
        ev->serial_config.serial = strdup(si->serial);
        ev->serial_config.interface = strdup(si->interface);
        event_post(ev);
    }
}

static void add_midi(const char *path, char *name, void *ctx) {
    (void)ctx;
    if (!remember(DEV_TYPE_MIDI, path)) {
        free(name);
        return;
    }
    fprintf(stderr, "dev_monitor: adding midi device %s\n", name);
    dev_list_add(DEV_TYPE_MIDI, path, name, NULL);
}

static void scan_once(void) {
    static serial_info_t serial[MAX_SERIAL];
    pthread_mutex_lock(&lock);
    for (int i = 0; i < known_count; i++) {
        known[i].seen = false;
    }
    int n = serial_scan(serial, MAX_SERIAL);
    for (int i = 0; i < n; i++) {
        add_serial(&serial[i]);
    }
    midi_backend_scan(add_midi, NULL);
    // anything not seen this time was unplugged
    for (int i = 0; i < known_count;) {
        if (!known[i].seen) {
            dev_list_remove(known[i].type, known[i].path);
            free(known[i].path);
            known[i] = known[--known_count];
        } else {
            i++;
        }
    }
    pthread_mutex_unlock(&lock);
}

static void *watch_loop(void *p) {
    (void)p;
    pthread_mutex_lock(&lock);
    while (!started) {
        pthread_cond_wait(&started_cond, &lock);
    }
    pthread_mutex_unlock(&lock);
    const struct timespec period = {.tv_sec = 0, .tv_nsec = POLL_NS};
    for (;;) {
        psleep_for(&period);
        pthread_testcancel();
        scan_once();
    }
    return NULL;
}

void dev_monitor_init(void) {
    if (midi_backend_init() != 0) {
        fprintf(stderr, "dev_monitor: MIDI backend failed to start\n");
    }
    if (pthread_create(&watch_tid, NULL, watch_loop, NULL)) {
        fprintf(stderr, "error creating thread\n");
    }
}

void dev_monitor_deinit(void) {
    pthread_cancel(watch_tid);
}

void dev_monitor_scan(void) {
    scan_once();
    pthread_mutex_lock(&lock);
    started = true;
    pthread_cond_signal(&started_cond);
    pthread_mutex_unlock(&lock);
}

/*
 * monome_shim.h - grids and arcs through serialosc, beside libmonome's serial path
 * (Grey Area, not in monome's code)
 *
 * On a norns, matron opens each grid and arc's serial port itself with libmonome, and nothing
 * else runs. On a computer, serialosc often runs too (Max and most grid apps reach grids
 * through it) and keeps every grid's port open. libmonome doesn't lock the port, so matron
 * opening it as well splits the grid's bytes between the two programs.
 *
 * So portable builds can reach a grid through serialosc instead. libmonome has an OSC
 * protocol for that, but it can't serve norns: it never learns the grid's size (matron would
 * take a grid for an arc) and has no brightness levels (norns draws every LED with
 * led_level_map, so the grid would stay dark). This file speaks serialosc's own protocol with
 * liblo (which matron already links), for the handful of libmonome calls device_monome.c
 * makes, and hands every other device path to libmonome unchanged.
 *
 * device_monome.h includes this in portable builds; the macros below point device_monome.c's
 * libmonome calls here, so that file is unchanged apart from that include.
 *
 * serialosc's model is taking turns: a grid sends its keys to the last program that claimed it
 * (/sys/port). Opening a device here claims it; another program claiming it later takes it.
 * The prefix is left as serialosc has it (it is saved per grid, and other programs may rely on
 * it); this file reads it with /sys/info and uses it.
 */
#pragma once

#include <monome.h>
#include <stdbool.h>

typedef struct ga_monome ga_monome_t;

// a device path for a serialosc device (osc.udp://127.0.0.1:PORT/), with the name and serial
// serialosc reports; ga_monome_open on that path then opens it through serialosc
#define GA_SERIALOSC_PATH_MAX 64
void ga_serialosc_path(int port, char *out, size_t n);
void ga_serialosc_remember(const char *path, const char *id, const char *type);
int ga_serialosc_is_path(const char *path);

typedef struct {
    char id[64];   // serial, e.g. m1000000
    char type[64]; // e.g. "monome 128", "monome arc 4"
    int port;      // the device's own OSC port
} ga_serialosc_device_t;

// asks serialosc (127.0.0.1:12002, when with_serialosc) and Grey Area's own virtual devices
// (127.0.0.1:12012, the face page's grid and arc) for their devices; fills up to max, returns how
// many, or -1 if nothing answered. NB: serialosc answers once per device, so with no devices
// it says nothing at all, and -1 also means "running, but no devices".
int ga_serialosc_list(ga_serialosc_device_t *out, int max, bool with_serialosc);

ga_monome_t *ga_monome_open(const char *path);
void ga_monome_close(ga_monome_t *m);
const char *ga_monome_get_serial(ga_monome_t *m);
const char *ga_monome_get_friendly_name(ga_monome_t *m);
int ga_monome_get_rows(ga_monome_t *m);
int ga_monome_get_cols(ga_monome_t *m);
int ga_monome_register_handler(ga_monome_t *m, monome_event_type_t type, monome_event_callback_t cb, void *data);
void ga_monome_event_loop(ga_monome_t *m);
void ga_monome_set_rotation(ga_monome_t *m, monome_rotate_t rotation);
int ga_monome_led_intensity(ga_monome_t *m, unsigned int brightness);
int ga_monome_led_level_map(ga_monome_t *m, unsigned int x_off, unsigned int y_off, const uint8_t *data);
int ga_monome_led_ring_map(ga_monome_t *m, unsigned int ring, const uint8_t *levels);
int ga_monome_led_ring_intensity(ga_monome_t *m, unsigned int brightness);
int ga_monome_tilt_enable(ga_monome_t *m, unsigned int sensor);
int ga_monome_tilt_disable(ga_monome_t *m, unsigned int sensor);

#ifndef GA_MONOME_SHIM_IMPL
#define monome_t ga_monome_t
#define monome_open ga_monome_open
#define monome_close ga_monome_close
#define monome_get_serial ga_monome_get_serial
#define monome_get_friendly_name ga_monome_get_friendly_name
#define monome_get_rows ga_monome_get_rows
#define monome_get_cols ga_monome_get_cols
#define monome_register_handler ga_monome_register_handler
#define monome_event_loop ga_monome_event_loop
#define monome_set_rotation ga_monome_set_rotation
#define monome_led_intensity ga_monome_led_intensity
#define monome_led_level_map ga_monome_led_level_map
#define monome_led_ring_map ga_monome_led_ring_map
#define monome_led_ring_intensity ga_monome_led_ring_intensity
#define monome_tilt_enable ga_monome_tilt_enable
#define monome_tilt_disable ga_monome_tilt_disable
#endif

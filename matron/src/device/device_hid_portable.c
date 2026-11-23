/*
 * device_hid_portable.c - HID devices in portable builds
 * (emulator port, not in monome's code)
 *
 * The device reads keyboards and gamepads through evdev. Portable builds have
 * no HID source yet, so nothing is ever added; dev_hid_init refuses if called.
 */
#include <stdio.h>

#include "device_hid.h"

int dev_hid_init(void *self) {
    (void)self;
    fprintf(stderr, "dev_hid_init: no HID support in this build\n");
    return -1;
}

void *dev_hid_start(void *self) {
    (void)self;
    return NULL;
}

void dev_hid_deinit(void *self) {
    (void)self;
}

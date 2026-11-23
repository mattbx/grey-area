/*
 * serial_scan.h - list USB serial ports with their USB strings
 * (emulator port, not in monome's code)
 *
 * The device asks udev which tty is a grid, an arc or a crow, by the USB
 * manufacturer and product strings. Portable builds have no udev, so they
 * list USB serial ports themselves: serial_scan_sysfs.c on Linux (reads
 * /sys), serial_scan_iokit.c on macOS (IOKit). Only ports with a USB parent
 * are listed, as on the device.
 *
 * vendor, model and serial are encoded the way udev's usb_id builtin encodes
 * ID_VENDOR, ID_MODEL and ID_SERIAL_SHORT (spaces become '_', characters
 * outside [0-9A-Za-z#+-.:=@_] become '_'), because Lua sees these strings in
 * serial device events and scripts match on them. name is the raw product
 * string, as matron's get_device_name() returns it.
 */
#pragma once

#define SERIAL_SCAN_STR 128

typedef struct {
    char path[300]; // "/dev/" + a file name (at most 255)
    char vendor[SERIAL_SCAN_STR];
    char model[SERIAL_SCAN_STR];
    char serial[SERIAL_SCAN_STR];
    char interface[8];
    char name[SERIAL_SCAN_STR];
} serial_info_t;

// fills up to max entries, returns how many
int serial_scan(serial_info_t *out, int max);

// udev's encoding (see above), in place
void serial_scan_udev_encode(char *s);

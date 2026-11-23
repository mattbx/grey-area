/*
 * serial_scan_sysfs.c - USB serial ports on Linux without udev
 * (emulator port, not in monome's code)
 *
 * /sys/class/tty/<name>/device links into the USB tree. Walking up from it,
 * the first directory with bInterfaceNumber is the USB interface and the
 * first with idVendor is the USB device, which holds manufacturer, product
 * and serial (the strings udev reads).
 */
#include <dirent.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include "serial_scan.h"

static int read_attr(const char *dir, const char *attr, char *out, size_t n) {
    char p[PATH_MAX + 64];
    snprintf(p, sizeof(p), "%s/%s", dir, attr);
    FILE *f = fopen(p, "r");
    if (f == NULL) {
        return -1;
    }
    if (fgets(out, (int)n, f) == NULL) {
        out[0] = '\0';
    }
    fclose(f);
    out[strcspn(out, "\n")] = '\0';
    return 0;
}

static int has_attr(const char *dir, const char *attr) {
    char p[PATH_MAX + 64];
    snprintf(p, sizeof(p), "%s/%s", dir, attr);
    return access(p, F_OK) == 0;
}

int serial_scan(serial_info_t *out, int max) {
    DIR *d = opendir("/sys/class/tty");
    if (d == NULL) {
        return 0;
    }
    int count = 0;
    struct dirent *e;
    while ((e = readdir(d)) != NULL && count < max) {
        if (e->d_name[0] == '.') {
            continue;
        }
        char link[PATH_MAX], dev[PATH_MAX];
        snprintf(link, sizeof(link), "/sys/class/tty/%s/device", e->d_name);
        if (realpath(link, dev) == NULL) {
            continue; // virtual tty: no device
        }
        char iface[PATH_MAX] = "", usb[PATH_MAX] = "";
        char cur[PATH_MAX];
        strncpy(cur, dev, sizeof(cur) - 1);
        cur[sizeof(cur) - 1] = '\0';
        while (strlen(cur) > strlen("/sys/devices")) {
            if (iface[0] == '\0' && has_attr(cur, "bInterfaceNumber")) {
                strcpy(iface, cur);
            }
            if (has_attr(cur, "idVendor")) {
                strcpy(usb, cur);
                break;
            }
            char *slash = strrchr(cur, '/');
            if (slash == NULL) {
                break;
            }
            *slash = '\0';
        }
        if (usb[0] == '\0') {
            continue; // not a USB port
        }
        serial_info_t *si = &out[count];
        memset(si, 0, sizeof(*si));
        snprintf(si->path, sizeof(si->path), "/dev/%s", e->d_name);
        if (read_attr(usb, "manufacturer", si->vendor, sizeof(si->vendor)) < 0) {
            read_attr(usb, "idVendor", si->vendor, sizeof(si->vendor));
        }
        if (read_attr(usb, "product", si->model, sizeof(si->model)) < 0) {
            read_attr(usb, "idProduct", si->model, sizeof(si->model));
        }
        read_attr(usb, "product", si->name, sizeof(si->name));
        read_attr(usb, "serial", si->serial, sizeof(si->serial));
        if (iface[0] != '\0') {
            read_attr(iface, "bInterfaceNumber", si->interface, sizeof(si->interface));
        }
        serial_scan_udev_encode(si->vendor);
        serial_scan_udev_encode(si->model);
        serial_scan_udev_encode(si->serial);
        count++;
    }
    closedir(d);
    return count;
}

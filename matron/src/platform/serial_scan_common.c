/*
 * serial_scan_common.c - shared by the serial scanners
 * (emulator port, not in monome's code)
 */
#include <string.h>

#include "serial_scan.h"

// udev usb_id: udev_replace_whitespace() then udev_replace_chars(s, NULL):
// trim, runs of whitespace -> one '_', then anything outside the allowed set
// -> '_'. Bytes >= 0x80 are kept (udev keeps valid UTF-8).
void serial_scan_udev_encode(char *s) {
    static const char allowed[] = "0123456789"
                                  "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
                                  "abcdefghijklmnopqrstuvwxyz"
                                  "#+-.:=@_";
    size_t len = strlen(s);
    while (len > 0 && (s[len - 1] == ' ' || s[len - 1] == '\t' || s[len - 1] == '\n')) {
        s[--len] = '\0';
    }
    size_t i = 0, j = 0;
    while (s[i] == ' ' || s[i] == '\t' || s[i] == '\n') {
        i++;
    }
    while (s[i] != '\0') {
        unsigned char c = (unsigned char)s[i];
        if (c == ' ' || c == '\t' || c == '\n') {
            while (s[i] == ' ' || s[i] == '\t' || s[i] == '\n') {
                i++;
            }
            s[j++] = '_';
            continue;
        }
        s[j++] = (c >= 0x80 || strchr(allowed, c) != NULL) ? (char)c : '_';
        i++;
    }
    s[j] = '\0';
}

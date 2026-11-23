/*
 * serial_scan_iokit.c - USB serial ports on macOS
 * (emulator port, not in monome's code)
 *
 * Every IOSerialBSDClient is a serial port; its callout device (/dev/cu.*) is
 * the one to open, as serialosc does on macOS. The USB strings live on the
 * USB device above it in the IORegistry, so they are searched for up the
 * parent chain. Ports without a USB parent (Bluetooth, debug console) are
 * skipped, as udev's "usb" parent test skips them on the device.
 */
#include <CoreFoundation/CoreFoundation.h>
#include <IOKit/IOKitLib.h>
#include <IOKit/serial/IOSerialKeys.h>
#include <IOKit/usb/USBSpec.h>
#include <string.h>

#include "serial_scan.h"

static bool get_string(io_object_t obj, CFStringRef key, char *out, size_t n) {
    CFTypeRef v = IORegistryEntrySearchCFProperty(obj, kIOServicePlane, key, kCFAllocatorDefault,
                                                  kIORegistryIterateRecursively | kIORegistryIterateParents);
    bool ok = false;
    if (v != NULL) {
        if (CFGetTypeID(v) == CFStringGetTypeID()) {
            ok = CFStringGetCString((CFStringRef)v, out, (CFIndex)n, kCFStringEncodingUTF8);
        } else if (CFGetTypeID(v) == CFNumberGetTypeID()) {
            int x = 0;
            CFNumberGetValue((CFNumberRef)v, kCFNumberIntType, &x);
            snprintf(out, n, "%04x", x);
            ok = true;
        }
        CFRelease(v);
    }
    if (!ok && n > 0) {
        out[0] = '\0';
    }
    return ok;
}

static bool get_number(io_object_t obj, CFStringRef key, int *out) {
    CFTypeRef v = IORegistryEntrySearchCFProperty(obj, kIOServicePlane, key, kCFAllocatorDefault,
                                                  kIORegistryIterateRecursively | kIORegistryIterateParents);
    bool ok = false;
    if (v != NULL) {
        if (CFGetTypeID(v) == CFNumberGetTypeID()) {
            ok = CFNumberGetValue((CFNumberRef)v, kCFNumberIntType, out);
        }
        CFRelease(v);
    }
    return ok;
}

int serial_scan(serial_info_t *out, int max) {
    CFMutableDictionaryRef match = IOServiceMatching(kIOSerialBSDServiceValue);
    if (match == NULL) {
        return 0;
    }
    io_iterator_t it;
    // IOServiceGetMatchingServices consumes the dictionary reference
    if (IOServiceGetMatchingServices(kIOMainPortDefault, match, &it) != KERN_SUCCESS) {
        return 0;
    }
    int count = 0;
    io_object_t port;
    while ((port = IOIteratorNext(it)) != 0) {
        int vid = 0;
        if (count < max && get_number(port, CFSTR(kUSBVendorID), &vid)) {
            serial_info_t *si = &out[count];
            memset(si, 0, sizeof(*si));
            CFTypeRef p = IORegistryEntryCreateCFProperty(port, CFSTR(kIOCalloutDeviceKey), kCFAllocatorDefault, 0);
            if (p != NULL) {
                CFStringGetCString((CFStringRef)p, si->path, sizeof(si->path), kCFStringEncodingUTF8);
                CFRelease(p);
            }
            if (!get_string(port, CFSTR(kUSBVendorString), si->vendor, sizeof(si->vendor))) {
                snprintf(si->vendor, sizeof(si->vendor), "%04x", vid);
            }
            if (!get_string(port, CFSTR(kUSBProductString), si->model, sizeof(si->model))) {
                int pid = 0;
                get_number(port, CFSTR(kUSBProductID), &pid);
                snprintf(si->model, sizeof(si->model), "%04x", pid);
            }
            get_string(port, CFSTR(kUSBProductString), si->name, sizeof(si->name));
            get_string(port, CFSTR(kUSBSerialNumberString), si->serial, sizeof(si->serial));
            int ifnum = 0;
            if (get_number(port, CFSTR(kUSBInterfaceNumber), &ifnum)) {
                snprintf(si->interface, sizeof(si->interface), "%02x", ifnum);
            }
            serial_scan_udev_encode(si->vendor);
            serial_scan_udev_encode(si->model);
            serial_scan_udev_encode(si->serial);
            if (si->path[0] != '\0') {
                count++;
            }
        }
        IOObjectRelease(port);
    }
    IOObjectRelease(it);
    return count;
}

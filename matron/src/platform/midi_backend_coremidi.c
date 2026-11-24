/*
 * midi_backend_coremidi.c - MIDI on macOS through CoreMIDI
 * (emulator port, not in monome's code)
 *
 * The CoreMIDI client lives on its own thread with a run loop, because
 * CoreMIDI delivers its notifications (devices appearing and going) through
 * the run loop of the thread that made the client; without one the device
 * list could go stale. Input arrives on CoreMIDI's own thread and is written
 * to the port's pipe as raw bytes; device_midi_portable.c parses it.
 *
 * Paths are "coremidi:<device unique id>". Port i pairs the device's i-th
 * source with its i-th destination, counted across its entities in order.
 *
 * Uses the MIDIPacketList API (MIDI 1.0 bytes, what norns speaks). It is
 * marked deprecated since macOS 11 in favour of MIDIEventList (UMP), but
 * works; build this file with -Wno-deprecated-declarations.
 */
#include <CoreFoundation/CoreFoundation.h>
#include <CoreMIDI/CoreMIDI.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include "midi_backend.h"

typedef struct {
    MIDIEndpointRef src; // 0 if none
    MIDIEndpointRef dst; // 0 if none
    MIDIPortRef in_port;
    MIDIEndpointRef virt_src; // virtual port only: what we send from
    MIDIEndpointRef virt_dst; // virtual port only: what others send to
    int fd_in;
} cm_handle_t;

static MIDIClientRef client = 0;
static MIDIPortRef out_port = 0;
static pthread_t rl_thread;
static pthread_mutex_t ready_lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t ready_cond = PTHREAD_COND_INITIALIZER;
static int ready = 0; // 1 ok, -1 failed

static void read_proc(const MIDIPacketList *list, void *ref_con, void *src_ref_con) {
    (void)src_ref_con;
    cm_handle_t *h = (cm_handle_t *)ref_con;
    const MIDIPacket *p = &list->packet[0];
    for (UInt32 i = 0; i < list->numPackets; i++) {
        ssize_t off = 0;
        while (off < p->length) {
            ssize_t w = write(h->fd_in, p->data + off, p->length - off);
            if (w <= 0) {
                break;
            }
            off += w;
        }
        p = MIDIPacketNext(p);
    }
}

static void *run_loop(void *arg) {
    (void)arg;
    OSStatus err = MIDIClientCreate(CFSTR("norns"), NULL, NULL, &client);
    if (err == noErr) {
        err = MIDIOutputPortCreate(client, CFSTR("norns out"), &out_port);
    }
    pthread_mutex_lock(&ready_lock);
    ready = (err == noErr) ? 1 : -1;
    pthread_cond_signal(&ready_cond);
    pthread_mutex_unlock(&ready_lock);
    if (err != noErr) {
        fprintf(stderr, "coremidi: client failed (%d)\n", (int)err);
        return NULL;
    }
    // keep the run loop alive with a far-off timer, then serve notifications
    CFRunLoopTimerRef t = CFRunLoopTimerCreate(NULL, CFAbsoluteTimeGetCurrent() + 1e9, 1e9, 0, 0, NULL, NULL);
    CFRunLoopAddTimer(CFRunLoopGetCurrent(), t, kCFRunLoopCommonModes);
    CFRunLoopRun();
    return NULL;
}

static void start_client(void) {
    if (pthread_create(&rl_thread, NULL, run_loop, NULL)) {
        ready = -1;
        return;
    }
    pthread_mutex_lock(&ready_lock);
    while (ready == 0) {
        pthread_cond_wait(&ready_cond, &ready_lock);
    }
    pthread_mutex_unlock(&ready_lock);
}

// Safe to call more than once and from any function below: main.c opens the
// virtual port before dev_monitor_init() runs, so the client starts on
// whichever call comes first.
int midi_backend_init(void) {
    static pthread_once_t once = PTHREAD_ONCE_INIT;
    pthread_once(&once, start_client);
    return ready == 1 ? 0 : -1;
}

static char *cfstr_dup(CFStringRef s) {
    if (s == NULL) {
        return strdup("");
    }
    char buf[256];
    if (!CFStringGetCString(s, buf, sizeof(buf), kCFStringEncodingUTF8)) {
        buf[0] = '\0';
    }
    return strdup(buf);
}

static MIDIDeviceRef find_device(const char *path) {
    SInt32 want = 0;
    if (sscanf(path, "coremidi:%d", (int *)&want) != 1) {
        return 0;
    }
    MIDIObjectRef obj = 0;
    MIDIObjectType type;
    if (MIDIObjectFindByUniqueID(want, &obj, &type) != noErr || type != kMIDIObjectType_Device) {
        return 0;
    }
    return (MIDIDeviceRef)obj;
}

// the i-th source (or destination) across the device's entities
static MIDIEndpointRef nth_endpoint(MIDIDeviceRef dev, unsigned int n, bool source) {
    ItemCount ne = MIDIDeviceGetNumberOfEntities(dev);
    for (ItemCount e = 0; e < ne; e++) {
        MIDIEntityRef ent = MIDIDeviceGetEntity(dev, e);
        ItemCount c = source ? MIDIEntityGetNumberOfSources(ent) : MIDIEntityGetNumberOfDestinations(ent);
        if (n < c) {
            return source ? MIDIEntityGetSource(ent, n) : MIDIEntityGetDestination(ent, n);
        }
        n -= (unsigned int)c;
    }
    return 0;
}

static unsigned int count_endpoints(MIDIDeviceRef dev, bool source) {
    unsigned int total = 0;
    ItemCount ne = MIDIDeviceGetNumberOfEntities(dev);
    for (ItemCount e = 0; e < ne; e++) {
        MIDIEntityRef ent = MIDIDeviceGetEntity(dev, e);
        total += (unsigned int)(source ? MIDIEntityGetNumberOfSources(ent) : MIDIEntityGetNumberOfDestinations(ent));
    }
    return total;
}

void midi_backend_scan(void (*found)(const char *path, char *name, void *ctx), void *ctx) {
    if (midi_backend_init() != 0) {
        return;
    }
    ItemCount nd = MIDIGetNumberOfDevices();
    for (ItemCount i = 0; i < nd; i++) {
        MIDIDeviceRef dev = MIDIGetDevice(i);
        SInt32 offline = 0, uid = 0;
        MIDIObjectGetIntegerProperty(dev, kMIDIPropertyOffline, &offline);
        if (offline || (count_endpoints(dev, true) + count_endpoints(dev, false)) == 0) {
            continue;
        }
        MIDIObjectGetIntegerProperty(dev, kMIDIPropertyUniqueID, &uid);
        CFStringRef name = NULL;
        MIDIObjectGetStringProperty(dev, kMIDIPropertyName, &name);
        char path[64];
        snprintf(path, sizeof(path), "coremidi:%d", (int)uid);
        found(path, cfstr_dup(name), ctx);
        if (name != NULL) {
            CFRelease(name);
        }
    }
}

unsigned int midi_backend_port_count(const char *path) {
    if (midi_backend_init() != 0) {
        return 0;
    }
    MIDIDeviceRef dev = find_device(path);
    if (dev == 0) {
        return 0;
    }
    unsigned int s = count_endpoints(dev, true), d = count_endpoints(dev, false);
    return s > d ? s : d;
}

void *midi_backend_open(const char *path, unsigned int port, int fd_in, bool *has_in, bool *has_out) {
    if (midi_backend_init() != 0) {
        return NULL;
    }
    MIDIDeviceRef dev = find_device(path);
    if (dev == 0) {
        return NULL;
    }
    cm_handle_t *h = calloc(1, sizeof(cm_handle_t));
    h->fd_in = fd_in;
    h->src = nth_endpoint(dev, port, true);
    h->dst = nth_endpoint(dev, port, false);
    if (h->src != 0) {
        if (MIDIInputPortCreate(client, CFSTR("norns in"), read_proc, h, &h->in_port) != noErr) {
            h->in_port = 0;
            h->src = 0;
        } else if (MIDIPortConnectSource(h->in_port, h->src, NULL) != noErr) {
            MIDIPortDispose(h->in_port);
            h->in_port = 0;
            h->src = 0;
        }
    }
    *has_in = h->src != 0;
    *has_out = h->dst != 0;
    if (!*has_in && !*has_out) {
        free(h);
        return NULL;
    }
    return h;
}

// a fixed unique ID for a virtual endpoint, from its name, so a DAW finds "norns virtual" again
// after Grey Area restarts (CoreMIDI picks a new random one otherwise; Apple's docs ask virtual
// endpoints to set their own). If it clashes with another endpoint, CoreMIDI refuses it and the
// endpoint keeps its random one.
static void set_fixed_id(MIDIEndpointRef e, const char *name, char kind) {
    uint32_t h = 2166136261u; // FNV-1a
    for (const char *c = name; *c != '\0'; c++) {
        h = (h ^ (uint8_t)*c) * 16777619u;
    }
    h = (h ^ (uint8_t)kind) * 16777619u;
    SInt32 id = (SInt32)(h & 0x7fffffff);
    MIDIObjectSetIntegerProperty(e, kMIDIPropertyUniqueID, id != 0 ? id : 1);
}

void *midi_backend_open_virtual(const char *name, int fd_in) {
    if (midi_backend_init() != 0) {
        return NULL;
    }
    cm_handle_t *h = calloc(1, sizeof(cm_handle_t));
    h->fd_in = fd_in;
    CFStringRef n = CFStringCreateWithCString(NULL, name, kCFStringEncodingUTF8);
    OSStatus e1 = MIDISourceCreate(client, n, &h->virt_src);
    OSStatus e2 = MIDIDestinationCreate(client, n, read_proc, h, &h->virt_dst);
    CFRelease(n);
    if (e1 != noErr || e2 != noErr) {
        fprintf(stderr, "coremidi: virtual port failed (%d, %d)\n", (int)e1, (int)e2);
        if (e1 == noErr) {
            MIDIEndpointDispose(h->virt_src);
        }
        if (e2 == noErr) {
            MIDIEndpointDispose(h->virt_dst);
        }
        free(h);
        return NULL;
    }
    set_fixed_id(h->virt_src, name, 's');
    set_fixed_id(h->virt_dst, name, 'd');
    return h;
}

ssize_t midi_backend_send(void *handle, const uint8_t *data, size_t n) {
    cm_handle_t *h = (cm_handle_t *)handle;
    Byte buf[1024];
    if (n > sizeof(buf) - 64) {
        return -1;
    }
    MIDIPacketList *list = (MIDIPacketList *)buf;
    MIDIPacket *p = MIDIPacketListInit(list);
    p = MIDIPacketListAdd(list, sizeof(buf), p, 0, n, data);
    if (p == NULL) {
        return -1;
    }
    OSStatus err;
    if (h->virt_src != 0) {
        err = MIDIReceived(h->virt_src, list); // others see it coming from "norns virtual"
    } else if (h->dst != 0) {
        err = MIDISend(out_port, h->dst, list);
    } else {
        return -1;
    }
    return err == noErr ? (ssize_t)n : -1;
}

void midi_backend_close(void *handle) {
    cm_handle_t *h = (cm_handle_t *)handle;
    if (h->in_port != 0) {
        MIDIPortDispose(h->in_port);
    }
    if (h->virt_src != 0) {
        MIDIEndpointDispose(h->virt_src);
    }
    if (h->virt_dst != 0) {
        MIDIEndpointDispose(h->virt_dst);
    }
    free(h);
}

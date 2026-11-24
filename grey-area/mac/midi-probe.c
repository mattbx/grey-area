/*
 * midi-probe.c - loopback check for norns' virtual MIDI port (Grey Area, not in monome's code)
 *
 * Grey Area's matron makes a CoreMIDI source and destination called "norns virtual", so a
 * DAW or any other app on the Mac can play norns and take its MIDI. This small CoreMIDI
 * client stands in for that app: it lists the Mac's MIDI sources and destinations, sends a
 * known set of messages to "norns virtual", and checks what comes back from it while
 * grey-area/phase0/scenarios/lua/midi_echo.lua echoes them inside norns.
 *
 *   midi-probe [endpoint name]        (default "norns virtual")
 *
 * `run-norns-mac.sh midi` builds it into <work dir>/bin and runs both. By hand:
 *   cc -O2 -Wno-deprecated-declarations -o midi-probe grey-area/mac/midi-probe.c \
 *     -framework CoreMIDI -framework CoreFoundation
 *
 * It sends 33 messages, each in its own packet, 5 ms apart: CC 0-15 on channel 1 with values
 * rising 0 to 127, notes 60-67 on and off on channel 1, and a program change (two bytes, to
 * check a short message too). The answer is known beforehand: all 33 back, in order, byte for
 * byte. It prints the round trip (send to echo received) and exits 0 on a pass, 1 otherwise.
 * macOS only; uses the CoreMIDI calls deprecated in macOS 11, which still work and keep this
 * short.
 */
#include <CoreFoundation/CoreFoundation.h>
#include <CoreMIDI/CoreMIDI.h>
#include <pthread.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#define MAX_MSGS 64
#define MAX_IN 4096

typedef struct {
    uint8_t b[3];
    int n;
    double t; // when it was sent, ms
} msg_t;

static msg_t sent[MAX_MSGS];
static int nsent;
static uint8_t in_bytes[MAX_IN];
static double in_time[MAX_IN];
static int nin;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;

static void sleep_ms(long ms) {
    struct timespec ts = {ms / 1000, (ms % 1000) * 1000000L};
    nanosleep(&ts, NULL);
}

static double now_ms(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (double)ts.tv_sec * 1e3 + (double)ts.tv_nsec / 1e6;
}

// CoreMIDI calls this on its own thread with whatever "norns virtual" sends
static void read_proc(const MIDIPacketList *list, void *ref, void *src) {
    (void)ref;
    (void)src;
    double t = now_ms();
    pthread_mutex_lock(&lock);
    const MIDIPacket *p = &list->packet[0];
    for (UInt32 i = 0; i < list->numPackets; i++) {
        for (UInt16 j = 0; j < p->length && nin < MAX_IN; j++) {
            in_bytes[nin] = p->data[j];
            in_time[nin] = t;
            nin++;
        }
        p = MIDIPacketNext(p);
    }
    pthread_mutex_unlock(&lock);
}

static void get_name(MIDIObjectRef o, CFStringRef prop, char *out, size_t n) {
    CFStringRef s = NULL;
    out[0] = '\0';
    if (MIDIObjectGetStringProperty(o, prop, &s) == noErr && s != NULL) {
        if (!CFStringGetCString(s, out, (CFIndex)n, kCFStringEncodingUTF8)) {
            out[0] = '\0';
        }
        CFRelease(s);
    }
}

static bool matches(MIDIEndpointRef e, const char *want) {
    char buf[256];
    get_name(e, kMIDIPropertyDisplayName, buf, sizeof(buf));
    if (strcmp(buf, want) == 0) {
        return true;
    }
    get_name(e, kMIDIPropertyName, buf, sizeof(buf));
    return strcmp(buf, want) == 0;
}

// lists every source (or destination) and returns the one called want, or 0
static MIDIEndpointRef list_and_find(bool sources, const char *want) {
    ItemCount n = sources ? MIDIGetNumberOfSources() : MIDIGetNumberOfDestinations();
    MIDIEndpointRef found = 0;
    printf("%s (%lu)\n", sources ? "MIDI sources: apps can listen to these" : "MIDI destinations: apps can send to these",
           (unsigned long)n);
    for (ItemCount i = 0; i < n; i++) {
        MIDIEndpointRef e = sources ? MIDIGetSource(i) : MIDIGetDestination(i);
        char name[256];
        get_name(e, kMIDIPropertyDisplayName, name, sizeof(name));
        bool hit = found == 0 && matches(e, want);
        if (hit) {
            found = e;
        }
        printf("  %s%s\n", name, hit ? "   <- norns" : "");
    }
    return found;
}

static void add(uint8_t a, uint8_t b, uint8_t c, int n) {
    msg_t *m = &sent[nsent++];
    m->b[0] = a;
    m->b[1] = b;
    m->b[2] = c;
    m->n = n;
}

static int cmp_double(const void *a, const void *b) {
    double x = *(const double *)a, y = *(const double *)b;
    return (x > y) - (x < y);
}

int main(int argc, char **argv) {
    const char *want = argc > 1 ? argv[1] : "norns virtual";
    MIDIClientRef client = 0;
    if (MIDIClientCreate(CFSTR("grey-area midi-probe"), NULL, NULL, &client) != noErr) {
        printf("FAIL couldn't start a CoreMIDI client\n");
        return 1;
    }
    MIDIEndpointRef src = list_and_find(true, want);
    MIDIEndpointRef dst = list_and_find(false, want);
    if (src == 0 || dst == 0) {
        const char *what = src == 0 ? "source" : "destination";
        if (src == 0 && dst == 0) {
            what = "source or destination";
        }
        printf("FAIL no MIDI %s called \"%s\": is Grey Area running? (run-norns-mac.sh devices)\n", what,
               want);
        return 1;
    }

    MIDIPortRef in = 0, out = 0;
    if (MIDIInputPortCreate(client, CFSTR("in"), read_proc, NULL, &in) != noErr ||
        MIDIPortConnectSource(in, src, NULL) != noErr ||
        MIDIOutputPortCreate(client, CFSTR("out"), &out) != noErr) {
        printf("FAIL couldn't open CoreMIDI ports\n");
        return 1;
    }
    sleep_ms(200);

    for (int cc = 0; cc < 16; cc++) {
        add(0xB0, (uint8_t)cc, (uint8_t)((cc * 127 + 7) / 15), 3);
    }
    for (int note = 60; note < 68; note++) {
        add(0x90, (uint8_t)note, 100, 3);
        add(0x80, (uint8_t)note, 0, 3);
    }
    add(0xC0, 5, 0, 2);
    int want_bytes = 0;
    for (int i = 0; i < nsent; i++) {
        want_bytes += sent[i].n;
    }

    printf("sending %d messages to \"%s\" (CC 0-15, notes 60-67 on and off, a program change)\n", nsent,
           want);
    for (int i = 0; i < nsent; i++) {
        Byte buf[256];
        MIDIPacketList *list = (MIDIPacketList *)buf;
        MIDIPacket *p = MIDIPacketListInit(list);
        p = MIDIPacketListAdd(list, sizeof(buf), p, 0, (ByteCount)sent[i].n, sent[i].b);
        sent[i].t = now_ms();
        if (p == NULL || MIDISend(out, dst, list) != noErr) {
            printf("FAIL couldn't send message %d\n", i + 1);
            return 1;
        }
        sleep_ms(5);
    }

    // wait for the echoes, up to 2 s after the last send
    double until = now_ms() + 2000.0;
    for (;;) {
        pthread_mutex_lock(&lock);
        int got = nin;
        pthread_mutex_unlock(&lock);
        if (got >= want_bytes || now_ms() > until) {
            break;
        }
        sleep_ms(10);
    }
    sleep_ms(100); // anything extra still on its way

    pthread_mutex_lock(&lock);
    int k = 0, ok = 0;
    double rt[MAX_MSGS];
    for (int i = 0; i < nsent; i++) {
        if (k + sent[i].n > nin || memcmp(&in_bytes[k], sent[i].b, (size_t)sent[i].n) != 0) {
            break;
        }
        rt[ok++] = in_time[k + sent[i].n - 1] - sent[i].t;
        k += sent[i].n;
    }
    int got = nin;
    pthread_mutex_unlock(&lock);

    if (ok == 0 && got == 0) {
        printf("FAIL nothing came back from \"%s\". Is the echo running? (run-norns-mac.sh midi runs it)\n",
               want);
        return 1;
    }
    if (ok > 0) {
        qsort(rt, (size_t)ok, sizeof(double), cmp_double);
        printf("round trip: min %.2f ms, median %.2f ms, max %.2f ms\n", rt[0], rt[ok / 2], rt[ok - 1]);
    }
    if (ok < nsent) {
        printf("FAIL %d of %d messages came back in order; message %d differs", ok, nsent, ok + 1);
        if (k < got) {
            printf(" (got byte 0x%02X where 0x%02X was sent)", in_bytes[k], sent[ok].b[0]);
        } else {
            printf(" (nothing more came back)");
        }
        printf("\n");
        return 1;
    }
    if (got > want_bytes) {
        printf("FAIL all %d messages came back, plus %d extra bytes\n", nsent, got - want_bytes);
        return 1;
    }
    printf("PASS %d of %d messages came back from \"%s\" in order, byte for byte\n", ok, nsent, want);
    return 0;
}

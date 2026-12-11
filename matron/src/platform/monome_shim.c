/*
 * monome_shim.c - grids and arcs through serialosc, beside libmonome's serial path
 * (Grey Area, not in monome's code; see monome_shim.h for why)
 *
 * serialosc's protocol, as its source answers it (serialosc-device/osc/sys_methods.c and
 * mext_methods.c): /sys/info si -> /sys/id s, /sys/size ii (cols rows; 0 0 for an arc),
 * /sys/host, /sys/port, /sys/prefix s, /sys/rotation i (degrees). /sys/host s and /sys/port i
 * point the device's output at us. Under the prefix: grid/key iii and enc/delta ii, enc/key ii,
 * tilt iiii come in; grid/led/level/map ii + 64 i, grid/led/intensity i, ring/map i + 64 i,
 * ring/intensity i and tilt/set ii go out. The server answers /serialosc/list si with one
 * /serialosc/device ssi (id, type, port) per device.
 */
#define GA_MONOME_SHIM_IMPL
#include "monome_shim.h"

#include <lo/lo.h>
#include <pthread.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#define SERIALOSC_PORT "12002"
// Grey Area's own virtual devices (the face page's grid and arc, grey-area/mac/face-server.py)
// answer the same /serialosc/list here, so they can run beside a real serialosc
#define GA_DEVICES_PORT "12012"
#define INFO_TIMEOUT_MS 1000

struct ga_monome {
    monome_t *real; // a serial device: everything goes to libmonome

    // a serialosc device
    lo_server srv;
    lo_address dev;
    char prefix[64];
    char id[64];
    char name[64];
    int cols, rows; // as serialosc reports them (unrotated)
    monome_rotate_t rotation;
    bool got_size, got_prefix, got_id;
    struct {
        monome_event_callback_t cb;
        void *data;
    } handlers[MONOME_EVENT_MAX];
};

//--- what the device monitor learned from serialosc, by path

#define MAX_REMEMBERED 16
static struct {
    char path[GA_SERIALOSC_PATH_MAX];
    char id[64];
    char type[64];
} remembered[MAX_REMEMBERED];
static int remembered_count = 0;
static pthread_mutex_t remembered_lock = PTHREAD_MUTEX_INITIALIZER;

void ga_serialosc_path(int port, char *out, size_t n) {
    snprintf(out, n, "osc.udp://127.0.0.1:%d/", port);
}

int ga_serialosc_is_path(const char *path) {
    return path != NULL && strncmp(path, "osc.udp://", 10) == 0;
}

void ga_serialosc_remember(const char *path, const char *id, const char *type) {
    pthread_mutex_lock(&remembered_lock);
    int i;
    for (i = 0; i < remembered_count; i++) {
        if (strcmp(remembered[i].path, path) == 0) {
            break;
        }
    }
    if (i == remembered_count) {
        if (remembered_count == MAX_REMEMBERED) {
            i = 0; // oldest out; ports are reused rarely
        } else {
            remembered_count++;
        }
    }
    snprintf(remembered[i].path, sizeof(remembered[i].path), "%s", path);
    snprintf(remembered[i].id, sizeof(remembered[i].id), "%s", id);
    snprintf(remembered[i].type, sizeof(remembered[i].type), "%s", type);
    pthread_mutex_unlock(&remembered_lock);
}

static void recall(const char *path, char *id, size_t idn, char *type, size_t typen) {
    pthread_mutex_lock(&remembered_lock);
    for (int i = 0; i < remembered_count; i++) {
        if (strcmp(remembered[i].path, path) == 0) {
            snprintf(id, idn, "%s", remembered[i].id);
            snprintf(type, typen, "%s", remembered[i].type);
            break;
        }
    }
    pthread_mutex_unlock(&remembered_lock);
}

static void lo_error_quiet(int num, const char *msg, const char *where) {
    fprintf(stderr, "serialosc: liblo error %d: %s %s\n", num, msg ? msg : "", where ? where : "");
}

static long now_ms(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return ts.tv_sec * 1000L + ts.tv_nsec / 1000000L;
}

//--- /serialosc/list

typedef struct {
    ga_serialosc_device_t *out;
    int max, count;
} list_ctx_t;

static int on_device(const char *path, const char *types, lo_arg **argv, int argc, lo_message msg, void *user) {
    (void)path, (void)types, (void)argc, (void)msg;
    list_ctx_t *c = user;
    if (c->count < c->max) {
        ga_serialosc_device_t *d = &c->out[c->count++];
        snprintf(d->id, sizeof(d->id), "%s", &argv[0]->s);
        snprintf(d->type, sizeof(d->type), "%s", &argv[1]->s);
        d->port = argv[2]->i;
    }
    return 0;
}

int ga_serialosc_list(ga_serialosc_device_t *out, int max, bool with_serialosc) {
    // one server for the life of matron: the device monitor asks twice a second
    static lo_server srv = NULL;
    static list_ctx_t ctx;
    static lo_address server_addr = NULL;
    static lo_address ga_addr = NULL;
    if (srv == NULL) {
        srv = lo_server_new_with_proto(NULL, LO_UDP, lo_error_quiet);
        if (srv == NULL) {
            return -1;
        }
        lo_server_add_method(srv, "/serialosc/device", "ssi", on_device, &ctx);
        server_addr = lo_address_new("127.0.0.1", SERIALOSC_PORT);
        // Grey Area: a second norns asks for its own virtual devices on its own port
        // (GA_DEVICES_PORT=12112 for norns b), unset = 12012
        const char *ga_port = getenv("GA_DEVICES_PORT");
        ga_addr = lo_address_new("127.0.0.1", ga_port != NULL && *ga_port != '\0' ? ga_port : GA_DEVICES_PORT);
    }
    ctx.out = out;
    ctx.max = max;
    ctx.count = 0;
    while (lo_server_recv_noblock(srv, 0) > 0) {
        // drop late answers to the last ask
    }
    ctx.count = 0;
    if (with_serialosc) {
        lo_send_from(server_addr, srv, LO_TT_IMMEDIATE, "/serialosc/list", "si", "127.0.0.1", lo_server_get_port(srv));
    }
    lo_send_from(ga_addr, srv, LO_TT_IMMEDIATE, "/serialosc/list", "si", "127.0.0.1", lo_server_get_port(srv));
    // answers come within a millisecond or two on the same machine; stop 50 ms after the last
    long end = now_ms() + 150;
    while (now_ms() < end) {
        if (lo_server_recv_noblock(srv, 50) > 0) {
            end = now_ms() + 50;
        } else if (ctx.count > 0) {
            break;
        }
    }
    return ctx.count > 0 ? ctx.count : -1;
}

//--- a serialosc device

static void post(ga_monome_t *m, monome_event_t *e) {
    if (e->event_type < MONOME_EVENT_MAX && m->handlers[e->event_type].cb != NULL) {
        e->monome = NULL; // matron's handlers don't read it, and it isn't a libmonome device
        m->handlers[e->event_type].cb(e, m->handlers[e->event_type].data);
    }
}

static int on_size(const char *p, const char *t, lo_arg **argv, int argc, lo_message msg, void *user) {
    (void)p, (void)t, (void)argc, (void)msg;
    ga_monome_t *m = user;
    // serialosc reports the size rotated (libmonome's get_cols/get_rows); store it unrotated
    bool swap = m->rotation == MONOME_ROTATE_90 || m->rotation == MONOME_ROTATE_270;
    m->cols = swap ? argv[1]->i : argv[0]->i;
    m->rows = swap ? argv[0]->i : argv[1]->i;
    m->got_size = true;
    return 0;
}

static int on_prefix(const char *p, const char *t, lo_arg **argv, int argc, lo_message msg, void *user) {
    (void)p, (void)t, (void)argc, (void)msg;
    ga_monome_t *m = user;
    snprintf(m->prefix, sizeof(m->prefix), "%s", &argv[0]->s);
    m->got_prefix = true;
    return 0;
}

static int on_id(const char *p, const char *t, lo_arg **argv, int argc, lo_message msg, void *user) {
    (void)p, (void)t, (void)argc, (void)msg;
    ga_monome_t *m = user;
    snprintf(m->id, sizeof(m->id), "%s", &argv[0]->s);
    m->got_id = true;
    return 0;
}

static int on_key(const char *p, const char *t, lo_arg **argv, int argc, lo_message msg, void *user) {
    (void)p, (void)t, (void)argc, (void)msg;
    monome_event_t e = {0};
    e.event_type = argv[2]->i ? MONOME_BUTTON_DOWN : MONOME_BUTTON_UP;
    e.grid.x = (unsigned int)argv[0]->i;
    e.grid.y = (unsigned int)argv[1]->i;
    post(user, &e);
    return 0;
}

static int on_enc_delta(const char *p, const char *t, lo_arg **argv, int argc, lo_message msg, void *user) {
    (void)p, (void)t, (void)argc, (void)msg;
    monome_event_t e = {0};
    e.event_type = MONOME_ENCODER_DELTA;
    e.encoder.number = (unsigned int)argv[0]->i;
    e.encoder.delta = argv[1]->i;
    post(user, &e);
    return 0;
}

static int on_enc_key(const char *p, const char *t, lo_arg **argv, int argc, lo_message msg, void *user) {
    (void)p, (void)t, (void)argc, (void)msg;
    monome_event_t e = {0};
    e.event_type = argv[1]->i ? MONOME_ENCODER_KEY_DOWN : MONOME_ENCODER_KEY_UP;
    e.encoder.number = (unsigned int)argv[0]->i;
    post(user, &e);
    return 0;
}

static int on_tilt(const char *p, const char *t, lo_arg **argv, int argc, lo_message msg, void *user) {
    (void)p, (void)t, (void)argc, (void)msg;
    monome_event_t e = {0};
    e.event_type = MONOME_TILT;
    e.tilt.sensor = (unsigned int)argv[0]->i;
    e.tilt.x = argv[1]->i;
    e.tilt.y = argv[2]->i;
    e.tilt.z = argv[3]->i;
    post(user, &e);
    return 0;
}

static void add_prefixed(ga_monome_t *m, const char *path, const char *types, lo_method_handler h) {
    char buf[128];
    snprintf(buf, sizeof(buf), "%s/%s", m->prefix, path);
    lo_server_add_method(m->srv, buf, types, h, m);
}

static int send_prefixed(ga_monome_t *m, const char *path, lo_message msg) {
    char buf[128];
    snprintf(buf, sizeof(buf), "%s/%s", m->prefix, path);
    int r = lo_send_message_from(m->dev, m->srv, buf, msg);
    lo_message_free(msg);
    return r < 0 ? -1 : 0;
}

static ga_monome_t *open_serialosc(const char *path) {
    ga_monome_t *m = calloc(1, sizeof(ga_monome_t));
    if (m == NULL) {
        return NULL;
    }
    char type[64] = "";
    recall(path, m->id, sizeof(m->id), type, sizeof(type));
    m->srv = lo_server_new_with_proto(NULL, LO_UDP, lo_error_quiet);
    m->dev = lo_address_new_from_url(path);
    if (m->srv == NULL || m->dev == NULL) {
        fprintf(stderr, "serialosc: can't set up OSC for %s\n", path);
        ga_monome_close(m);
        return NULL;
    }
    int our_port = lo_server_get_port(m->srv);
    lo_server_add_method(m->srv, "/sys/size", "ii", on_size, m);
    lo_server_add_method(m->srv, "/sys/prefix", "s", on_prefix, m);
    lo_server_add_method(m->srv, "/sys/id", "s", on_id, m);

    // ask first, claim after: the prefix stays as serialosc has it
    lo_send_from(m->dev, m->srv, LO_TT_IMMEDIATE, "/sys/info", "si", "127.0.0.1", our_port);
    long end = now_ms() + INFO_TIMEOUT_MS;
    while (now_ms() < end && !(m->got_size && m->got_prefix)) {
        lo_server_recv_noblock(m->srv, 50);
    }
    if (!(m->got_size && m->got_prefix)) {
        fprintf(stderr, "serialosc: %s didn't answer /sys/info\n", path);
        ga_monome_close(m);
        return NULL;
    }

    // libmonome's friendly name is what serialosc reports as the type ("monome 128")
    snprintf(m->name, sizeof(m->name), "%s", type[0] ? type : (m->cols == 0 ? "monome arc" : "monome"));

    add_prefixed(m, "grid/key", "iii", on_key);
    add_prefixed(m, "enc/delta", "ii", on_enc_delta);
    add_prefixed(m, "enc/key", "ii", on_enc_key);
    add_prefixed(m, "tilt", "iiii", on_tilt);

    lo_send_from(m->dev, m->srv, LO_TT_IMMEDIATE, "/sys/host", "s", "127.0.0.1");
    lo_send_from(m->dev, m->srv, LO_TT_IMMEDIATE, "/sys/port", "i", our_port);
    fprintf(stderr, "serialosc: %s %s (%dx%d, prefix %s) claimed for matron on port %d\n", m->name, m->id, m->cols,
            m->rows, m->prefix, our_port);
    return m;
}

//--- the libmonome calls device_monome.c makes

ga_monome_t *ga_monome_open(const char *path) {
    if (ga_serialosc_is_path(path)) {
        return open_serialosc(path);
    }
    monome_t *real = monome_open(path);
    if (real == NULL) {
        return NULL;
    }
    ga_monome_t *m = calloc(1, sizeof(ga_monome_t));
    if (m == NULL) {
        monome_close(real);
        return NULL;
    }
    m->real = real;
    return m;
}

void ga_monome_close(ga_monome_t *m) {
    if (m == NULL) {
        return;
    }
    if (m->real != NULL) {
        monome_close(m->real);
    }
    if (m->srv != NULL) {
        lo_server_free(m->srv);
    }
    if (m->dev != NULL) {
        lo_address_free(m->dev);
    }
    free(m);
}

const char *ga_monome_get_serial(ga_monome_t *m) {
    return m->real ? monome_get_serial(m->real) : m->id;
}

const char *ga_monome_get_friendly_name(ga_monome_t *m) {
    return m->real ? monome_get_friendly_name(m->real) : m->name;
}

int ga_monome_get_rows(ga_monome_t *m) {
    if (m->real) {
        return monome_get_rows(m->real);
    }
    bool swap = m->rotation == MONOME_ROTATE_90 || m->rotation == MONOME_ROTATE_270;
    return swap ? m->cols : m->rows;
}

int ga_monome_get_cols(ga_monome_t *m) {
    if (m->real) {
        return monome_get_cols(m->real);
    }
    bool swap = m->rotation == MONOME_ROTATE_90 || m->rotation == MONOME_ROTATE_270;
    return swap ? m->rows : m->cols;
}

int ga_monome_register_handler(ga_monome_t *m, monome_event_type_t type, monome_event_callback_t cb, void *data) {
    if (m->real) {
        return monome_register_handler(m->real, type, cb, data);
    }
    if (type >= MONOME_EVENT_MAX) {
        return -1;
    }
    m->handlers[type].cb = cb;
    m->handlers[type].data = data;
    return 0;
}

void ga_monome_event_loop(ga_monome_t *m) {
    if (m->real) {
        monome_event_loop(m->real);
        return;
    }
    // device.c stops this thread with pthread_cancel; the wait inside recv is a
    // cancellation point, as libmonome's own loop relies on
    for (;;) {
        lo_server_recv_noblock(m->srv, 100);
        pthread_testcancel();
    }
}

void ga_monome_set_rotation(ga_monome_t *m, monome_rotate_t rotation) {
    if (m->real) {
        monome_set_rotation(m->real, rotation);
        return;
    }
    m->rotation = rotation;
    lo_send_from(m->dev, m->srv, LO_TT_IMMEDIATE, "/sys/rotation", "i", (int)rotation * 90);
}

int ga_monome_led_intensity(ga_monome_t *m, unsigned int brightness) {
    if (m->real) {
        return monome_led_intensity(m->real, brightness);
    }
    lo_message msg = lo_message_new();
    lo_message_add_int32(msg, (int)brightness);
    return send_prefixed(m, "grid/led/intensity", msg);
}

static int send_map(ga_monome_t *m, const char *path, int a, int b, bool two, const uint8_t *data) {
    lo_message msg = lo_message_new();
    lo_message_add_int32(msg, a);
    if (two) {
        lo_message_add_int32(msg, b);
    }
    for (int i = 0; i < 64; i++) {
        lo_message_add_int32(msg, data[i]);
    }
    return send_prefixed(m, path, msg);
}

int ga_monome_led_level_map(ga_monome_t *m, unsigned int x_off, unsigned int y_off, const uint8_t *data) {
    if (m->real) {
        return monome_led_level_map(m->real, x_off, y_off, data);
    }
    return send_map(m, "grid/led/level/map", (int)x_off, (int)y_off, true, data);
}

int ga_monome_led_ring_map(ga_monome_t *m, unsigned int ring, const uint8_t *levels) {
    if (m->real) {
        return monome_led_ring_map(m->real, ring, levels);
    }
    return send_map(m, "ring/map", (int)ring, 0, false, levels);
}

int ga_monome_led_ring_intensity(ga_monome_t *m, unsigned int brightness) {
    if (m->real) {
        return monome_led_ring_intensity(m->real, brightness);
    }
    lo_message msg = lo_message_new();
    lo_message_add_int32(msg, (int)brightness);
    return send_prefixed(m, "ring/intensity", msg);
}

static int tilt_set(ga_monome_t *m, unsigned int sensor, int on) {
    lo_message msg = lo_message_new();
    lo_message_add_int32(msg, (int)sensor);
    lo_message_add_int32(msg, on);
    return send_prefixed(m, "tilt/set", msg);
}

int ga_monome_tilt_enable(ga_monome_t *m, unsigned int sensor) {
    return m->real ? monome_tilt_enable(m->real, sensor) : tilt_set(m, sensor, 1);
}

int ga_monome_tilt_disable(ga_monome_t *m, unsigned int sensor) {
    return m->real ? monome_tilt_disable(m->real, sensor) : tilt_set(m, sensor, 0);
}

/*
 * face_link.c - see face_link.h (emulator port, not in monome's code)
 *
 * Frame message (binary, 8214 bytes):
 *   0      'F'
 *   1      layout version (1)
 *   2      panel on (0/1)       - false until the first refresh, as on the device
 *   3      display mode         - ssd1322_display_mode_t (normal, all on, all off, inverted)
 *   4      contrast             - SET_CONTRAST_CURRENT (screen_contrast, SYSTEM > DISPLAY contrast)
 *   5      precharge            - SET_PRECHARGE_VOLTAGE (screen.brightness)
 *   6      gray table linear (0/1)
 *   7-21   gray table GS1..GS15 - drive levels from set_gamma, when not linear
 *   22-8213 pixels, 128 x 64, row by row, each 0-15: the level the driver sent
 *           to the OLED (it doubles the 4-bit level into both nibbles; the
 *           low nibble is sent here)
 *
 * The window turns levels into light (gamma, contrast) itself, so the frame
 * stays the exact data the panel would get. A frame goes out when the pixels
 * are refreshed, when a setting changes (contrast, invert, gamma...: the
 * panel shows those at once, without a refresh), and on hello.
 */
#include <errno.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include <nanomsg/bus.h>
#include <nanomsg/nn.h>
#include <nanomsg/ws.h>

#include "events.h"
#include "face_link.h"
#include "hardware/screen/ssd1322.h"

#define FACE_W 128
#define FACE_H 64
#define FACE_HEADER 22
#define FACE_MSG_LEN (FACE_HEADER + FACE_W * FACE_H)
#define FACE_POLL_MS 8

static int sock = -1;
static int eid = -1;
static pthread_t tid;
static atomic_int running = 0;

static void post_key(int n, int z) {
    union event_data *ev = event_data_new(EVENT_KEY);
    ev->key.n = n;
    ev->key.val = z;
    event_post(ev);
}

static void post_enc(int n, int d) {
    union event_data *ev = event_data_new(EVENT_ENC);
    ev->enc.n = n;
    ev->enc.delta = d;
    event_post(ev);
}

// Reads "<int> <int>" from p to the end of the string. strtol, not sscanf:
// an out-of-range number is ERANGE here (refused), not undefined behaviour.
static int parse_pair(const char *p, long *a, long *b) {
    char *end;
    errno = 0;
    *a = strtol(p, &end, 10);
    if (end == p || *end != ' ') {
        return 0;
    }
    p = end + 1;
    *b = strtol(p, &end, 10);
    return end != p && *end == '\0' && errno == 0;
}

// returns true if the window asked for a frame
static int handle(const char *buf, int len) {
    char s[32];
    long a, b;
    if (len <= 0 || len >= (int)sizeof(s)) {
        return 0;
    }
    memcpy(s, buf, len);
    s[len] = '\0';
    if (len == 1 && s[0] == 'h') {
        return 1;
    }
    if (len < 3 || s[1] != ' ' || !parse_pair(s + 2, &a, &b)) {
        return 0;
    }
    if (s[0] == 'k' && a >= 1 && a <= 3 && (b == 0 || b == 1)) {
        post_key((int)a, (int)b);
    } else if (s[0] == 'e' && a >= 1 && a <= 3 && b != 0 && b >= -64 && b <= 64) {
        post_enc((int)a, (int)b);
    }
    return 0;
}

static void make_header(uint8_t *h, const ssd1322_panel_t *p) {
    h[0] = 'F';
    h[1] = 1;
    h[2] = p->on ? 1 : 0;
    h[3] = (uint8_t)p->mode;
    h[4] = p->contrast;
    h[5] = p->precharge;
    h[6] = p->gray_table_linear ? 1 : 0;
    memcpy(h + 7, p->gray_table, 15);
}

static void *face_loop(void *arg) {
    (void)arg;
    static uint8_t pixels[FACE_W * FACE_H];
    static uint8_t msg[FACE_MSG_LEN];
    uint8_t header[FACE_HEADER];
    uint32_t last_frame = 0;
    int have_sent = 0;
    struct nn_pollfd pfd = {.fd = sock, .events = NN_POLLIN};

    while (atomic_load(&running)) {
        int want = 0;
        int r = nn_poll(&pfd, 1, FACE_POLL_MS);
        if (r < 0) {
            if (nn_errno() == ETERM || nn_errno() == EBADF) {
                break;
            }
            // EINTR or a socket error: wait as a poll would, rather than spin
            struct timespec ts = {.tv_sec = 0, .tv_nsec = FACE_POLL_MS * 1000000L};
            nanosleep(&ts, NULL);
        } else if (r > 0 && (pfd.revents & NN_POLLIN)) {
            for (;;) {
                char *buf = NULL;
                int n = nn_recv(sock, &buf, NN_MSG, NN_DONTWAIT);
                if (n < 0) {
                    break;
                }
                want |= handle(buf, n);
                nn_freemsg(buf);
            }
        }
        ssd1322_panel_t p;
        ssd1322_panel_get(pixels, &p);
        make_header(header, &p);
        if (want || !have_sent || p.frame != last_frame || memcmp(header, msg, FACE_HEADER) != 0) {
            memcpy(msg, header, FACE_HEADER);
            for (int i = 0; i < FACE_W * FACE_H; i++) {
                msg[FACE_HEADER + i] = pixels[i] & 0x0F;
            }
            // no window connected: nanomsg drops it (NN_DONTWAIT never blocks matron)
            nn_send(sock, msg, FACE_MSG_LEN, NN_DONTWAIT);
            last_frame = p.frame;
            have_sent = 1;
        }
    }
    return NULL;
}

void face_link_init(void) {
    const char *url = getenv("GA_FACE_URL");
    if (url == NULL) {
        url = "ws://127.0.0.1:5558";
    }
    if (strcmp(url, "none") == 0) {
        return;
    }
    sock = nn_socket(AF_SP, NN_BUS);
    if (sock < 0) {
        fprintf(stderr, "face_link: nn_socket failed: %s\n", nn_strerror(nn_errno()));
        return;
    }
    int type = NN_WS_MSG_TYPE_BINARY;
    nn_setsockopt(sock, NN_WS, NN_WS_MSG_TYPE, &type, sizeof(type));
    eid = nn_bind(sock, url);
    if (eid < 0) {
        fprintf(stderr, "face_link: can't listen on %s: %s\n", url, nn_strerror(nn_errno()));
        nn_close(sock);
        sock = -1;
        return;
    }
    atomic_store(&running, 1);
    if (pthread_create(&tid, NULL, face_loop, NULL)) {
        fprintf(stderr, "face_link: thread failed\n");
        atomic_store(&running, 0);
        nn_close(sock);
        sock = -1;
        return;
    }
    fprintf(stderr, "face_link: window link on %s\n", url);
}

void face_link_deinit(void) {
    if (!atomic_load(&running)) {
        return;
    }
    atomic_store(&running, 0);
    pthread_join(tid, NULL);
    nn_close(sock);
    sock = -1;
}

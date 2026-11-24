/*
 * ga-input.c - loop a sound file into norns' inputs (Grey Area, not in monome's code)
 *
 * With the Mac's microphone off, norns' inputs are silent, so scripts that record or
 * process the input (loopers, delays) have nothing to work on. This small JACK client
 * plays a sound file round and round into crone's inputs instead, the way a cable from
 * another instrument would. run-norns-mac.sh starts it when GA_INPUT=file.
 *
 *   ga-input <file> [jack client name]
 *
 * The whole file is read into memory at start (up to 5 minutes), converted to the JACK
 * sample rate if it differs (linear interpolation: plenty for a test signal, and the
 * input of a real norns resamples nothing either, it just hears the sound at its pitch),
 * mono is sent to both inputs, and the loop point gets a 10 ms crossfade so it doesn't
 * click. The audio callback only copies from that buffer: no allocation, locks or I/O.
 * It connects its outputs to crone:input_1 and crone:input_2 itself.
 */
#include <jack/jack.h>
#include <math.h>
#include <signal.h>
#include <sndfile.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#define MAX_SECONDS 300
#define FADE_SECONDS 0.01

static jack_port_t *out[2];
static float *loop[2];     // the loop, one buffer per channel, at the JACK rate
static size_t loop_frames;
static size_t pos;
static volatile sig_atomic_t done;

static int process(jack_nframes_t n, void *arg) {
    (void)arg;
    float *o0 = jack_port_get_buffer(out[0], n);
    float *o1 = jack_port_get_buffer(out[1], n);
    for (jack_nframes_t i = 0; i < n; i++) {
        o0[i] = loop[0][pos];
        o1[i] = loop[1][pos];
        if (++pos == loop_frames) {
            pos = 0;
        }
    }
    return 0;
}

static void on_signal(int sig) {
    (void)sig;
    done = 1;
}

static void on_shutdown(void *arg) {
    (void)arg;
    done = 1;
}

int main(int argc, char **argv) {
    if (argc < 2) {
        fprintf(stderr, "usage: ga-input <sound file> [client name]\n");
        return 2;
    }
    const char *path = argv[1];
    const char *name = argc > 2 ? argv[2] : "ga-input";

    SF_INFO info;
    memset(&info, 0, sizeof(info));
    SNDFILE *sf = sf_open(path, SFM_READ, &info);
    if (!sf) {
        fprintf(stderr, "ga-input: can't open %s: %s\n", path, sf_strerror(NULL));
        return 1;
    }
    if (info.channels < 1 || info.frames < 1 || info.samplerate < 1) {
        fprintf(stderr, "ga-input: %s has no audio\n", path);
        return 1;
    }
    sf_count_t frames = info.frames;
    if (frames > (sf_count_t)MAX_SECONDS * info.samplerate) {
        frames = (sf_count_t)MAX_SECONDS * info.samplerate;
        fprintf(stderr, "ga-input: using the first %d s of %s\n", MAX_SECONDS, path);
    }
    float *inter = malloc(sizeof(float) * (size_t)frames * (size_t)info.channels);
    if (!inter) {
        fprintf(stderr, "ga-input: out of memory\n");
        return 1;
    }
    frames = sf_readf_float(sf, inter, frames);
    sf_close(sf);

    // jackd may still be getting ready when the run script starts us: try for 10 s
    jack_status_t status = 0;
    jack_client_t *client = NULL;
    for (int tries = 0; tries < 20 && !client; tries++) {
        if (tries) {
            usleep(500000);
        }
        client = jack_client_open(name, JackNoStartServer, &status);
    }
    if (!client) {
        fprintf(stderr, "ga-input: can't reach the JACK server (status 0x%x)\n", (unsigned)status);
        return 1;
    }
    double sr = (double)jack_get_sample_rate(client);

    // the file at the JACK rate, channels split (mono to both, channels past 2 left out)
    double ratio = (double)info.samplerate / sr;
    size_t n = (size_t)floor((double)(frames - 1) / ratio) + 1;
    float *a[2];
    for (int c = 0; c < 2; c++) {
        a[c] = malloc(sizeof(float) * n);
        if (!a[c]) {
            fprintf(stderr, "ga-input: out of memory\n");
            return 1;
        }
        int src = c < info.channels ? c : 0;
        for (size_t j = 0; j < n; j++) {
            double x = (double)j * ratio;
            size_t i0 = (size_t)x;
            double t = x - (double)i0;
            size_t i1 = i0 + 1 < (size_t)frames ? i0 + 1 : i0;
            a[c][j] = (float)((1.0 - t) * inter[i0 * info.channels + src] + t * inter[i1 * info.channels + src]);
        }
    }
    free(inter);

    // crossfade the loop point: play a[F .. n), fading the last F frames into a[0 .. F),
    // so the end runs straight on into the start
    size_t fade = (size_t)(FADE_SECONDS * sr);
    if (n < 4 * fade) {
        fade = 0;
    }
    loop_frames = n - fade;
    for (int c = 0; c < 2; c++) {
        loop[c] = malloc(sizeof(float) * loop_frames);
        if (!loop[c]) {
            fprintf(stderr, "ga-input: out of memory\n");
            return 1;
        }
        for (size_t j = 0; j < loop_frames; j++) {
            float v = a[c][j + fade];
            if (fade && j >= loop_frames - fade) {
                size_t k = j - (loop_frames - fade);
                float g = (float)k / (float)fade;
                v = v * (1.0f - g) + a[c][k] * g;
            }
            loop[c][j] = v;
        }
        free(a[c]);
    }

    out[0] = jack_port_register(client, "output_1", JACK_DEFAULT_AUDIO_TYPE, JackPortIsOutput, 0);
    out[1] = jack_port_register(client, "output_2", JACK_DEFAULT_AUDIO_TYPE, JackPortIsOutput, 0);
    if (!out[0] || !out[1]) {
        fprintf(stderr, "ga-input: can't register ports\n");
        return 1;
    }
    jack_set_process_callback(client, process, NULL);
    jack_on_shutdown(client, on_shutdown, NULL);
    signal(SIGTERM, on_signal);
    signal(SIGINT, on_signal);
    if (jack_activate(client)) {
        fprintf(stderr, "ga-input: can't activate\n");
        return 1;
    }
    char port[64];
    for (int c = 0; c < 2; c++) {
        snprintf(port, sizeof(port), "crone:input_%d", c + 1);
        if (jack_connect(client, jack_port_name(out[c]), port)) {
            fprintf(stderr, "ga-input: can't connect to %s (is crone running?)\n", port);
        }
    }
    printf("ga-input: looping %s (%d ch, %d Hz, %.2f s) into crone's inputs\n", path, info.channels,
           info.samplerate, (double)loop_frames / sr);
    fflush(stdout);

    while (!done) {
        usleep(100000);
    }
    jack_client_close(client);
    return 0;
}

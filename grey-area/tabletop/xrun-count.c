/*
 * xrun-count: watch a running JACK server for a while and report its xruns and DSP load.
 *
 *   cc -O2 -o xrun-count xrun-count.c $(pkg-config --cflags --libs jack)
 *   xrun-count <seconds> [label]
 *
 * Prints one line at the end, e.g.
 *   2 norns busy: 600 s, xruns 0, longest late 0 us, DSP load mean 18.2 % max 31.0 %
 *
 * jackd doesn't log every xrun without -v, so a client that asks to be told is the reliable
 * count. jack_get_xrun_delayed_usecs says how late the cycle was. (A note for TypeScript
 * readers: a JACK "callback" is a C function the server calls on its own thread, like an
 * event listener. The callback adds to the counter and main() only reads it at the end.)
 *
 * Checked in the cloud against the dummy driver, which logs every xrun: 8 counted here,
 * 8 "XRun" lines in jack.log over the same 20 s.
 */
#include <jack/jack.h>
#include <jack/statistics.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

static volatile int xruns = 0;
static volatile float longest = 0.f;
static jack_client_t *client;

static int on_xrun(void *arg) {
    (void)arg;
    float late = jack_get_xrun_delayed_usecs(client);
    xruns++;
    if (late > longest) {
        longest = late;
    }
    return 0;
}

int main(int argc, char **argv) {
    if (argc < 2) {
        fprintf(stderr, "usage: xrun-count <seconds> [label]\n");
        return 2;
    }
    int seconds = atoi(argv[1]);
    const char *label = argc > 2 ? argv[2] : "jack";
    client = jack_client_open("m0-xruns", JackNoStartServer, NULL);
    if (client == NULL) {
        fprintf(stderr, "xrun-count: no JACK server\n");
        return 1;
    }
    jack_set_xrun_callback(client, on_xrun, NULL);
    if (jack_activate(client) != 0) {
        fprintf(stderr, "xrun-count: couldn't activate\n");
        return 1;
    }
    double sum = 0, max = 0;
    int n = 0;
    for (int t = 0; t < seconds; t++) {
        sleep(1);
        float load = jack_cpu_load(client);
        sum += load;
        n++;
        if (load > max) {
            max = load;
        }
    }
    printf("%s: %d s, xruns %d, longest late %.0f us, DSP load mean %.1f %% max %.1f %%\n", label, seconds,
           xruns, longest, n ? sum / n : 0.0, max);
    jack_deactivate(client);
    jack_client_close(client);
    return 0;
}

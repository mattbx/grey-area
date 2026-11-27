/*
 * hw_stubs.c - the norns hardware matron can't reach off the device
 * (Grey Area, not in monome's code)
 *
 * Replaces battery.c (fuel gauge in sysfs), stat.c (vcgencmd, /proc/stat, df),
 * and i2c.c (the codec and headphone amp on the I2C bus) in portable builds.
 * Each keeps its header's contract with "no such hardware" answers, which is
 * what the device itself reports when the part is absent (a norns shield, for
 * example, has no battery and no ADC).
 */
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/statvfs.h>
#include <unistd.h>

#include "battery.h"
#include "events.h"
#include "i2c.h"
#include "stat.h"

void battery_init(void) {
}
void battery_deinit(void) {
}

// Disk free is real: TAPE turns it into the recording time left and draws its
// progress bar from it, and HOME shows it. The device runs `df -l` on /dev/root
// every 10 s and reports the "Available" 1K-blocks divided by 1000 (so "MB"
// means 1000 KiB); here statvfs on dust, which is the user folder, gives the
// same figure for the disk your tapes go to. Temperature and CPU stay 0 ("no
// data", not a measurement): the HOME stats screen (K2) indexes norns.cpu and
// errors on every redraw unless a reading exists, so one is posted at once.
// Like the device, a reading goes out every 2 s and disk is re-read every 5th.
#define STAT_INTERVAL 2

static pthread_t stat_thread;
static int stat_running;

static int disk_free_mb(void) {
    const char *home = getenv("HOME");
    char path[1024];
    struct statvfs st;
    snprintf(path, sizeof(path), "%s/dust/", home ? home : ".");
    if (statvfs(path, &st) != 0 && statvfs(home ? home : ".", &st) != 0) {
        return 0;
    }
    unsigned long long kib = (unsigned long long)st.f_bavail * st.f_frsize / 1024;
    return (int)(kib / 1000);
}

static void post_stat(int disk) {
    union event_data *ev = event_data_new(EVENT_STAT);
    ev->stat.disk = disk;
    ev->stat.temp = 0;
    ev->stat.cpu = 0;
    ev->stat.cpu1 = 0;
    ev->stat.cpu2 = 0;
    ev->stat.cpu3 = 0;
    ev->stat.cpu4 = 0;
    event_post(ev);
}

static void *stat_loop(void *x) {
    (void)x;
    int number = 0;
    int disk = disk_free_mb();
    while (1) {
        sleep(STAT_INTERVAL);
        if (++number == 5) {
            number = 0;
            disk = disk_free_mb();
        }
        post_stat(disk);
    }
    return NULL;
}

void stat_init(void) {
    post_stat(disk_free_mb());
    if (pthread_create(&stat_thread, NULL, stat_loop, NULL) == 0) {
        stat_running = 1;
    } else {
        fprintf(stderr, "STAT: Error creating thread\n");
    }
}
void stat_deinit(void) {
    if (stat_running) {
        pthread_cancel(stat_thread);
        stat_running = 0;
    }
}

void i2c_init(void) {
}
void i2c_deinit(void) {
}
// no headphone amp to set: the headphone gain param does nothing here yet (gain in software is planned)
void i2c_hp(int level) {
    (void)level;
}
// 0 = no ADC, as on a shield
int adc_rev(void) {
    return 0;
}

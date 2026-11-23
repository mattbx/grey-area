/*
 * psleep.c - see psleep.h (emulator port, not in monome's code)
 */
#include <errno.h>
#include <stdint.h>

#include "psleep.h"

// tests replace these with stubs that advance virtual time (see
// tests/matron/clocks/common/helpers.c), so they are weak in test builds
#ifdef NORNS_TEST
#define PSLEEP_FN __attribute__((weak))
#else
#define PSLEEP_FN
#endif

#if defined(__APPLE__) && !defined(NORNS_PSLEEP_FALLBACK)
#include <mach/mach_time.h>

// CLOCK_MONOTONIC on Darwin is mach_absolute_time scaled to ns (it counts
// while asleep too, like Linux's), so convert the remaining time into mach
// ticks and wait for that absolute tick.
static uint64_t ns_to_ticks(uint64_t ns) {
    static mach_timebase_info_data_t tb;
    if (tb.denom == 0) {
        mach_timebase_info(&tb);
    }
    return ns * tb.denom / tb.numer;
}

PSLEEP_FN void psleep_until(const struct timespec *abs) {
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    int64_t ns = (int64_t)(abs->tv_sec - now.tv_sec) * 1000000000 + (abs->tv_nsec - now.tv_nsec);
    if (ns <= 0) {
        return;
    }
    mach_wait_until(mach_absolute_time() + ns_to_ticks((uint64_t)ns));
}

PSLEEP_FN void psleep_for(const struct timespec *rel) {
    uint64_t ns = (uint64_t)rel->tv_sec * 1000000000 + (uint64_t)rel->tv_nsec;
    mach_wait_until(mach_absolute_time() + ns_to_ticks(ns));
}

#elif defined(NORNS_PSLEEP_FALLBACK)

// nanosleep is relative, so recompute the remainder after every wake-up
// (signals end it early) until the target is reached.
PSLEEP_FN void psleep_until(const struct timespec *abs) {
    for (;;) {
        struct timespec now, rel;
        clock_gettime(CLOCK_MONOTONIC, &now);
        int64_t ns = (int64_t)(abs->tv_sec - now.tv_sec) * 1000000000 + (abs->tv_nsec - now.tv_nsec);
        if (ns <= 0) {
            return;
        }
        rel.tv_sec = (time_t)(ns / 1000000000);
        rel.tv_nsec = (long)(ns % 1000000000);
        if (nanosleep(&rel, NULL) == 0) {
            return;
        }
    }
}

PSLEEP_FN void psleep_for(const struct timespec *rel) {
    struct timespec abs;
    clock_gettime(CLOCK_MONOTONIC, &abs);
    abs.tv_sec += rel->tv_sec;
    abs.tv_nsec += rel->tv_nsec;
    if (abs.tv_nsec >= 1000000000) {
        abs.tv_sec += 1;
        abs.tv_nsec -= 1000000000;
    }
    psleep_until(&abs);
}

#else

// the device: exactly the calls matron made before
PSLEEP_FN void psleep_until(const struct timespec *abs) {
    clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, abs, NULL);
}

PSLEEP_FN void psleep_for(const struct timespec *rel) {
    clock_nanosleep(CLOCK_MONOTONIC, 0, rel, NULL);
}

#endif

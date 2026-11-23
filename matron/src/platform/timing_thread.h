/*
 * timing_thread.h - scheduling for matron's timing threads
 * (emulator port, not in monome's code)
 *
 * Call timing_thread_setup("name") at the top of a thread that wakes on a
 * schedule (metros, the internal clock, the clock scheduler, the screen
 * refresh).
 *
 * On macOS an ordinary thread's timed waits are coalesced: measured on the
 * Mac, a 16.67 ms mach_wait_until took about 23 ms, and a 10 ms metro had a
 * standard deviation of 2 ms (0.025 ms on the device). A time-constraint
 * policy tells the scheduler the thread needs to run soon after it wakes,
 * which is what Linux gives these threads on the device without asking. The
 * thread also gets a name, so stack samples and Instruments show which is
 * which.
 *
 * Everywhere else this does nothing, so the device build is unchanged.
 */
#pragma once

#if defined(__APPLE__)
#include <mach/mach.h>
#include <mach/mach_time.h>
#include <mach/thread_policy.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>

static inline uint32_t timing_thread_ns_to_ticks(uint64_t ns) {
    mach_timebase_info_data_t tb;
    mach_timebase_info(&tb);
    return (uint32_t)(ns * tb.denom / tb.numer);
}

static inline void timing_thread_setup(const char *name) {
    pthread_setname_np(name);
    // aperiodic (period 0): may need up to 0.5 ms of CPU, finished within
    // 2 ms of waking. These threads do a few microseconds of work per wake,
    // well inside that, so the kernel has no reason to demote them.
    thread_time_constraint_policy_data_t policy;
    policy.period = 0;
    policy.computation = timing_thread_ns_to_ticks(500000);
    policy.constraint = timing_thread_ns_to_ticks(2000000);
    policy.preemptible = 1;
    kern_return_t kr = thread_policy_set(pthread_mach_thread_np(pthread_self()), THREAD_TIME_CONSTRAINT_POLICY,
                                         (thread_policy_t)&policy, THREAD_TIME_CONSTRAINT_POLICY_COUNT);
    if (kr != KERN_SUCCESS) {
        fprintf(stderr, "timing_thread_setup(%s): thread_policy_set failed (%d)\n", name, (int)kr);
    }
}

#else

static inline void timing_thread_setup(const char *name) {
    (void)name;
}

#endif

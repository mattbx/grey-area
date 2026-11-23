/*
 * psleep.h - portable sleeps for matron (emulator port, not in monome's code)
 *
 * matron sleeps with clock_nanosleep(CLOCK_MONOTONIC, ...), which Darwin
 * doesn't have. These two calls keep the same meaning everywhere:
 *
 *   psleep_until(abs)  sleep until CLOCK_MONOTONIC reaches abs (a metro tick)
 *   psleep_for(rel)    sleep for rel
 *
 * Linux uses clock_nanosleep itself, so the device build is unchanged.
 * Darwin uses mach_wait_until against the same clock. Defining
 * NORNS_PSLEEP_FALLBACK forces the plain nanosleep version on any system,
 * so the cloud can test the path Darwin-like systems take.
 */
#pragma once

#include <time.h>

void psleep_until(const struct timespec *abs);
void psleep_for(const struct timespec *rel);

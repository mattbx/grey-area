/*
 * hw_stubs.c - the norns hardware matron can't reach off the device
 * (emulator port, not in monome's code)
 *
 * Replaces battery.c (fuel gauge in sysfs), stat.c (vcgencmd, /proc/stat),
 * and i2c.c (the codec and headphone amp on the I2C bus) in portable builds.
 * Each keeps its header's contract with "no such hardware" answers, which is
 * what the device itself reports when the part is absent (a norns shield, for
 * example, has no battery and no ADC).
 */
#include "battery.h"
#include "events.h"
#include "i2c.h"
#include "stat.h"

void battery_init(void) {
}
void battery_deinit(void) {
}

// One reading of zeros, so norns.cpu, norns.temp and norns.disk exist: the
// HOME stats screen (K2) indexes norns.cpu and errors on every redraw without
// it. Zeros mean "no data", not a measurement; real host figures can come later.
void stat_init(void) {
    union event_data *ev = event_data_new(EVENT_STAT);
    ev->stat.disk = 0;
    ev->stat.temp = 0;
    ev->stat.cpu = 0;
    ev->stat.cpu1 = 0;
    ev->stat.cpu2 = 0;
    ev->stat.cpu3 = 0;
    ev->stat.cpu4 = 0;
    event_post(ev);
}
void stat_deinit(void) {
}

void i2c_init(void) {
}
void i2c_deinit(void) {
}
// headphone gain is done in software later (the emulator's output stage)
void i2c_hp(int level) {
    (void)level;
}
// 0 = no ADC, as on a shield
int adc_rev(void) {
    return 0;
}

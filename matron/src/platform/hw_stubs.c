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
#include "i2c.h"
#include "stat.h"

void battery_init(void) {
}
void battery_deinit(void) {
}

void stat_init(void) {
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

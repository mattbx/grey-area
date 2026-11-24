/*
 * audio-device.c - which CoreAudio output JACK should open (Grey Area, not in monome's code)
 *
 * run-norns-mac.sh starts jackd on CoreAudio for playback only, so the microphone is never
 * opened. JACK's own "default output" doesn't do that: with `-P none` (or no device at all)
 * jack2 1.9.22 asks for the default duplex device, and when the default input and output are
 * different devices (a display's microphone and its speakers, say) it builds a private
 * aggregate of both (JackCoreAudioDriver.mm, SetupDevices, "Cannot open default device in
 * duplex mode, so aggregate default input and default output"). JACK then quits as soon as
 * either half changes its sample rate. Handing JACK the output's UID with -P takes its
 * "playback only" path instead, with that one device.
 *
 *   audio-device              the default output device
 *   audio-device NAME         the output device whose name or UID is NAME
 *
 * It prints three lines: the device's UID (what jackd's -P and -d take), its name, and its
 * current sample rate. Exits 1, printing nothing on stdout, if there is no such output device.
 * `run-norns-mac.sh` builds it into <work dir>/bin. By hand:
 *   cc -O2 -o audio-device grey-area/mac/audio-device.c -framework CoreAudio -framework CoreFoundation
 * macOS only.
 */
#include <CoreAudio/CoreAudio.h>
#include <CoreFoundation/CoreFoundation.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static AudioObjectPropertyAddress addr(AudioObjectPropertySelector sel, AudioObjectPropertyScope scope) {
    AudioObjectPropertyAddress a = {sel, scope, kAudioObjectPropertyElementMain};
    return a;
}

// a CFString property of a device as UTF-8; 0 on success
static int get_string(AudioObjectID dev, AudioObjectPropertySelector sel, char *buf, size_t len) {
    AudioObjectPropertyAddress a = addr(sel, kAudioObjectPropertyScopeGlobal);
    CFStringRef s = NULL;
    UInt32 size = sizeof(s);
    if (AudioObjectGetPropertyData(dev, &a, 0, NULL, &size, &s) != noErr || s == NULL) return -1;
    Boolean ok = CFStringGetCString(s, buf, (CFIndex)len, kCFStringEncodingUTF8);
    CFRelease(s);
    return ok ? 0 : -1;
}

// how many output channels a device has (0 for an input-only device)
static UInt32 output_channels(AudioObjectID dev) {
    AudioObjectPropertyAddress a = addr(kAudioDevicePropertyStreamConfiguration, kAudioObjectPropertyScopeOutput);
    UInt32 size = 0;
    if (AudioObjectGetPropertyDataSize(dev, &a, 0, NULL, &size) != noErr || size == 0) return 0;
    AudioBufferList *list = malloc(size);
    if (list == NULL) return 0;
    UInt32 n = 0;
    if (AudioObjectGetPropertyData(dev, &a, 0, NULL, &size, list) == noErr) {
        for (UInt32 i = 0; i < list->mNumberBuffers; i++) n += list->mBuffers[i].mNumberChannels;
    }
    free(list);
    return n;
}

static AudioObjectID default_output(void) {
    AudioObjectPropertyAddress a = addr(kAudioHardwarePropertyDefaultOutputDevice, kAudioObjectPropertyScopeGlobal);
    AudioObjectID dev = kAudioObjectUnknown;
    UInt32 size = sizeof(dev);
    if (AudioObjectGetPropertyData(kAudioObjectSystemObject, &a, 0, NULL, &size, &dev) != noErr) return kAudioObjectUnknown;
    return dev;
}

// the first output device whose name or UID is `want`
static AudioObjectID find_output(const char *want) {
    AudioObjectPropertyAddress a = addr(kAudioHardwarePropertyDevices, kAudioObjectPropertyScopeGlobal);
    UInt32 size = 0;
    if (AudioObjectGetPropertyDataSize(kAudioObjectSystemObject, &a, 0, NULL, &size) != noErr || size == 0)
        return kAudioObjectUnknown;
    AudioObjectID *devs = malloc(size);
    if (devs == NULL) return kAudioObjectUnknown;
    AudioObjectID found = kAudioObjectUnknown;
    if (AudioObjectGetPropertyData(kAudioObjectSystemObject, &a, 0, NULL, &size, devs) == noErr) {
        char uid[512], name[512];
        for (UInt32 i = 0; i < size / sizeof(AudioObjectID) && found == kAudioObjectUnknown; i++) {
            if (output_channels(devs[i]) == 0) continue;
            if ((get_string(devs[i], kAudioDevicePropertyDeviceUID, uid, sizeof uid) == 0 && strcmp(uid, want) == 0) ||
                (get_string(devs[i], kAudioObjectPropertyName, name, sizeof name) == 0 && strcmp(name, want) == 0))
                found = devs[i];
        }
    }
    free(devs);
    return found;
}

int main(int argc, char **argv) {
    if (argc > 2) {
        fprintf(stderr, "usage: audio-device [output device name or UID]\n");
        return 2;
    }
    AudioObjectID dev = argc == 2 ? find_output(argv[1]) : default_output();
    char uid[512], name[512];
    if (dev == kAudioObjectUnknown || output_channels(dev) == 0 ||
        get_string(dev, kAudioDevicePropertyDeviceUID, uid, sizeof uid) != 0) {
        if (argc == 2) fprintf(stderr, "audio-device: no output device called %s\n", argv[1]);
        else fprintf(stderr, "audio-device: no default output device\n");
        return 1;
    }
    if (get_string(dev, kAudioObjectPropertyName, name, sizeof name) != 0) strcpy(name, "(no name)");
    Float64 rate = 0;
    AudioObjectPropertyAddress a = addr(kAudioDevicePropertyNominalSampleRate, kAudioObjectPropertyScopeGlobal);
    UInt32 size = sizeof(rate);
    if (AudioObjectGetPropertyData(dev, &a, 0, NULL, &size, &rate) != noErr) rate = 0;
    printf("%s\n%s\n%.0f\n", uid, name, rate);
    return 0;
}

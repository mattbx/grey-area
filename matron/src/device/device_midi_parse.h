/*
 * device_midi_parse.h - MIDI byte stream to norns MIDI events
 *
 * Moved out of device_midi.c unchanged (emulator port), so the ALSA driver and
 * the portable drivers share the exact same parsing: running status, sysex in
 * 3-byte chunks, real-time bytes to the MIDI clock.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>
#include <sys/types.h>

#include "../clocks/clock_midi.h"
#include "../events.h"

#include "device_midi.h"

#define DEV_MIDI_INPUT_BUFFER_SIZE 128

static inline bool is_status_byte(uint8_t byte) {
    return (byte & 0xf0) >> 7;
}

static inline bool is_status_real_time(uint8_t byte) {
    return byte >= 0xf8;
}

static inline uint8_t midi_msg_len(uint8_t status) {
    uint8_t upper = status & 0xf0;

    // channel voice messages
    switch (upper) {
    case 0x80: // note off
    case 0x90: // note on
    case 0xa0: // polyphonic key pressure
    case 0xb0: // control change
    case 0xe0: // pitch bend
        return 3;
    case 0xc0: // program change
    case 0xd0: // channel pressure
        return 2;
    }

    // system real-time messages
    switch (status) {
    case 0xf8: // timing clock
    case 0xfa: // start sequence
    case 0xfb: // continue sequence
    case 0xfc: // stop sequence
    case 0xfe: // active sensing
    case 0xff: // system reset
        return 1;
    }

    // system common messages
    switch (status) {
    case 0xf1: // midi timing code
    case 0xf3: // song select
        return 2;
    case 0xf2: // song position pointer
        return 3;
    case 0xf6: // tune request
        return 1;
    }

    // system exclusive messages (variable length)
    switch (status) {
    case 0xf0:    // sysex start
        return 3; // special case, deliver sysex to lua in 3 byte chunks
    case 0xf7:    // sysex stop
        return 1; // special case, allow single sysex stop as isolated event
    }

    // channel mode messages
    return 2;
}

typedef struct {
    uint8_t buffer[DEV_MIDI_INPUT_BUFFER_SIZE];

    uint8_t prior_status;
    uint8_t prior_len;

    uint8_t msg_buf[3];
    uint8_t msg_pos;
    uint8_t msg_len;
    bool msg_started;
    bool msg_sysex;
} midi_input_state_t;

static inline void midi_input_msg_post(midi_input_state_t *state, struct dev_midi *midi) {
    union event_data *ev = event_data_new(EVENT_MIDI_EVENT);
    ev->midi_event.id = midi->dev.id;
    ev->midi_event.nbytes = state->msg_len;
    for (uint8_t n = 0; n < state->msg_len; n++) {
        ev->midi_event.data[n] = state->msg_buf[n];
    }
    event_post(ev);
}

static inline void midi_input_msg_start(midi_input_state_t *state, uint8_t status) {
    state->msg_pos = 0;
    state->msg_len = midi_msg_len(status);
    state->msg_started = true;
    state->msg_buf[state->msg_pos++] = status;
    state->msg_sysex = status == 0xf0;

    // save for running status
    if (!is_status_real_time(status)) {
        state->prior_status = status;
        state->prior_len = state->msg_len;
    }
}

static inline void midi_input_msg_end(midi_input_state_t *state) {
    state->msg_started = false;
    state->msg_pos = 0;
}

static inline void midi_input_msg_acc(midi_input_state_t *state, uint8_t byte) {
    if (!state->msg_started) {
        if (state->msg_sysex) {
            // continue to pass sysex through in 3 byte chunks
            state->msg_started = true;
            state->msg_pos = 0;
            state->msg_len = 3;
        } else {
            // running status, start a new message
            state->msg_started = true;
            state->msg_pos = 0;
            state->msg_len = state->prior_len;
            state->msg_buf[state->msg_pos++] = state->prior_status;
        }
    }

    state->msg_buf[state->msg_pos++] = byte;

    // terminate sysex
    if (byte == 0xf7) {
        state->msg_sysex = false;
        state->msg_len = state->msg_pos;
    }
}

static inline bool midi_input_msg_is_complete(midi_input_state_t *state) {
    return state->msg_started && (state->msg_len == state->msg_pos);
}

static inline ssize_t dev_midi_consume_buffer(midi_input_state_t *state, ssize_t size, struct dev_midi *midi) {
    uint8_t i = 0;
    uint8_t byte = 0;

    for (i = 0; i < size; i++) {
        byte = state->buffer[i];

        if (byte >= 0xf8) {
            if (midi->clock_enabled) {
                clock_midi_handle_message(byte);
            }
        }

        if (is_status_byte(byte) && (byte != 0xf7)) {
            midi_input_msg_start(state, byte);
        } else {
            midi_input_msg_acc(state, byte);
        }

        if (midi_input_msg_is_complete(state)) {
            midi_input_msg_post(state, midi);
            midi_input_msg_end(state);
        }
    }

    return i;
}


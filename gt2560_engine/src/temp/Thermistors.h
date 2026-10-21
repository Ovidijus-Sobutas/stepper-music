// Temperature sensors on the board's thermistor inputs (the printer's T0, T1 and bed sockets),
// used to watch the motors and drivers, not to heat anything: the heater outputs stay off.
// Each input expects a 100 kOhm NTC thermistor (the usual 3D-printer kind) against the board's
// 4.7 kOhm pull-up. An empty socket reads as "no sensor".
#pragma once
#include <Arduino.h>

static const uint8_t THERMISTOR_COUNT = 3;          // T0, T1, bed
static const int16_t NO_TEMPERATURE = -999;         // empty socket (or a shorted sensor)

void thermistorsUpdate();                           // call every loop: reads one input now and then
int16_t thermistorTenths(uint8_t index);            // last reading in 0.1 °C, or NO_TEMPERATURE

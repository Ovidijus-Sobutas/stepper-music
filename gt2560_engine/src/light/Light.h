// The guitar light on the board's FAN output (pin D7: a transistor switching the 12 V supply).
// Brightness 0 (off) .. 255 (full), set by the LIGHT command from the ESP8266. The last value
// is kept in EEPROM, so after a power cut the light comes back as it was, before the ESP has
// even started. Levels in between use Timer4 PWM (the step timing uses Timer1/Timer3), but the
// board's fan transistor can't dim, so the ESP only sends 0 or 255; 1-254 are for a real dimmer.
#pragma once
#include <Arduino.h>

void lightBegin();              // restore the saved brightness (call once at start)
void lightSet(uint8_t level);   // 0 = off .. 255 = full; saved for the next start
uint8_t lightLevel();

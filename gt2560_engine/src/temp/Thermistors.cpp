// Temperature sensors on the thermistor inputs. See Thermistors.h.
#include "Thermistors.h"
#include <math.h>
#include "../config.h"

static const uint8_t PINS[THERMISTOR_COUNT] = {THERMISTOR_T0_PIN, THERMISTOR_T1_PIN, THERMISTOR_BED_PIN};
static int16_t tenths[THERMISTOR_COUNT] = {NO_TEMPERATURE, NO_TEMPERATURE, NO_TEMPERATURE};

// ADC (0..1023) -> 0.1 °C with the Beta formula. Near the ends of the range the input is open
// (no sensor: the pull-up wins) or shorted.
static int16_t toTenths(uint16_t adc) {
  if (adc >= THERMISTOR_ADC_OPEN || adc <= THERMISTOR_ADC_SHORT) return NO_TEMPERATURE;
  float ohms = THERMISTOR_PULLUP_OHMS * adc / (1023.0f - adc);
  float kelvin = 1.0f / (1.0f / (THERMISTOR_NOMINAL_C + 273.15f) +
                         logf(ohms / THERMISTOR_NOMINAL_OHMS) / THERMISTOR_BETA);
  return (int16_t)lroundf((kelvin - 273.15f) * 10.0f);
}

// One input per call, spaced out: an analogRead takes ~0.1 ms and the step timing runs on
// interrupts, so this never disturbs the music. Each reading averages a few samples.
void thermistorsUpdate() {
  static uint32_t lastMs = 0;
  static uint8_t next = 0;
  if (millis() - lastMs < THERMISTOR_READ_EVERY_MS) return;
  lastMs = millis();
  uint16_t sum = 0;
  for (uint8_t i = 0; i < 4; i++) sum += analogRead(PINS[next]);
  tenths[next] = toTenths(sum / 4);
  next = (next + 1) % THERMISTOR_COUNT;
}

int16_t thermistorTenths(uint8_t index) {
  return index < THERMISTOR_COUNT ? tenths[index] : NO_TEMPERATURE;
}

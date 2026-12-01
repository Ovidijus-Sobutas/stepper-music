// The guitar light on the FAN output. See Light.h.
#include "Light.h"
#include <EEPROM.h>
#include "../config.h"

static void applyLevel(uint8_t level) {
  analogWrite(LIGHT_PIN, level);  // 0 and 255 switch fully off / on, the rest is PWM (Timer4)
}

void lightBegin() {
  pinMode(LIGHT_PIN, OUTPUT);
  // An erased EEPROM reads 0xFF: full on, as this output always was before the light existed.
  applyLevel(EEPROM.read(LIGHT_EEPROM_ADDRESS));
}

void lightSet(uint8_t level) {
  applyLevel(level);
  EEPROM.update(LIGHT_EEPROM_ADDRESS, level);  // only written when it changes (EEPROM wears out)
  // What the pin really does: PWM running (Timer4 compare output connected) and the pin level.
  Serial.print(F("[LIGHT] level "));
  Serial.print(level);
  Serial.print(F(", PWM "));
  Serial.print((TCCR4A & _BV(COM4B1)) ? F("on") : F("off"));
  Serial.print(F(", pin D"));
  Serial.print(LIGHT_PIN);
  Serial.print(' ');
  Serial.println(digitalRead(LIGHT_PIN) ? F("HIGH") : F("LOW"));
}

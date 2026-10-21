// The guitar light: a 12 V LED strip on the GT2560's PWM FAN output (the GT2560 switches it with
// the LIGHT command and also remembers it in its EEPROM, so it comes back at power-up by itself).
// This side keeps the setting (on/off) in /config/light.txt, shows it on the web page and sends
// it to the GT2560 at start, after every change and after a GT2560 restart.
// On/off only: the board's fan transistor can't dim (in-between PWM levels stay dark with the
// 1 kOhm resistor across the LED that stops the off-state glow). LIGHT still takes 0-255, for
// a proper dimmer later.
#pragma once
#include <Arduino.h>
#include "../gt2560/Gt2560Link.h"

class Light {
public:
  explicit Light(Gt2560Link &gt) : gt_(gt) {}
  void begin();  // load the saved setting (sent to the GT2560 once it answers)
  void poll();   // call every loop

  bool on() const { return on_; }
  void setOn(bool on);

private:
  uint8_t level() const { return on_ ? 255 : 0; }  // what the GT2560 gets
  void save();

  Gt2560Link &gt_;
  bool on_ = true;             // the FAN output was always on before the light existed
  bool unsent_ = true;
  int requestSeq_ = -1;
  uint32_t seenBoots_ = 0;
};

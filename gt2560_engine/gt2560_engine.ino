/**
 * MIMIC stepper music engine for the GT2560 Rev A (ATmega2560).
 *
 * Real-time side of the Wi-Fi music player: receives commands and note events from the
 * NodeMCU ESP8266 over Serial1 (TX1 = D18, RX1 = D19) and plays them on 5 steppers.
 * USB (Serial, USB_BAUD) is the debug log; every line starts with a tag such as [PLAY] or [LINK].
 * Protocol and design: docs/PLAN.md.
 *
 * Modules (all settings are in src/config.h):
 *   comm/    link to the ESP: frame codec, command handlers, safety timeout
 *   music/   note buffer, song clock and playback states
 *   motors/  step timing (timer interrupts) and driver power
 *   light/   the guitar light on the FAN output
 *   temp/    thermistor inputs (motor and driver temperature)
 */
#include "src/config.h"
#include "src/motors/MotorManager.h"
#include "src/comm/EspLink.h"
#include "src/music/MusicEngine.h"
#include "src/light/Light.h"
#include "src/temp/Thermistors.h"

static void logBootBanner() {
  Serial.println();
  Serial.println(F("=== GT2560 music engine ==="));
  Serial.print(F("[BOOT] firmware "));
  Serial.println(F(FW_VERSION));
  Serial.println(F("[BOOT] motors disabled, heaters off"));
  Serial.print(F("[BOOT] link: Serial1 (D18/D19) at "));
  Serial.println(LINK_BAUD);
}

void setup() {
  motorsInitSafe();  // first: heaters off, drivers disabled
  lightBegin();      // the guitar light as it was before the power was cut

  Serial.begin(USB_BAUD);
  logBootBanner();

  esplink::begin();
}

// Periodic one-line status on USB. Skipped while playing: MusicEngine logs its own progress.
static void logStatusIfDue() {
  static uint32_t lastStatusLogMs = 0;
  if (engine::state() == EngineState::PLAYING || millis() - lastStatusLogMs < STATUS_LOG_MS) return;
  lastStatusLogMs = millis();
  Serial.print(F("[STATUS] state="));
  Serial.print(engine::stateName());
  Serial.print(F(" link="));
  Serial.print(esplink::connected() ? F("UP") : F("DOWN"));
  Serial.print(F(" timeouts="));
  Serial.print(esplink::timeouts());
  Serial.print(F(" motors="));
  Serial.println(motorEnableMask() ? F("ON") : F("off"));
}

void loop() {
  esplink::poll();
  engine::update();
  thermistorsUpdate();
  logStatusIfDue();
}

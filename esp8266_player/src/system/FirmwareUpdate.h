// Firmware update over Wi-Fi, confirmed with the FLASH button.
//
// The web page uploads the .bin (made by tools/build_update.ps1); it is written next to the
// running firmware. It is only installed when someone presses (and releases) the FLASH button on
// the NodeMCU within UPDATE_CONFIRM_MS: so nobody can replace MIMIC's software from the network
// alone (a guest on the Wi-Fi, or a website sending requests through a visitor's browser).
// Without the press, or when the upload breaks off or is not ESP firmware, nothing changes.
//
// While an update waits for the button, the FLASH button's Wi-Fi reset is paused (the .ino
// switches it off), so a long press can't erase the Wi-Fi networks by accident.
#pragma once
#include <Arduino.h>

class FirmwareUpdate {
public:
  // Upload steps (from the web server). Each returns false with a message for the page.
  bool begin(String &error);
  bool write(const uint8_t *data, size_t length, String &error);
  bool finish(size_t totalBytes, String &error);  // complete: now waits for the FLASH button
  void abort();                                   // the upload broke off

  // Main loop: FLASH button, timeout, installing. Returns true once the new firmware is
  // installed: the caller stops the music and restarts.
  bool poll();

  bool receiving() const { return receiving_; }
  bool waiting() const { return waitUntilMs_ != 0; }
  uint32_t secondsLeft() const;           // while waiting for the button
  const String &lastResult() const { return lastResult_; }  // for the page: "" or what happened

private:
  void finishWaiting(const char *result);

  bool receiving_ = false;
  uint32_t waitUntilMs_ = 0;   // 0 = not waiting
  bool buttonDown_ = false;    // pressed while waiting; installs on release
  String lastResult_;
};

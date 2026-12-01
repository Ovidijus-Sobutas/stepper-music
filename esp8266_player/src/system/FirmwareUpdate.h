// Firmware update over Wi-Fi.
//
// The web page uploads the .bin (made by tools/build_update.ps1); it is written next to the
// running firmware and installed as soon as it arrived complete and checked out, then MIMIC
// restarts into it. A broken upload or a file that is not ESP firmware changes nothing.
// Only MIMIC's own page can send it (see WebPortal::isTrusted). A press of the FLASH button to
// confirm was tried (0.13.0) and dropped: the button is too hard to reach inside the guitar.
#pragma once
#include <Arduino.h>

class FirmwareUpdate {
public:
  // Upload steps (from the web server). Each returns false with a message for the page.
  bool begin(size_t expectedBytes, String &error);  // expectedBytes = file size (0 = unknown)
  bool write(const uint8_t *data, size_t length, String &error);
  bool finish(size_t totalBytes, String &error);  // complete and checked: installed
  void abort();                                   // the upload broke off

  // Main loop: returns true once after a successful update: the caller stops the music and
  // restarts into the new firmware.
  bool poll();

  bool receiving() const { return receiving_; }  // an upload is arriving

private:
  bool receiving_ = false;
  bool installed_ = false;
  size_t expectedBytes_ = 0;
};

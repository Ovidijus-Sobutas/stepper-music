// Firmware update over Wi-Fi, confirmed with the FLASH button. See FirmwareUpdate.h.
#include "FirmwareUpdate.h"
#include <Updater.h>
#include "../config.h"

static const uint32_t MIN_FIRMWARE_BYTES = 100 * 1024;  // a real update file is ~600 KB
static const char NOT_FIRMWARE_MESSAGE[] = "This is not a firmware file for MIMIC's Wi-Fi board. Nothing was changed.";

static String updaterError() {
  return Update.getError() == UPDATE_ERROR_MAGIC_BYTE ? String(NOT_FIRMWARE_MESSAGE)
                                                      : "Update failed (" + Update.getErrorString() + "). Nothing was changed.";
}

bool FirmwareUpdate::begin(String &error) {
  if (receiving_ || waiting()) {
    error = "An update is already in progress";
    return false;
  }
  lastResult_ = "";
  Update.runAsync(true);  // the async web server must not wait inside the updater
  uint32_t space = (ESP.getFreeSketchSpace() - 0x1000) & 0xFFFFF000;
  if (!Update.begin(space, U_FLASH)) {
    error = "Update could not start (" + Update.getErrorString() + ")";
    return false;
  }
  receiving_ = true;
  Serial.printf("[UPDATE] receiving (room for %u KB)\n", space / 1024);
  return true;
}

bool FirmwareUpdate::write(const uint8_t *data, size_t length, String &error) {
  if (!receiving_) return false;
  if (Update.write(const_cast<uint8_t *>(data), length) == length) return true;
  error = updaterError();  // e.g. the first bytes are not ESP firmware
  abort();
  return false;
}

// The file is complete. It is not installed yet: Update.end() (the final check, and the note
// that makes the bootloader copy it at the next start) runs only after the button press.
bool FirmwareUpdate::finish(size_t totalBytes, String &error) {
  if (!receiving_) return false;
  receiving_ = false;
  if (totalBytes < MIN_FIRMWARE_BYTES) {  // too small to be firmware (the updater would say "no data")
    Update.end(false);
    error = NOT_FIRMWARE_MESSAGE;
    return false;
  }
  waitUntilMs_ = millis() + UPDATE_CONFIRM_MS;
  if (!waitUntilMs_) waitUntilMs_ = 1;  // 0 means "not waiting"
  buttonDown_ = false;
  Serial.printf("[UPDATE] %u bytes received: press FLASH within %u s to install\n", (unsigned)totalBytes,
                (unsigned)(UPDATE_CONFIRM_MS / 1000));
  return true;
}

void FirmwareUpdate::abort() {
  if (!receiving_) return;
  receiving_ = false;
  Update.end(false);  // drops the half-written firmware
  Serial.println(F("[UPDATE] upload stopped, firmware unchanged"));
}

bool FirmwareUpdate::poll() {
  if (!waiting()) return false;
  if (digitalRead(WIFI_RESET_BUTTON_PIN) == LOW) {
    buttonDown_ = true;  // install on release, so the restart happens with the button up
    return false;
  }
  if (buttonDown_) {
    if (!Update.end(true)) {  // true: the size is what arrived
      finishWaiting("");
      lastResult_ = updaterError();
      Serial.printf("[UPDATE] %s\n", lastResult_.c_str());
      return false;
    }
    finishWaiting("Installing the update, MIMIC restarts…");
    Serial.println(F("[UPDATE] FLASH pressed: installed, restarting"));
    return true;
  }
  if ((int32_t)(millis() - waitUntilMs_) >= 0) {
    Update.end(false);
    finishWaiting("Not installed: the FLASH button was not pressed. Nothing was changed.");
    Serial.println(F("[UPDATE] FLASH not pressed in time: update dropped"));
  }
  return false;
}

void FirmwareUpdate::finishWaiting(const char *result) {
  waitUntilMs_ = 0;
  buttonDown_ = false;
  lastResult_ = result;
}

uint32_t FirmwareUpdate::secondsLeft() const {
  if (!waiting()) return 0;
  int32_t left = (int32_t)(waitUntilMs_ - millis());
  return left > 0 ? (left + 999) / 1000 : 0;
}

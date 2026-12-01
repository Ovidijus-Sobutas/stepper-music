// Firmware update over Wi-Fi. See FirmwareUpdate.h.
#include "FirmwareUpdate.h"
#include <Updater.h>

static const uint32_t MIN_FIRMWARE_BYTES = 100 * 1024;  // a real update file is ~600 KB
static const char NOT_FIRMWARE_MESSAGE[] = "This is not a firmware file for MIMIC's Wi-Fi board. Nothing was changed.";

static String updaterError() {
  return Update.getError() == UPDATE_ERROR_MAGIC_BYTE ? String(NOT_FIRMWARE_MESSAGE)
                                                      : "Update failed (" + Update.getErrorString() + "). Nothing was changed.";
}

bool FirmwareUpdate::begin(size_t expectedBytes, String &error) {
  if (receiving_ || installed_) {
    error = "An update is already in progress";
    return false;
  }
  uint32_t space = (ESP.getFreeSketchSpace() - 0x1000) & 0xFFFFF000;
  if (expectedBytes > space) {
    error = "The update is too big (" + String(expectedBytes / 1024) + " KB, room for " + String(space / 1024) + " KB)";
    return false;
  }
  Update.runAsync(true);  // the async web server must not wait inside the updater
  // With the exact size, Update.end() only succeeds when every byte arrived. Without it (an
  // older page or script) the size is whatever arrived, which let a broken-off upload count as
  // complete: MIMIC restarted and kept its old firmware (2026-11-26).
  if (!Update.begin(expectedBytes ? expectedBytes : space, U_FLASH)) {
    error = "Update could not start (" + Update.getErrorString() + ")";
    return false;
  }
  expectedBytes_ = expectedBytes;
  receiving_ = true;
  Serial.printf("[UPDATE] receiving %u bytes (room for %u KB)\n", (unsigned)expectedBytes, space / 1024);
  return true;
}

bool FirmwareUpdate::write(const uint8_t *data, size_t length, String &error) {
  if (!receiving_) return false;
  if (Update.write(const_cast<uint8_t *>(data), length) == length) return true;
  error = updaterError();  // e.g. the first bytes are not ESP firmware
  abort();
  return false;
}

// The file is complete: Update.end() checks it and notes it for the bootloader, which copies it
// over the running firmware at the next start.
bool FirmwareUpdate::finish(size_t totalBytes, String &error) {
  if (!receiving_) return false;
  receiving_ = false;
  if (totalBytes < MIN_FIRMWARE_BYTES) {  // too small to be firmware (the updater would say "no data")
    Update.end(false);
    error = NOT_FIRMWARE_MESSAGE;
    return false;
  }
  if (expectedBytes_ && totalBytes != expectedBytes_) {
    Update.end(false);
    error = "The update did not arrive completely (" + String(totalBytes / 1024) + " of " +
            String(expectedBytes_ / 1024) + " KB). Nothing was changed.";
    Serial.printf("[UPDATE] %s\n", error.c_str());
    return false;
  }
  if (!Update.end(expectedBytes_ == 0)) {  // with a known size: all of it must be there
    error = updaterError();
    Serial.printf("[UPDATE] %s\n", error.c_str());
    return false;
  }
  installed_ = true;
  Serial.printf("[UPDATE] %u bytes installed, restarting\n", (unsigned)totalBytes);
  return true;
}

void FirmwareUpdate::abort() {
  if (!receiving_) return;
  receiving_ = false;
  Update.end(false);  // drops the half-written firmware
  Serial.println(F("[UPDATE] upload stopped, firmware unchanged"));
}

bool FirmwareUpdate::poll() {
  if (!installed_) return false;
  installed_ = false;
  return true;
}

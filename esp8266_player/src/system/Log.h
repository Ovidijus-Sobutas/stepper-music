// The ESP8266's log: one tag per module at the start of each line ("[PLAYER] ...", "[WIFI] ...").
//
// Everything printed to Log goes to the USB serial port AND into a small ring buffer in RAM, which
// the web API serves as GET /api/log?from=<n>, so the log can be read over Wi-Fi when there is
// no USB cable (tools/console.ps1 and the tests use it then).
//
// LOGF keeps the format string in flash: on the ESP8266 a plain string literal is copied into
// RAM at start, and RAM is short. Constant lines use Log.println(F("...")) for the same reason.
// Some tools (tools/*.ps1) look for parts of these lines: keep the texts when changing the code.
#pragma once
#include <Arduino.h>

class LogOutput : public Print {
public:
  static const size_t BUFFER_SIZE = 3072;  // bytes of recent log kept for /api/log

  size_t write(uint8_t c) override;
  size_t write(const uint8_t *data, size_t length) override;

  // Total bytes logged since the start: the position of the next byte.
  uint32_t end() const { return written_; }
  // The oldest position still in the buffer.
  uint32_t start() const { return written_ > BUFFER_SIZE ? written_ - BUFFER_SIZE : 0; }
  // Appends the log from position `from` (clamped to what is still kept) to `out`.
  void copySince(uint32_t from, String &out) const;

private:
  char buffer_[BUFFER_SIZE];
  uint32_t written_ = 0;
};

extern LogOutput Log;

#define LOGF(format, ...) Log.printf_P(PSTR(format), ##__VA_ARGS__)

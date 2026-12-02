// USB log with a RAM copy for /api/log. See Log.h.
#include "Log.h"

LogOutput Log;

size_t LogOutput::write(uint8_t c) { return write(&c, 1); }

size_t LogOutput::write(const uint8_t *data, size_t length) {
  Serial.write(data, length);
  for (size_t i = 0; i < length; i++) buffer_[(written_ + i) % BUFFER_SIZE] = (char)data[i];
  written_ += length;
  return length;
}

void LogOutput::copySince(uint32_t from, String &out) const {
  if (from < start()) from = start();
  if (from > written_) from = written_;
  out.reserve(out.length() + (written_ - from));
  for (uint32_t i = from; i < written_; i++) out += buffer_[i % BUFFER_SIZE];
}

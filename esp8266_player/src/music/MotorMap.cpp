// Notes each motor avoids and the motor choice per note. See MotorMap.h.
#include "MotorMap.h"
#include <LittleFS.h>
#include "../system/Log.h"

static const char MOTORS_FILE[] = "/config/motors.txt";

// ---------------------------------------------------------------- text form

int MotorMap::motorIndex(const String &name) {
  for (uint8_t m = 0; m < MOTOR_COUNT; m++)
    if (name.equalsIgnoreCase(MOTOR_NAMES[m])) return m;
  if (name.length() == 1 && name[0] >= '0' && name[0] < '0' + MOTOR_COUNT) return name[0] - '0';
  return -1;
}

// "41,44-45, 62-67" -> bits. Empty text = no notes.
bool MotorMap::parseList(const String &text, uint32_t *bits, String &error) {
  for (uint8_t i = 0; i < 4; i++) bits[i] = 0;
  int start = 0;
  while (start <= (int)text.length()) {
    int comma = text.indexOf(',', start);
    if (comma < 0) comma = text.length();
    String item = text.substring(start, comma);
    item.trim();
    start = comma + 1;
    if (!item.length()) continue;
    int dash = item.indexOf('-');
    String from = dash < 0 ? item : item.substring(0, dash);
    String to = dash < 0 ? item : item.substring(dash + 1);
    from.trim();
    to.trim();
    long low = from.toInt(), high = to.toInt();
    String both = from + to;
    bool digits = from.length() && to.length();
    for (unsigned i = 0; i < both.length(); i++) digits &= isDigit(both[i]) != 0;
    if (!digits || low < 0 || high > 127 || low > high) {
      error = "Notes must be numbers 0-127 or ranges like 44-47: " + item;
      return false;
    }
    for (long n = low; n <= high; n++) bits[n >> 5] |= 1UL << (n & 31);
  }
  return true;
}

// "X=41,44-45;Y=62-67" (also one motor per line). Motors not named get an empty list.
bool MotorMap::parseInto(const String &text, uint32_t (*lists)[4], String &error) const {
  for (uint8_t m = 0; m < MOTOR_COUNT; m++)
    for (uint8_t i = 0; i < 4; i++) lists[m][i] = 0;
  String all = text;
  all.replace('\n', ';');
  int start = 0;
  while (start <= (int)all.length()) {
    int end = all.indexOf(';', start);
    if (end < 0) end = all.length();
    String part = all.substring(start, end);
    part.trim();
    start = end + 1;
    if (!part.length()) continue;
    int equals = part.indexOf('=');
    String key = equals < 0 ? part : part.substring(0, equals);
    key.trim();
    if (key.equalsIgnoreCase("enabled") || key.equalsIgnoreCase("less")) continue;  // read elsewhere
    int motor = motorIndex(key);
    if (motor < 0 || equals < 0) {
      error = "Unknown motor: " + key;
      return false;
    }
    if (!parseList(part.substring(equals + 1), lists[motor], error)) return false;
  }
  return true;
}

// "Y,Z" -> bits
bool MotorMap::parseLess(const String &names, uint8_t &mask, String &error) {
  mask = 0;
  int start = 0;
  while (start <= (int)names.length()) {
    int comma = names.indexOf(',', start);
    if (comma < 0) comma = names.length();
    String name = names.substring(start, comma);
    name.trim();
    start = comma + 1;
    if (!name.length()) continue;
    int motor = motorIndex(name);
    if (motor < 0) {
      error = "Unknown motor: " + name;
      return false;
    }
    mask |= 1 << motor;
  }
  return true;
}

String MotorMap::lessText() const {
  String text;
  for (uint8_t m = 0; m < MOTOR_COUNT; m++) {
    if (!usedLess(m)) continue;
    if (text.length()) text += ',';
    text += MOTOR_NAMES[m];
  }
  return text;
}

bool MotorMap::setLess(const String &names, String &error) {
  uint8_t mask;
  if (!parseLess(names, mask, error)) return false;
  lessMask_ = mask;
  return save();
}

String MotorMap::listText(uint8_t motor) const {
  String text;
  if (motor >= MOTOR_COUNT) return text;
  for (int n = 0; n < 128; n++) {
    if (!avoids(motor, n)) continue;
    int last = n;
    while (last + 1 < 128 && avoids(motor, last + 1)) last++;
    if (text.length()) text += ',';
    text += String(n);
    if (last > n) text += '-' + String(last);
    n = last;
  }
  return text;
}

// ---------------------------------------------------------------- settings

void MotorMap::begin() {
  String error;
  File file = LittleFS.open(MOTORS_FILE, "r");
  if (file) {
    String text = file.readString();
    file.close();
    enabled_ = text.indexOf("enabled=0") < 0;
    int less = text.indexOf("less=");
    if (less >= 0) {
      int end = text.indexOf('\n', less);
      parseLess(text.substring(less + 5, end < 0 ? text.length() : end), lessMask_, error);
    } else {
      parseLess(DEFAULT_MOTOR_LESS, lessMask_, error);  // saved by 0.17.0, before this setting existed
    }
    if (parseInto(text, avoid_, error)) {
      LOGF("[MOTORS] avoid lists loaded%s\n", enabled_ ? "" : " (off)");
      return;
    }
    LOGF("[MOTORS] %s: %s, using the defaults\n", MOTORS_FILE, error.c_str());
  }
  enabled_ = true;
  if (!parseInto(DEFAULT_MOTOR_AVOID, avoid_, error)) LOGF("[MOTORS] defaults: %s\n", error.c_str());
  parseLess(DEFAULT_MOTOR_LESS, lessMask_, error);
}

bool MotorMap::save() const {
  File file = LittleFS.open(MOTORS_FILE, "w");
  if (!file) return false;
  file.printf("enabled=%d\n", enabled_ ? 1 : 0);
  file.printf("less=%s\n", lessText().c_str());
  for (uint8_t m = 0; m < MOTOR_COUNT; m++) file.printf("%s=%s\n", MOTOR_NAMES[m], listText(m).c_str());
  file.close();
  return true;
}

bool MotorMap::setEnabled(bool on) {
  enabled_ = on;
  return save();
}

bool MotorMap::setList(uint8_t motor, const String &text, String &error) {
  if (motor >= MOTOR_COUNT) {
    error = "Unknown motor";
    return false;
  }
  uint32_t bits[4];
  if (!parseList(text, bits, error)) return false;
  memcpy(avoid_[motor], bits, sizeof(bits));
  return save();
}

bool MotorMap::mark(uint8_t motor, uint8_t note, bool avoid) {
  if (motor >= MOTOR_COUNT || note > 127) return false;
  if (avoid) avoid_[motor][note >> 5] |= 1UL << (note & 31);
  else avoid_[motor][note >> 5] &= ~(1UL << (note & 31));
  return save();
}

bool MotorMap::resetToDefaults() {
  String error;
  enabled_ = true;
  parseInto(DEFAULT_MOTOR_AVOID, avoid_, error);
  parseLess(DEFAULT_MOTOR_LESS, lessMask_, error);
  return save();
}

// ---------------------------------------------------------------- playback

void MotorMap::startSong() {
  for (uint8_t m = 0; m < MOTOR_COUNT; m++) busyUntil_[m] = usedMs_[m] = 0;
  moved_ = 0;
}

uint8_t MotorMap::choose(uint8_t songMotor, uint8_t note, uint32_t timeMs, uint16_t) const {
  if (!enabled_ || songMotor >= MOTOR_COUNT) return songMotor;
  // A few ms of overlap are normal (rounding in the converter): still counts as free.
  auto isFree = [&](uint8_t m) { return busyUntil_[m] <= timeMs + 5; };
  if (isFree(songMotor) && !avoids(songMotor, note) && !usedLess(songMotor)) return songMotor;
  // Free motors, best first: clean before rough, normal before "only when needed", least used.
  auto better = [&](uint8_t a, int b) {
    if (b < 0) return true;
    if (avoids(a, note) != avoids(b, note)) return !avoids(a, note);
    if (usedLess(a) != usedLess(b)) return !usedLess(a);
    return usedMs_[a] < usedMs_[b];
  };
  int best = -1;
  for (uint8_t m = 0; m < MOTOR_COUNT; m++)
    if (isFree(m) && better(m, best)) best = m;
  return best >= 0 ? best : songMotor;  // all busy (more notes than motors): as the song has it
}

void MotorMap::commit(uint8_t songMotor, uint8_t motor, uint32_t timeMs, uint16_t durationMs) {
  if (motor >= MOTOR_COUNT) return;
  busyUntil_[motor] = timeMs + durationMs;
  usedMs_[motor] += durationMs;
  if (motor != songMotor) moved_++;
}

// Which motor plays a note: per motor, the notes it should not play on this guitar (they make the
// guitar rattle or shake there), and the choice of a motor for each note while a song plays.
//
// Nothing here is specific to one guitar: the lists come from /config/motors.txt (edited on the
// page, Settings -> Motors), and on a fresh player from DEFAULT_MOTOR_AVOID (MOTOR_AVOID in .env,
// measured with tools/motor_sweep.ps1). Text form of the lists: "X=41,44-45;Y=62-67" (MIDI notes).
//
// While playing, a note keeps the motor the song gave it when that motor is free, plays the note
// cleanly and is not "used only when needed"; otherwise it goes to a free motor that plays it
// cleanly, the normal motors first and among them the least used one (spreads the heat), and if
// there is none, to a free motor anyway. Songs need no re-converting.
#pragma once
#include <Arduino.h>
#include "../config.h"

class MotorMap {
public:
  void begin();  // loads /config/motors.txt, or the defaults

  bool enabled() const { return enabled_; }
  bool avoids(uint8_t motor, uint8_t note) const {
    return motor < MOTOR_COUNT && note < 128 && (avoid_[motor][note >> 5] >> (note & 31)) & 1;
  }
  String listText(uint8_t motor) const;  // e.g. "41,44-45,62-67"
  // "Use only when needed": such a motor gets a note only when every other motor is busy (or
  // avoids the note); e.g. the motors that shake this guitar the most. Default MOTOR_LESS in .env.
  bool usedLess(uint8_t motor) const { return motor < MOTOR_COUNT && (lessMask_ >> motor) & 1; }
  String lessText() const;                         // "Y,Z"
  bool setLess(const String &names, String &error);  // "Y,Z" (empty = none)

  bool setEnabled(bool on);
  bool setList(uint8_t motor, const String &text, String &error);  // "41,44-45" (replaces the list)
  bool mark(uint8_t motor, uint8_t note, bool avoid);              // the note tester's button
  bool resetToDefaults();

  // Song playback: start of a song, then one call per note in time order (times in song ms).
  void startSong();
  uint8_t choose(uint8_t songMotor, uint8_t note, uint32_t timeMs, uint16_t durationMs) const;
  // The note was sent to `motor` (the song had it on songMotor).
  void commit(uint8_t songMotor, uint8_t motor, uint32_t timeMs, uint16_t durationMs);
  uint32_t moved() const { return moved_; }  // notes given to another motor in this song

  static int motorIndex(const String &name);  // "X".."E1" or "0".."4", -1 if unknown

private:
  bool parseInto(const String &text, uint32_t (*lists)[4], String &error) const;
  static bool parseList(const String &text, uint32_t *bits, String &error);
  bool save() const;
  static bool parseLess(const String &names, uint8_t &mask, String &error);

  bool enabled_ = true;
  uint32_t avoid_[MOTOR_COUNT][4] = {};  // 128 bits per motor
  uint8_t lessMask_ = 0;                 // bit per motor: use only when needed
  uint32_t busyUntil_[MOTOR_COUNT] = {};
  uint32_t usedMs_[MOTOR_COUNT] = {};
  uint32_t moved_ = 0;
};

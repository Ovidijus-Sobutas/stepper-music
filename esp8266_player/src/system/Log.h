// Serial (USB) log: one tag per module at the start of each line ("[PLAYER] ...", "[WIFI] ...").
//
// LOGF keeps the format string in flash: on the ESP8266 a plain string literal is copied into
// RAM at start, and RAM is short. Constant lines use Serial.println(F("...")) for the same reason.
// Some tools (tools/*.ps1) look for parts of these lines: keep the texts when changing the code.
#pragma once
#include <Arduino.h>

#define LOGF(format, ...) Serial.printf_P(PSTR(format), ##__VA_ARGS__)

// The guitar light. See Light.h.
#include "Light.h"
#include <LittleFS.h>

static const char LIGHT_FILE[] = "/config/light.txt";

// File format: an "on=1" line (other lines, like an old "brightness=", are ignored).
void Light::begin() {
  File file = LittleFS.open(LIGHT_FILE, "r");
  if (file) {
    while (file.available()) {
      String line = file.readStringUntil('\n');
      if (line.startsWith("on=")) on_ = line.substring(3).toInt() != 0;
    }
    file.close();
  }
  Serial.printf("[LIGHT] %s\n", on_ ? "on" : "off");
}

void Light::save() {
  LittleFS.mkdir("/config");
  File file = LittleFS.open(LIGHT_FILE, "w");
  if (!file) return;
  file.printf("on=%d\n", on_ ? 1 : 0);
  file.close();
}

void Light::setOn(bool on) {
  on_ = on;
  save();
  unsent_ = true;
  Serial.printf("[LIGHT] %s\n", on_ ? "on" : "off");
}

// One LIGHT frame when something is unsent. The link carries one request at a time: if it is
// busy (a song is streaming), the frame simply goes out on a later loop.
void Light::poll() {
  if (gt_.bootCount() != seenBoots_) {  // the GT2560 restarted: send the setting again
    seenBoots_ = gt_.bootCount();
    unsent_ = true;
  }
  if (requestSeq_ >= 0) {
    if (!gt_.finished(requestSeq_)) return;
    if (!gt_.succeeded(requestSeq_)) unsent_ = true;  // try again
    requestSeq_ = -1;
  }
  if (!unsent_ || !gt_.connected()) return;
  char args[4];
  snprintf(args, sizeof(args), "%u", level());
  requestSeq_ = gt_.send("LIGHT", args);
  if (requestSeq_ >= 0) unsent_ = false;
}

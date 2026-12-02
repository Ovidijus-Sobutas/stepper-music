// Line-based test console on the USB serial port (USB_BAUD), or over Wi-Fi with POST
// /api/console?cmd=<line> (the answer goes to the log: GET /api/log). Type "help" for the commands.
// Commands go through the same Queue / Player / WifiManager calls as the web page; "cfg", "ver",
// "stat", "ping", "corrupt", "hb" and "raw" talk to the GT2560 link directly.
#pragma once
#include <Arduino.h>
#include "../gt2560/Gt2560Link.h"
#include "../music/Player.h"
#include "../wifi/WifiManager.h"
#include "../music/Queue.h"
#include "Light.h"

class Console {
public:
  Console(Gt2560Link &gt, Player &player, WifiManager &wifi, Queue &queue, Light &light)
      : gt_(gt), player_(player), wifi_(wifi), queue_(queue), light_(light) {}
  void poll();  // call every loop
  // A command line from the web API; it runs from poll(), like a line typed on USB.
  // Returns false while the previous one has not run yet.
  bool queueLine(const char *line);

private:
  void readLine();
  void restartWhenDue();
  void run(char *line);
  bool runMusicCommand(const char *command, char *arg);
  bool runSystemCommand(const char *command, char *arg);
  bool runLinkCommand(const char *command, char *arg);
  void runPlaylistCommand(const char *arg);
  void runTestCommand(char *arg);
  void runCfgCommand(const char *arg);
  void runWifiCommand(const char *arg);
  void printHelp();

  Gt2560Link &gt_;
  Player &player_;
  WifiManager &wifi_;
  Queue &queue_;
  Light &light_;
  char lineBuffer_[96];
  uint8_t lineLength_ = 0;
  char queuedLine_[96] = "";  // from queueLine(), run by the next poll()
  uint32_t restartAtMs_ = 0;  // 0 = no restart planned
  bool factoryResetPending_ = false;
};

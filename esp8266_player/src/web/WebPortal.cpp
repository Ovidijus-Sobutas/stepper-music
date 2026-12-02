// Web server: page files, Wi-Fi setup and the API. See WebPortal.h.
#include "WebPortal.h"
#include <ESP8266WiFi.h>
#include <ESPAsyncTCP.h>
#include <ESPAsyncWebServer.h>
#include <LittleFS.h>
#include "../config.h"
#include "../system/Log.h"
#include "WebAssets.h"

static AsyncWebServer server(80);

static const uint32_t WIFI_CHANGE_DELAY_MS = 300;  // lets the answer leave before the radio changes
static const uint32_t RESTART_DELAY_MS = 1000;     // lets the answer and the STOP to the GT2560 go out
static const char SONG_IS_PLAYING_MESSAGE[] = "That song is playing. Stop it first.";
static const char COMMAND_HEADER[] = "X-MIMIC";    // added by MIMIC's own page to every POST
static const char REFUSED_MESSAGE[] = "Refused: MIMIC only takes commands from its own page.";

static String jsonEscape(const String &text) {
  String out;
  out.reserve(text.length() + 4);
  for (char c : text) {
    if (c == '"' || c == '\\') {
      out += '\\';
      out += c;
    } else if ((uint8_t)c < 0x20) {
      char escaped[8];
      snprintf(escaped, sizeof(escaped), "\\u%04x", c);
      out += escaped;
    } else {
      out += c;
    }
  }
  return out;
}

static String jsonBool(bool value) { return value ? "true" : "false"; }

// 200 with an empty or informative text, or 409 with the error text shown by the page.
static void reply(AsyncWebServerRequest *request, bool ok, const String &message) {
  request->send(ok ? 200 : 409, "text/plain", message);
}

// "a\nb\n" -> {"a", "b"}, each line trimmed, empty lines dropped.
static std::vector<String> splitLines(const String &text) {
  std::vector<String> lines;
  int start = 0;
  while (start < (int)text.length()) {
    int end = text.indexOf('\n', start);
    if (end < 0) end = text.length();
    String line = text.substring(start, end);
    line.trim();
    if (line.length()) lines.push_back(line);
    start = end + 1;
  }
  return lines;
}

// "0".."4" -> motor index, "all" -> -1, anything else -> -2.
static int parseMotorArg(const String &arg) {
  if (arg == "all") return -1;
  if (arg.length() == 1 && arg[0] >= '0' && arg[0] <= '4') return arg[0] - '0';
  return -2;
}

static Queue::Repeat parseRepeat(const String &value) {
  return value == "all" ? Queue::Repeat::ALL : value == "one" ? Queue::Repeat::ONE : Queue::Repeat::OFF;
}

// ---------------------------------------------------------------- who may send commands

// The API answers MIMIC's own page only (2026-10-21):
// - The name the browser asked for must be one of MIMIC's own names or addresses, so a website
//   that points its own name at MIMIC's IP ("DNS rebinding") is refused.
// - Every POST must carry the header X-MIMIC, which MIMIC's page adds. A browser sends a custom
//   header to another site only after asking that site first (CORS preflight), which MIMIC never
//   allows: so websites can't send commands through a visitor's browser.
// The page files themselves are not checked (they change nothing), so the captive portal's
// redirects keep working.
static bool isApiPath(const String &url) {
  return url.startsWith("/api/") || url == "/status" || url == "/scan" || url == "/save" || url == "/forget";
}

bool WebPortal::isOwnHost(AsyncWebServerRequest *request) const {
  String host = request->host();
  int colon = host.indexOf(':');
  if (colon >= 0) host.remove(colon);
  if (!host.length()) return true;  // browsers always send it; only simple tools leave it out
  // mDNS name, the bare name and the names home routers give it in their own DNS
  static const char *const NAMES[] = {MDNS_NAME,         MDNS_NAME ".local",       MDNS_NAME ".lan",
                                      MDNS_NAME ".home", MDNS_NAME ".home.arpa",   MDNS_NAME ".localdomain",
                                      MDNS_NAME ".fritz.box"};
  for (const char *name : NAMES) {
    if (host.equalsIgnoreCase(name)) return true;
  }
  return host == wifi_.ip() || host == WiFi.softAPIP().toString();
}

bool WebPortal::isTrusted(AsyncWebServerRequest *request) const {
  if (isApiPath(request->url()) && !isOwnHost(request)) return false;
  if (request->method() == HTTP_POST && !request->hasHeader(COMMAND_HEADER)) return false;
  return true;
}

// ---------------------------------------------------------------- routes

void WebPortal::begin() {
  // Checked before every handler. Uploads are checked again in their chunk handlers, which run
  // while the body arrives.
  server.addMiddleware([this](AsyncWebServerRequest *r, ArMiddlewareNext next) {
    if (!isTrusted(r)) {
      LOGF("[WEB] refused %s %s (host %s)\n", r->methodToString(), r->url().c_str(), r->host().c_str());
      r->send(403, "text/plain", REFUSED_MESSAGE);
      return;
    }
    // While a firmware update arrives, everything else gets a tiny "busy": with ~12 KB of free
    // memory, the page's status polls next to the upload are a likely cause of the restarts
    // without the new firmware (2026-11-26).
    if (update_.receiving() && !r->url().startsWith("/api/update")) {
      r->send(503, "text/plain", "Updating");
      return;
    }
    next();
  });
  registerPageRoutes();
  registerStatusRoutes();
  registerWifiRoutes();
  registerSystemRoutes();
  registerPlaybackRoutes();
  registerQueueRoutes();
  registerSoundRoutes();
  registerMotorRoutes();
  registerSongRoutes();
  server.onNotFound([this](AsyncWebServerRequest *r) { handleNotFound(r); });
  server.begin();
}

// The page files (web/ folder, gzipped into the firmware).
void WebPortal::registerPageRoutes() {
  for (size_t i = 0; i < WEB_ASSET_COUNT; i++) {
    const WebAsset *asset = &WEB_ASSETS[i];
    server.on(asset->path, HTTP_GET, [this, asset](AsyncWebServerRequest *r) { sendAsset(r, *asset); });
  }
}

void WebPortal::registerStatusRoutes() {
  server.on("/status", HTTP_GET, [this](AsyncWebServerRequest *r) { handleStatus(r); });
  server.on("/api/songs", HTTP_GET, [this](AsyncWebServerRequest *r) { handleSongs(r); });
  server.on("/api/sound", HTTP_GET, [this](AsyncWebServerRequest *r) { handleSound(r); });
  server.on("/scan", HTTP_GET, [this](AsyncWebServerRequest *r) { handleScan(r); });
  server.on("/api/info", HTTP_GET, [this](AsyncWebServerRequest *r) { handleInfo(r); });
  server.on("/api/playlists", HTTP_GET, [this](AsyncWebServerRequest *r) { handlePlaylists(r); });
}

// Answered at once, carried out in the main loop (switching networks waits and drops the answer).
void WebPortal::registerWifiRoutes() {
  server.on("/save", HTTP_POST, [this](AsyncWebServerRequest *r) {
    String ssid = r->arg("ssid"), password = r->arg("pass");
    ssid.trim();
    if (!ssid.length() || ssid.length() > 32 || password.length() > 64) {
      r->send(400, "text/plain", "Network name must be 1-32 characters, password at most 64.");
      return;
    }
    newSsid_ = ssid;
    newPassword_ = password;
    saveWifiPending_ = true;
    wifiChangeAtMs_ = millis() + WIFI_CHANGE_DELAY_MS;
    r->send(200, "text/plain", "Saved. Connecting to " + ssid + "… watch this page.");
  });
  server.on("/forget", HTTP_POST, [this](AsyncWebServerRequest *r) {
    forgetWifiPending_ = true;
    wifiChangeAtMs_ = millis() + WIFI_CHANGE_DELAY_MS;
    r->send(200, "text/plain", "All networks forgotten. Join the hotspot " + String(wifi_.apName()) + " to set up again.");
  });
  server.on("/api/wifi-remove", HTTP_POST, [this](AsyncWebServerRequest *r) {
    ssidToRemove_ = r->arg("ssid");
    bool known = false;
    for (uint8_t i = 0; i < wifi_.networkCount(); i++) known |= ssidToRemove_ == wifi_.networkName(i);
    if (!known) {
      ssidToRemove_ = "";
      reply(r, false, "No such saved network");
      return;
    }
    wifiChangeAtMs_ = millis() + WIFI_CHANGE_DELAY_MS;
    reply(r, true, "Removed " + ssidToRemove_);
  });
}

void WebPortal::registerSystemRoutes() {
  // Guitar light: on=0|1 (saved; the GT2560 gets it via Light::poll).
  server.on("/api/light", HTTP_POST, [this](AsyncWebServerRequest *r) {
    if (r->hasArg("on")) light_.setOn(r->arg("on") == "1");
    reply(r, true, "");
  });
  // Firmware update over Wi-Fi (the ESP only; the GT2560 is updated over USB): a multipart
  // upload of the .bin made by tools/build_update.ps1.
  server.on(
      "/api/update", HTTP_POST, [this](AsyncWebServerRequest *r) { handleUpdateDone(r); },
      [this](AsyncWebServerRequest *r, const String &fileName, size_t index, uint8_t *data, size_t length,
             bool final) { handleUpdateChunk(r, fileName, index, data, length, final); });
  // The log over Wi-Fi (for tools/console.ps1 and the tests when there is no USB cable).
  // A "from" past the end means the ESP restarted since: the whole kept log is sent.
  server.on("/api/log", HTTP_GET, [](AsyncWebServerRequest *r) {
    uint32_t from = r->hasArg("from") ? strtoul(r->arg("from").c_str(), nullptr, 10) : 0;
    if (from > Log.end()) from = 0;
    String text;
    Log.copySince(from, text);
    AsyncWebServerResponse *response = r->beginResponse(200, "text/plain; charset=utf-8", text);
    response->addHeader("X-Log-Next", String(Log.end()));
    response->addHeader("X-Log-Start", String(Log.start()));
    response->addHeader("Cache-Control", "no-store");
    r->send(response);
  });
  server.on("/api/console", HTTP_POST, [this](AsyncWebServerRequest *r) {
    String line = r->arg("cmd");
    line.trim();
    if (line.isEmpty()) {
      reply(r, false, "No command.");
      return;
    }
    if (!console_.queueLine(line.c_str())) {
      reply(r, false, "Busy: the previous command has not run yet.");
      return;
    }
    reply(r, true, "OK");
  });
  server.on("/api/restart", HTTP_POST, [this](AsyncWebServerRequest *r) {
    queue_.stop();
    restartAtMs_ = millis() + RESTART_DELAY_MS;
    reply(r, true, "Restarting… the page reconnects by itself.");
  });
  server.on("/api/factory-reset", HTTP_POST, [this](AsyncWebServerRequest *r) {
    if (r->arg("confirm") != "RESET") {
      reply(r, false, "Not confirmed");
      return;
    }
    queue_.stop();
    factoryResetPending_ = true;
    restartAtMs_ = millis() + RESTART_DELAY_MS;
    reply(r, true, String("Erasing everything and restarting. Join the hotspot ") + wifi_.apName() + " to set up again.");
  });
}

void WebPortal::registerPlaybackRoutes() {
  server.on("/api/play", HTTP_POST, [this](AsyncWebServerRequest *r) {
    bool ok = queue_.playSong(r->arg("song").c_str());  // switches songs if one is already playing
    reply(r, ok, ok ? "" : "Unknown song");
  });
  server.on("/api/seek", HTTP_POST, [this](AsyncWebServerRequest *r) {
    long ms = r->arg("ms").toInt();
    bool ok = ms >= 0 && player_.seek((uint32_t)ms);  // restarts the playing song at that point
    reply(r, ok, ok ? "" : "Nothing playing, or past the end");
  });
  server.on("/api/pause", HTTP_POST, [this](AsyncWebServerRequest *r) { player_.pause(); reply(r, true, ""); });
  server.on("/api/resume", HTTP_POST, [this](AsyncWebServerRequest *r) { player_.resume(); reply(r, true, ""); });
  server.on("/api/stop", HTTP_POST, [this](AsyncWebServerRequest *r) { queue_.stop(); reply(r, true, ""); });
  server.on("/api/next", HTTP_POST, [this](AsyncWebServerRequest *r) { queue_.next(); reply(r, true, ""); });
  server.on("/api/prev", HTTP_POST, [this](AsyncWebServerRequest *r) { queue_.prev(); reply(r, true, ""); });
  server.on("/api/level", HTTP_POST, [this](AsyncWebServerRequest *r) {
    int level = r->arg("value").toInt();
    if (level < 1 || level > MAX_LEVEL) {
      reply(r, false, "Level must be 1-" + String(MAX_LEVEL));
      return;
    }
    player_.setLevel((uint8_t)level);
    reply(r, true, "");
  });
  server.on("/api/test", HTTP_POST, [this](AsyncWebServerRequest *r) {
    int motor = parseMotorArg(r->arg("motor"));
    if (motor == -2) {
      reply(r, false, "Motor must be 0-4 or all");
      return;
    }
    if (motor == -1 && r->arg("together") == "1") motor = Player::ALL_MOTORS_TOGETHER;  // all at once
    // Optional note (MIDI 0-127, default middle C) and length in ms (default 1 s): the note
    // tester on the page. The GT2560 cuts tones longer than its TEST_TONE_MAX_MS.
    long note = r->hasArg("note") ? r->arg("note").toInt() : 60;
    long ms = r->hasArg("ms") ? r->arg("ms").toInt() : 1000;
    if (note < 0 || note > 127 || ms < 100 || ms > 10000) {
      reply(r, false, "Note must be 0-127 and length 100-10000 ms");
      return;
    }
    player_.startMotorTest(motor, (uint8_t)note, (uint16_t)ms);  // stops a playing song first
    reply(r, true, "");
  });
}

void WebPortal::registerQueueRoutes() {
  server.on("/api/queue", HTTP_POST, [this](AsyncWebServerRequest *r) {
    bool shuffle = r->arg("shuffle") == "1";
    String error;
    bool ok;
    if (r->arg("source") == "playlist") {
      ok = queue_.playPlaylist(r->arg("name").c_str(), shuffle, error);
    } else {
      ok = queue_.playAll(shuffle);
      if (!ok) error = "No songs";
    }
    reply(r, ok, ok ? "" : error);
  });
  server.on("/api/queue-settings", HTTP_POST, [this](AsyncWebServerRequest *r) {
    if (r->hasArg("repeat")) queue_.setRepeat(parseRepeat(r->arg("repeat")));
    if (r->hasArg("rest")) queue_.setRestSeconds((uint8_t)constrain(r->arg("rest").toInt(), 0L, 60L));
    reply(r, true, "");
  });
  server.on("/api/playlist", HTTP_POST, [this](AsyncWebServerRequest *r) {
    std::vector<String> songs = splitLines(r->arg("songs"));
    String name = r->arg("name"), error;
    name.trim();
    bool ok = queue_.savePlaylist(name.c_str(), songs, error);
    reply(r, ok, ok ? "" : error);
  });
  server.on("/api/playlist-delete", HTTP_POST, [this](AsyncWebServerRequest *r) {
    String error;
    bool ok = queue_.deletePlaylist(r->arg("name").c_str(), error);
    reply(r, ok, ok ? "" : error);
  });
}

// Notes each motor avoids (MotorMap).
// GET: {"enabled":true,"motors":[{"name":"X","avoid":"41,44-45","less":false},..]}
// POST /api/motors?enabled=0|1&X=41,44-45&Y=...&less=Y,Z (each optional; "defaults=1" restores the defaults)
// POST /api/motors-mark?motor=X&note=64&avoid=0|1 (the note tester's button)
void WebPortal::registerMotorRoutes() {
  server.on("/api/motors", HTTP_GET, [this](AsyncWebServerRequest *r) {
    MotorMap &motors = player_.motors();
    String j = "{\"enabled\":" + jsonBool(motors.enabled()) + ",\"motors\":[";
    for (uint8_t m = 0; m < MOTOR_COUNT; m++) {
      if (m) j += ',';
      j += "{\"name\":\"" + String(MOTOR_NAMES[m]) + "\",\"avoid\":\"" + motors.listText(m) +
           "\",\"less\":" + jsonBool(motors.usedLess(m)) + "}";
    }
    j += "]}";
    r->send(200, "application/json", j);
  });
  server.on("/api/motors", HTTP_POST, [this](AsyncWebServerRequest *r) {
    MotorMap &motors = player_.motors();
    String error;
    if (r->hasArg("defaults")) {
      reply(r, motors.resetToDefaults(), "");
      return;
    }
    for (uint8_t m = 0; m < MOTOR_COUNT; m++) {
      if (!r->hasArg(MOTOR_NAMES[m])) continue;
      if (!motors.setList(m, r->arg(MOTOR_NAMES[m]), error)) {
        reply(r, false, String(MOTOR_NAMES[m]) + ": " + error);
        return;
      }
    }
    if (r->hasArg("less") && !motors.setLess(r->arg("less"), error)) {
      reply(r, false, error);
      return;
    }
    if (r->hasArg("enabled")) motors.setEnabled(r->arg("enabled") == "1");
    reply(r, true, "");
  });
  server.on("/api/motors-mark", HTTP_POST, [this](AsyncWebServerRequest *r) {
    int motor = MotorMap::motorIndex(r->arg("motor"));
    long note = r->arg("note").toInt();
    bool ok = motor >= 0 && r->hasArg("note") && note >= 0 && note <= 127 &&
              player_.motors().mark(motor, (uint8_t)note, r->arg("avoid") != "0");
    reply(r, ok, ok ? "" : "motor= and note= (0-127) expected");
  });
}

void WebPortal::registerSoundRoutes() {
  server.on("/api/sound", HTTP_POST, [this](AsyncWebServerRequest *r) {
    String error;
    if (r->hasArg("style")) {
      bool ok = sound_.applyStyle(r->arg("style").c_str());
      reply(r, ok, ok ? "" : "Unknown style");
    } else if (r->hasArg("key")) {
      bool ok = sound_.set(r->arg("key").c_str(), r->arg("value").toInt(), error);
      reply(r, ok, ok ? "" : error);
    } else {
      reply(r, false, "style= or key=&value= expected");
    }
  });
}

void WebPortal::registerSongRoutes() {
  server.on(
      "/api/upload", HTTP_POST, [this](AsyncWebServerRequest *r) { handleUploadDone(r); },
      [this](AsyncWebServerRequest *r, const String &fileName, size_t index, uint8_t *data, size_t length,
             bool final) { handleUploadChunk(r, fileName, index, data, length, final); });
  server.on("/api/delete", HTTP_POST, [this](AsyncWebServerRequest *r) {
    String song = r->arg("song"), error;
    if (player_.isCurrent(song.c_str())) {
      reply(r, false, SONG_IS_PLAYING_MESSAGE);
      return;
    }
    bool ok = library_.remove(song.c_str(), error);
    reply(r, ok, ok ? "" : error);
  });
  server.on("/api/rename", HTTP_POST, [this](AsyncWebServerRequest *r) {
    String song = r->arg("song"), newName = r->arg("to"), error;
    newName.trim();
    if (player_.isCurrent(song.c_str())) {
      reply(r, false, SONG_IS_PLAYING_MESSAGE);
      return;
    }
    bool ok = library_.rename(song.c_str(), newName.c_str(), error);
    if (ok) queue_.renameSongInPlaylists(song.c_str(), newName.c_str());
    reply(r, ok, ok ? "" : error);
  });
  server.on("/api/demos", HTTP_POST, [this](AsyncWebServerRequest *r) {
    if (player_.playingSong()) {
      reply(r, false, "Stop the music first.");
      return;
    }
    if (restoreDemosPending_) {
      reply(r, false, "Already restoring");
      return;
    }
    // Writing the built-in songs takes seconds, so it happens in the main loop and the answer goes out now.
    // (The async server answers 501 by itself if a handler returns without replying.)
    restoreDemosPending_ = true;
    reply(r, true, "Restoring the built-in songs…");
  });
}

// ---------------------------------------------------------------- deferred work (main loop)

void WebPortal::poll() {
  if (update_.poll()) {  // a firmware update was installed: restart into it
    queue_.stop();
    restartAtMs_ = millis() + RESTART_DELAY_MS;
  }
  startRequestedScan();
  applyPendingWifiChange();
  restartWhenDue();
  restoreDemosIfRequested();
}

void WebPortal::startRequestedScan() {
  if (!scanRequested_) return;
  scanRequested_ = false;
  if (WiFi.scanComplete() != WIFI_SCAN_RUNNING) WiFi.scanNetworks(true);  // async: results picked up by /scan
}

void WebPortal::applyPendingWifiChange() {
  if (!saveWifiPending_ && !forgetWifiPending_ && !ssidToRemove_.length()) return;
  if ((int32_t)(millis() - wifiChangeAtMs_) < 0) return;
  if (saveWifiPending_) wifi_.saveCredentials(newSsid_.c_str(), newPassword_.c_str());
  else if (forgetWifiPending_) wifi_.forget();
  else wifi_.removeNetwork(ssidToRemove_.c_str());
  saveWifiPending_ = forgetWifiPending_ = false;
  ssidToRemove_ = "";
}

void WebPortal::restartWhenDue() {
  if (!restartAtMs_ || (int32_t)(millis() - restartAtMs_) < 0) return;
  if (factoryResetPending_) {
    // Songs, playlists, Wi-Fi networks and settings. The demo songs come back at the next start.
    Log.println(F("[WEB] factory reset: erasing the file system"));
    LittleFS.format();
  }
  Log.println(F("[WEB] restarting"));
  Serial.flush();
  ESP.restart();
}

void WebPortal::restoreDemosIfRequested() {
  if (!restoreDemosPending_) return;
  restoreDemosPending_ = false;
  int restored = library_.installDemos(true);
  LOGF("[WEB] %d demo songs restored\n", restored);
}

// ---------------------------------------------------------------- GET handlers (JSON)

void WebPortal::sendAsset(AsyncWebServerRequest *request, const WebAsset &asset) {
  AsyncWebServerResponse *response = request->beginResponse(200, asset.type, asset.data, asset.size);
  response->addHeader("Content-Encoding", "gzip");
  response->addHeader("Cache-Control", "no-cache");  // check for a newer copy after a firmware update
  request->send(response);
}

// Polled by the page about once a second.
void WebPortal::handleStatus(AsyncWebServerRequest *request) {
  bool playing = player_.playingSong();
  const char *mode = playing ? "song" : player_.testing() ? "test" : "idle";
  String j;
  j.reserve(400);
  j = "{\"mode\":\"";
  j += mode;
  j += "\",\"song\":\"" + jsonEscape(playing ? player_.songName() : "");
  j += "\",\"paused\":" + jsonBool(player_.paused());
  j += ",\"t\":" + String(player_.positionMs());
  j += ",\"moved\":" + String(playing ? player_.motors().moved() : 0);  // notes given to another motor
  j += ",\"len\":" + String(playing ? player_.lengthMs() : 0);
  j += ",\"level\":" + String(player_.level());
  j += ",\"style\":\"" + String(sound_.styleName()) + "\"";
  j += ",\"motor\":" + String(player_.testMotor());
  j += ",\"queue\":{\"active\":" + jsonBool(queue_.active());
  j += ",\"source\":\"" + jsonEscape(queue_.source()) + "\",\"pos\":" + String(queue_.position());
  j += ",\"size\":" + String(queue_.size()) + ",\"shuffle\":" + jsonBool(queue_.shuffled());
  j += ",\"repeat\":\"" + String(Queue::repeatName(queue_.repeat())) + "\",\"rest\":" + String(queue_.restSeconds());
  j += ",\"next\":\"" + jsonEscape(queue_.upcoming()) + "\",\"wait\":" + String(queue_.restLeftMs()) + "}";
  j += ",\"msg\":\"" + jsonEscape(player_.lastMessage());
  j += "\",\"wifi\":\"" + String(wifi_.stateName());
  j += "\",\"ssid\":\"" + jsonEscape(wifi_.ssid());
  j += "\",\"ip\":\"" + wifi_.ip();
  j += "\",\"rssi\":" + String(wifi_.rssi());
  j += ",\"ap\":\"" + String(wifi_.apActive() ? wifi_.apName() : "");
  j += "\",\"gt\":" + jsonBool(gt_.connected());
  j += ",\"gtver\":\"" + String(gt_.gtVersion()) + "\"";
  j += ",\"heap\":" + String(ESP.getFreeHeap());
  j += ",\"block\":" + String(ESP.getMaxFreeBlockSize());
  j += ",\"up\":" + String(millis() / 1000);
  j += ",\"light\":{\"on\":" + jsonBool(light_.on()) + "},\"host\":\"" MDNS_NAME ".local\"";
  // Temperatures from the GT2560's thermistor inputs in °C (T0, T1, bed); null = no sensor
  j += ",\"temps\":[";
  for (uint8_t i = 0; i < Gt2560Link::TEMPERATURE_COUNT; i++) {
    int16_t tenths = gt_.connected() ? gt_.temperatureTenths(i) : Gt2560Link::NO_TEMPERATURE;
    if (i) j += ",";
    j += tenths == Gt2560Link::NO_TEMPERATURE ? String("null") : String(tenths / 10.0f, 1);
  }
  j += "]}";
  request->send(200, "application/json", j);
}

void WebPortal::handleSongs(AsyncWebServerRequest *request) {
  String j = "{\"songs\":[";
  for (size_t i = 0; i < library_.count(); i++) {
    const SongInfo &song = library_.at(i);
    if (i) j += ',';
    j += "{\"name\":\"" + jsonEscape(song.name) + "\",\"notes\":" + String(song.notes) +
         ",\"len\":" + String(song.lengthMs) + ",\"bytes\":" + String(song.bytes) + "}";
  }
  j += "],\"used\":" + String(library_.usedBytes()) + ",\"total\":" + String(library_.totalBytes()) + "}";
  request->send(200, "application/json", j);
}

void WebPortal::handleSound(AsyncWebServerRequest *request) {
  const SoundSettings &s = sound_.settings();
  String j;
  j.reserve(1400);
  j = "{\"style\":\"" + String(sound_.styleId()) + "\",\"s\":{";
  j += "\"mode\":" + String(s.mode) + ",\"group\":" + String(s.group) + ",\"oct\":" + String(s.octave);
  j += ",\"level\":" + String(s.level) + ",\"spacing\":" + String(s.stepSpacingUs) + ",\"ramp\":" + String(s.rampPeriods);
  j += ",\"maxfs\":" + String(s.maxFullSteps) + ",\"release\":" + String(s.releaseMs);
  j += ",\"accel\":" + String(s.startRampMs) + ",\"micro\":" + String(s.microsteps);
  j += "},\"styles\":[";
  size_t styleCount;
  const SoundStyle *styles = Sound::styles(styleCount);
  for (size_t i = 0; i < styleCount; i++) {
    if (i) j += ',';
    j += "{\"id\":\"" + String(styles[i].id) + "\",\"name\":\"" + jsonEscape(styles[i].name) + "\",\"desc\":\"" +
         jsonEscape(styles[i].description) + "\"}";
  }
  j += "]}";
  request->send(200, "application/json", j);
}

void WebPortal::handlePlaylists(AsyncWebServerRequest *request) {
  String j = "{\"playlists\":[";
  bool first = true;
  for (const Queue::Playlist &playlist : queue_.playlists()) {
    if (!first) j += ',';
    first = false;
    j += "{\"name\":\"" + jsonEscape(playlist.name) + "\",\"songs\":[";
    for (size_t i = 0; i < playlist.songs.size(); i++) {
      if (i) j += ',';
      j += "\"" + jsonEscape(playlist.songs[i]) + "\"";
    }
    j += "]}";
  }
  j += "]}";
  request->send(200, "application/json", j);
}

// Settings page: saved networks and system information.
void WebPortal::handleInfo(AsyncWebServerRequest *request) {
  String j = "{\"networks\":[";
  for (uint8_t i = 0; i < wifi_.networkCount(); i++) {
    if (i) j += ',';
    bool current = wifi_.state() == WifiState::CONNECTED && !strcmp(wifi_.networkName(i), wifi_.ssid());
    j += "{\"ssid\":\"" + jsonEscape(wifi_.networkName(i)) + "\",\"current\":" + jsonBool(current) + "}";
  }
  j += "],\"maxNetworks\":" + String(WifiManager::MAX_NETWORKS);
  j += ",\"fw\":\"" FW_VERSION "\",\"gt\":" + jsonBool(gt_.connected());
  j += ",\"gtver\":\"" + String(gt_.gtVersion()) + "\",\"up\":" + String(millis() / 1000);
  j += ",\"heap\":" + String(ESP.getFreeHeap()) + ",\"block\":" + String(ESP.getMaxFreeBlockSize());
  j += ",\"used\":" + String(library_.usedBytes()) + ",\"total\":" + String(library_.totalBytes());
  j += ",\"songs\":" + String(library_.count()) + ",\"playlists\":" + String(queue_.playlistCount());
  // resetInfo: details of the last restart (exception cause and address after a crash)
  j += ",\"reset\":\"" + jsonEscape(ESP.getResetReason()) + "\",\"resetInfo\":\"" + jsonEscape(ESP.getResetInfo());
  j += "\",\"ap\":\"" + String(wifi_.apName());
  j += "\",\"host\":\"" MDNS_NAME ".local\",\"core\":\"" + jsonEscape(ESP.getCoreVersion()) + "\"}";
  request->send(200, "application/json", j);
}

// The scan runs in the background: the page asks again until it gets the list.
void WebPortal::handleScan(AsyncWebServerRequest *request) {
  int found = WiFi.scanComplete();
  if (found == WIFI_SCAN_RUNNING || found < 0) {
    if (found != WIFI_SCAN_RUNNING) scanRequested_ = true;  // no results yet: poll() starts a scan
    request->send(200, "application/json", "{\"scanning\":true}");
    return;
  }
  String j = "{\"networks\":[";
  int shown = 0;
  for (int i = 0; i < found; i++) {
    String ssid = WiFi.SSID(i);
    if (!ssid.length()) continue;
    bool duplicate = false;  // one entry per network name (mesh routers repeat it)
    for (int k = 0; k < i; k++)
      if (WiFi.SSID(k) == ssid) duplicate = true;
    if (duplicate) continue;
    if (shown++) j += ',';
    j += "{\"ssid\":\"" + jsonEscape(ssid) + "\",\"rssi\":" + String(WiFi.RSSI(i)) +
         ",\"open\":" + jsonBool(WiFi.encryptionType(i) == ENC_TYPE_NONE) + "}";
  }
  j += "]}";
  WiFi.scanDelete();  // the next request scans again
  request->send(200, "application/json", j);
}

// ---------------------------------------------------------------- upload

// Called for every chunk of an uploaded file. One upload at a time; the song only appears once
// the whole file has arrived and checked out (SongLibrary).
void WebPortal::handleUploadChunk(AsyncWebServerRequest *request, const String &fileName, size_t index,
                                  uint8_t *data, size_t length, bool final) {
  if (index == 0) {
    if (!isTrusted(request)) return;  // never stored; the middleware answers 403
    if (uploadOwner_ && uploadOwner_ != request) return;  // busy: handleUploadDone answers with an error
    uploadOwner_ = request;
    uploadOk_ = false;
    uploadError_ = "";
    request->onDisconnect([this, request] {
      if (uploadOwner_ == request) {
        library_.abortUpload();
        uploadOwner_ = nullptr;
      }
    });
    char name[SongLibrary::MAX_NAME + 1];
    String wanted = request->arg("name");
    SongLibrary::cleanName(wanted.length() ? wanted.c_str() : fileName.c_str(), name, sizeof(name));
    if (player_.isCurrent(name)) {
      uploadError_ = SONG_IS_PLAYING_MESSAGE;
      return;
    }
    if (!library_.beginUpload(name, uploadError_)) return;
  }
  if (request != uploadOwner_ || uploadError_.length()) return;
  if (length) library_.writeUpload(data, length);
  if (final) uploadOk_ = library_.endUpload(uploadError_);
}

// Called once the whole request has arrived (after the last chunk).
void WebPortal::handleUploadDone(AsyncWebServerRequest *request) {
  if (request != uploadOwner_) {
    reply(request, false, "Another upload is in progress, try again in a moment");
    return;
  }
  uploadOwner_ = nullptr;
  reply(request, uploadOk_, uploadOk_ ? "" : uploadError_);
}

// ---------------------------------------------------------------- firmware update

// Called for every chunk of an uploaded firmware file (see system/FirmwareUpdate.h). The file is
// written next to the running firmware and installed once it arrived complete and checked out;
// then MIMIC restarts (poll). A broken upload or a wrong file changes nothing.
void WebPortal::handleUpdateChunk(AsyncWebServerRequest *request, const String &fileName, size_t index,
                                  uint8_t *data, size_t length, bool final) {
  if (index == 0) {
    if (!isTrusted(request)) return;  // never written; the middleware answers 403
    if (updateOwner_ && updateOwner_ != request) return;  // busy: handleUpdateDone answers with an error
    updateOwner_ = request;
    updateOk_ = false;
    updateError_ = "";
    // Registered first: an upload that is refused below and then dropped must not keep the lock.
    request->onDisconnect([this, request] {
      if (updateOwner_ == request) {
        update_.abort();
        updateOwner_ = nullptr;
      }
    });
    if (player_.playingSong() || player_.testing()) {
      updateError_ = "Stop the music first.";
      return;
    }
    // ?size= the file size in bytes (the page and tools send it): only a complete upload installs
    size_t expected = request->hasParam("size") ? (size_t)request->getParam("size")->value().toInt() : 0;
    if (!update_.begin(expected, updateError_)) return;
    LOGF("[UPDATE] file %s\n", fileName.c_str());
  }
  if (request != updateOwner_ || updateError_.length()) return;
  if (length && !update_.write(data, length, updateError_)) return;
  if (final) updateOk_ = update_.finish(index + length, updateError_);
}

// Called once the whole request has arrived.
void WebPortal::handleUpdateDone(AsyncWebServerRequest *request) {
  if (request != updateOwner_) {
    reply(request, false, "An update is already in progress");
    return;
  }
  updateOwner_ = nullptr;
  if (!updateOk_) {
    update_.abort();
    reply(request, false, updateError_.length() ? updateError_ : String("The file did not arrive completely"));
    return;
  }
  reply(request, true, "Updated. MIMIC restarts now; the page reloads by itself.");
}

// Captive portal: on the setup hotspot every unknown address (phone connectivity checks
// included) is redirected to the setup page, so it pops up by itself.
void WebPortal::handleNotFound(AsyncWebServerRequest *request) {
  if (wifi_.apActive() && request->host() != WiFi.softAPIP().toString()) {
    request->redirect("http://192.168.4.1/");
    return;
  }
  request->send(404, "text/plain", "Not found");
}

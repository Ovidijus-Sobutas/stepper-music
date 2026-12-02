# MIMIC: project notes

For developers: where the project stands, how the two boards talk, the web API, the design
decisions and what was learned on the way. Setup and use are in the [README](../README.md),
wiring in [WIRING.md](WIRING.md), building in [BUILD.md](BUILD.md).

Last updated: 2026-12-01 · Firmware: **Wi-Fi board (ESP8266) 0.18.0**, **motor board (GT2560) 0.9.0**

---

## 1. Current status

MIMIC is a stand-alone gift: it must work on any Wi-Fi with no server, app or PC of ours.

**What works**

- Wi-Fi setup from a phone: hotspot `MIMIC` (password from `.env`, printed on the card),
  captive portal at 192.168.4.1, up to 5 saved networks (the strongest in range is joined),
  `mimic.local`, Wi-Fi reset by holding FLASH for 10 s, factory reset.
- Web page with Basic (listening) and Advanced modes: now playing with seek bar and ±10 s,
  Play all, Shuffle, Repeat, pause between songs, songs (search, upload, rename, delete),
  playlists, light, sound styles with fine-tune, motor test, note tester, motor settings,
  Wi-Fi networks, firmware update over Wi-Fi, restart and factory reset.
- MIDI conversion in the browser (`web/converter.js` + Convert card): instruments, motor
  assignment, note range (default C2–F#6), notes at once (default 4), doubled notes (default
  "Skip held doubles"), transpose, speed, piano roll, Listen.
- Built-in songs: 11 public-domain demos (playlist "Classical"), plus optional private songs and
  playlists from the git-ignored `songs/private/` (see [BUILD.md](BUILD.md#built-in-songs-and-playlists)).
- Motor choice while playing: per motor a list of notes it avoids and a "use only when the
  other motors are busy" flag; defaults from `.env`, measured with `tools/motor_sweep.ps1`.
- All 5 motors playing in continuous rotation with a start ramp, CPU guard and motors off when
  silent; 8 sound styles.
- Guitar light on the PWM FAN header (on/off, kept after a power cut); temperature sensor in T0
  shown on the page; one 12 V supply for everything. No screen: status is on
  the page and in the USB log.
- Security: commands only with the `X-MIMIC` header and to MIMIC's own host names.

**Open issues**

1. **Guitar vibration.** Some notes make the guitar body rattle, mostly on X, Y and Z, and
   doubled or octave notes on several motors add up (section 7.4). Handled for now by the avoid
   lists, `MOTOR_LESS` and the converter's doubled-notes option; no setting suits every song.
   Ideas: compare the drivers' Vref (X/Y/Z vs E0/E1), damp the motor mounts.
2. **Memory on the ESP.** Free heap is ~16 KB after start and falls to ~10 KB (7.8 KB seen)
   over time: a slow leak? After one `/api/restart` with 7.8 KB free (last reset: hardware
   watchdog) MIMIC stayed off Wi-Fi with no hotspot until a power cycle. Not reproduced since.
3. **Notes above ~1500 Hz play an octave lower** (CPU guard, section 6.3). Could be raised for
   grouped styles if the motors can run faster; the converter's default range keeps melodies
   below it.
4. **Heat warning** not built yet: after a longer logged run, pick limits (e.g. warm ~55 °C:
   finish the song, pause the playlist, ask "rest or keep playing"; too hot ~70 °C: stop).
   Lower limits if anything on the guitar is hot-glued.
5. **Mounting and long-run test** (gift-proofing): antenna clear, air for the drivers, cable
   strain relief, USB ports and RST/FLASH reachable; then a few hours of Play all, logging
   memory, late notes, link errors and Wi-Fi, with motor and driver heat checked by hand.

**Decisions still with the owner**

- Whether the arrangement profiles on branch `feature/arrangement-profiles` (section 8.6) go
  into `main`.

**Optional, not planned:** an SD card for a bigger library, a knob or buttons on the device,
an online song library fetched by the browser, a mock API for `tools/serve.ps1` to work on the
page without the device, a separate review of the sound styles.

---

## 2. Architecture

| Wi-Fi board: NodeMCU ESP8266 (`esp8266_player/`) | Motor board: GT2560 Rev A, ATmega2560 (`gt2560_engine/`) |
|---|---|
| Wi-Fi, setup hotspot, mDNS, web page and HTTP API | Real-time timing of notes (song clock) |
| Song library and playlists in flash (LittleFS) | Step generation from hardware timers |
| Queue: Play all, Shuffle, Repeat, rest between songs | Driver enable / disable, safety timeout |
| Choice of motor per note (`MotorMap`) | 256-note buffer, playback states |
| Sound style settings (sent to the GT2560 as `CFG`) | Light (PWM FAN output, EEPROM) |
| FLASH button, USB console | Thermistor inputs |

The GT2560 never needs the network, and the ESP never makes step pulses or times notes. MIDI
files are converted in the browser; the ESP only stores and plays finished `.stepper` songs.

### Firmware layout

```
gt2560_engine/src/
  config.h      every pin, protocol and tuning value, with units
  comm/         EspLink (commands from the ESP, reply cache, safety timeout), LinkFrame (frames + CRC)
  motors/       MotorManager (enable pins, disableAllMotors), ToneGenerator (timer-driven steps)
  music/        MusicEngine (note buffer, song clock, states, test tones)
  light/        Light (PWM FAN output, saved in EEPROM)
  temp/         Thermistors (T0, T1, bed)
esp8266_player/
  web/          the page: index.html, style.css, settings.js, app.js, convert.js, converter.js
  src/config.h  every pin, timing and default; LocalConfig.h is generated from .env
  src/gt2560/   Gt2560Link (link to the GT2560), LinkFrame (same codec as the GT2560 side)
  src/music/    Player (streaming, seek), Queue (play queue, playlists), SongLibrary (LittleFS),
                Sound (styles), MotorMap (motor choice), EmbeddedSongs (built-in songs)
  src/web/      WebPortal (HTTP API, request checks), WebAssets.h (packed page, generated)
  src/wifi/     WifiManager (saved networks, setup hotspot, mDNS)
  src/system/   Console (USB or Wi-Fi commands), Log (USB log + RAM copy for /api/log),
                Light (light setting), FirmwareUpdate (update over Wi-Fi)
```

Libraries: ESP8266 core 3.1.2 (WiFi, mDNS, DNSServer, LittleFS, SoftwareSerial), **ESP Async WebServer 3.12.1 + ESP Async TCP 2.0.0** (ESP32Async; JSON is
built by hand). No extra libraries on the GT2560.

### Files on the ESP (LittleFS, 2 MB)

| Path | Content |
|---|---|
| `/songs/<name>.stepper` | songs (names 1–23 characters: letters, digits, space, `- _ ( ) .`) |
| `/playlists/<name>.txt` | playlists, one song name per line (at most 200) |
| `/config/wifi.txt` | saved Wi-Fi networks (up to 5, newest first) |
| `/config/sound.txt` | sound style and fine-tune values |
| `/config/motors.txt` | notes each motor avoids, `less=` motors, on/off |
| `/config/light.txt` | light on/off |
| `/config/queue.txt` | repeat mode and rest between songs |
| `/config/demos-installed`, `/config/playlists-installed` | markers: built-in songs / playlists were installed once |

A factory reset formats LittleFS; the built-in songs and playlists are installed again at the
next start.

### `.stepper` song format

12-byte header (`STPM`, version byte, 3 reserved bytes, uint32 event count), then 8-byte note
events: uint32 time_ms, uint8 motor (0–4), uint8 MIDI note, uint16 duration_ms; all little
endian. It is the format of the original Python converter `midi_to_stepper.py`, which is the
reference for `converter.js`.

---

## 3. Hardware facts

Wiring and pins: [WIRING.md](WIRING.md). Facts that matter for the firmware:

**GT2560 Rev A**
- ATmega2560, 16 MHz, 256 KB flash, **8 KB RAM** (fixed buffers, no `String`; ~43 % RAM used).
- Serial0 (USB, FTDI): uploads and debug log, 115200 baud. Opening the port resets the board
  (DTR auto-reset). Serial1 (D18/D19, LCD ENCODER header): the link. Serial2 (16/17) is also on
  that header, spare; Serial3 is not on any connector.
- Steppers (from Marlin `pins_GT2560_REV_A.h`), ENABLE active LOW:

  | Motor (protocol number) | STEP | DIR | ENABLE |
  |---|---|---|---|
  | X (0) | 25 | 23 | 27 |
  | Y (1) | 31 | 33 | 29 |
  | Z (2) | 37 | 39 | 35 |
  | E0 (3) | 43 | 45 | 41 |
  | E1 (4) | 49 | 47 | 48 |

- The ENABLE lines have no pull-ups: during a reset and for ~2 s at power-on all five motors
  lock. Measured 2026-10-21, accepted as harmless (see 8.5).
- Heaters D2, D3, D4 are forced LOW at boot and never used.
- D7 switches the PWM FAN header (the only switched fan output; FAN 1–3 are always on). It
  leaks ~1 mA when off; with the 1 kΩ resistor across the light it can't dim (8.4).
- Thermistor inputs A8 (T0), A9 (T1), A10 (bed) with the board's 4.7 kΩ pull-ups; 100 kΩ NTC,
  Beta 4092; one input read every 200 ms (each every 0.6 s).
- Drivers A4988 / HR4988, STEP_SIZE jumpers all fitted = 1/16 microstepping.

**NodeMCU 0.9 (ESP-12, 4 MB flash, CP2102 USB)**
- Flash layout 4M2M: ~1 MB firmware, 2 MB LittleFS. ~40–50 KB RAM for the application; in
  practice ~16 KB free heap after start.
- Boot-sensitive pins: GPIO0 (D3, FLASH button) and GPIO2 (D4) must be HIGH at boot, GPIO15
  (D8) LOW. Never hold a button on them at power-up.
- The USB chip is on the hardware UART (GPIO1/3), which is the debug log and test console, so
  the link uses SoftwareSerial on D5/D6.

---

## 4. Link protocol

Readable text frames, so the traffic can be followed in the monitor:

```
$TYPE,seq[,field...]*CC\n
```

- `CC` = CRC-8 (polynomial 0x07, init 0) of everything between `$` and `*`, two uppercase hex
  digits. A frame is at most **64 bytes** including `$`, `*CC` and `\n`; at most 14 fields.
- Anything outside a frame or with a bad CRC is dropped and counted. A `$` always starts a new
  frame, so the parser resynchronises by itself (boot messages and upload traffic are ignored).
- `seq` is 0–255 and wraps. Every reply carries the `seq` of the request it answers.
- **57600 baud**, 8N1, through the level shifter. The GT2560 code is in `comm/EspLink.cpp`, the
  ESP side in `gt2560/Gt2560Link.cpp`; `LinkFrame.*` is identical in both.

### ESP → GT2560 requests

| Request | Meaning | Reply |
|---|---|---|
| `PING` | Heartbeat every 500 ms while the link is idle; also polls state and buffer | `PONG,seq,<state>,<free>,<songMs>,<t0>,<t1>,<tbed>` (temperatures in 0.1 °C, −999 = no sensor) |
| `VER` | Firmware version | `VER,seq,<version>` |
| `STAT` | Link and board health | `STAT,seq,<state>,<uptime s>,<ok>,<bad>,<overflows>,<junk>,<timeouts>,<motor mask>` |
| `PS` | Playback status | `PS,seq,<state>,<songMs>,<buffered>,<late>,<motor mask>,<level>,<repeats>,<loop gap ms>,<dropped steps>` |
| `LOAD` | Clear the buffer and song clock, state READY | `OK,seq` |
| `N,seq,<t>,<motor>,<note>,<dur>` | Note event: song time ms, motor 0–4, MIDI note, duration ms | `A,seq,<free>,<songMs>`, or `ERR,seq,FULL` / `ERR,seq,STATE` |
| `END,seq,<t>` | The song ends at time t | `OK,seq` |
| `PLAY` / `PAUSE` / `RESUME` / `STOP` | Transport | `OK,seq` (`ERR,seq,STATE` if not possible now) |
| `LEVEL,seq,<n>` | Push-mode loudness | `OK,seq` |
| `CFG,seq,<key>,<value>` | Drive setting, applies from the next note. Keys: `mode` (0 even, 1 push), `group`, `oct`, `level`, `spacing`, `ramp`, `accel`, `maxfs`, `budget`, `micro`, `release`; `even` / `push`; presets `classic`, `default`; `show` | `OK,seq`; `TUNE,seq,<mode>,<level>,<micro>,<group>,<oct>,<spacing>,<ramp>,<maxfs>,<release>,<budget>,<accel>` for presets and `show`; `ERR,seq,KEY` |
| `TEST,seq,<motor>,<note>,<ms>` | Test tone; motor 5 = all motors at once (GT 0.9.0). Only in IDLE/DONE; cut at 3 s | `OK,seq` / `ERR,seq,STATE` |
| `LIGHT,seq,<0-255>` | Light on the PWM FAN output, saved in EEPROM and restored at power-up. The ESP sends only 0 or 255 | `OK,seq` / `ERR,seq,ARG` |

Any other type gets `ERR,seq,UNKNOWN`. **GT2560 → ESP unrequested:** only `BOOT,0,<version>`,
once after every reset; the ESP then sends the sound style and the light again.

### Rules

- **One frame in flight.** The ESP waits for each reply (SoftwareSerial can't receive while it
  transmits). No reply in 100 ms → the same frame again, up to 8 tries. The GT2560 recognises a
  repeat (same seq and type within 1 s), resends its stored reply and never runs a command
  twice. The ESP keeps the results of the last 8 finished requests (8.1).
- **Flow control.** Notes are sent while the GT2560 reports free space (stop at 2 free slots);
  playback starts after 64 notes. Buffer: 256 notes (8 bytes each, 6–12 s of music).
- **Timing.** The GT2560 keeps the song clock; the ESP never times notes. A note started more
  than 50 ms late counts as late.
- **Safety timeout.** No valid frame for **6 s** → playback stopped, all motors released, IDLE.
  (6 s because the ESP's web server could block for up to 5 s on weak Wi-Fi.) The ESP shows
  "GT2560 NOT CONNECTED" after 1.5 s without a valid frame.

### GT2560 states

```
BOOT ──► IDLE ◄──────────────────────────────┐
          │ LOAD                              │ STOP / DONE / timeout / error
          ▼                                   │   (always via disableAllMotors)
        READY ──PLAY──► PLAYING ◄──RESUME── PAUSED
                          │  └──PAUSE──────────┘
                          └── END reached ─► DONE ─► IDLE
```

`disableAllMotors()` is the only function that releases motors: it stops the tones, sets STEP
LOW and ENABLE HIGH. Every stop and error path calls it.

### Seek

`/api/seek` restarts the playing song at the new position (`LOAD`, notes from that point, notes
still sounding there are sent with their remaining length, `PLAY`).

### ESP console (USB at 115200 baud, or over Wi-Fi)

Over Wi-Fi a line goes in with POST `/api/console?cmd=<line>` and its answer appears in the log
(GET `/api/log`). `tools/console.ps1`, `monitor.ps1` and the tests switch to this by themselves
when the ESP's USB port does not open (`Open-EspConsole` in `tools/DotEnv.ps1`).

`help` lists everything. Playback: `songs`, `play <song>`, `all`, `shuffle`, `next`, `prev`,
`list <playlist>`, `repeat off|all|one`, `rest <s>`, `pause`, `resume`, `stop`, `level <n>`,
`test <motor|all>`, `status`, `cfg [<key> <value>]`. System: `wifi`, `wifi forget`,
`wifi remove <ssid>`, `light on|off`, `restart`, `factory reset`. Link tests: `ping <n>`, `ver`,
`stat`, `corrupt`, `hb on|off`, `raw <frame body>`.

---

## 5. Web API

All answers are JSON (GET) or a short text (POST: 200 = done, 409 = refused, with the reason).
**Every POST needs the header `X-MIMIC: 1`**, and every API request must be addressed to one of
MIMIC's own names (`<name>`, `<name>.local`, `.lan`, `.home`, `.home.arpa`, `.localdomain`,
`.fritz.box`), its IP or 192.168.4.1; otherwise 403. While a firmware update arrives, every
other request gets `503 Updating`. Parameters go in the query string.

| Method and path | Parameters | What it does |
|---|---|---|
| GET `/status` | | Polled by the page every second: mode (`song`/`test`/`idle`), song, paused, `t`, `len`, `moved`, style, queue (source, position, size, shuffle, repeat, rest, next, wait), Wi-Fi (state, ssid, ip, rssi, ap), `gt`, `gtver`, heap, uptime, light, `temps` [T0, T1, bed] in °C or null |
| GET `/api/songs` | | Songs (name, notes, length, bytes), storage used / total |
| GET `/api/playlists` | | Playlists with their songs |
| GET `/api/sound` | | Current style, settings, list of styles |
| GET `/api/info` | | Saved networks, versions, storage, song and playlist counts, heap, last reset reason (`reset`, `resetInfo`), core version |
| GET `/api/log` | `from=<n>` | The ESP's log from position n (plain text; the last 3 KB are kept). Headers `X-Log-Next` (ask for this next) and `X-Log-Start` (oldest kept); a `from` past the end (the ESP restarted) returns everything kept |
| GET `/api/motors` | | `{enabled, motors:[{name, avoid, less}]}` |
| GET `/scan` | | Wi-Fi scan (`{scanning:true}` until the results are ready) |
| POST `/save` | `ssid`, `pass` | Save a network and connect to it |
| POST `/forget` | | Forget all networks, open the setup hotspot |
| POST `/api/wifi-remove` | `ssid` | Remove one saved network |
| POST `/api/play` | `song` | Play a song (switches if one is playing) |
| POST `/api/seek` | `ms` | Jump within the playing song |
| POST `/api/pause`, `/api/resume`, `/api/stop`, `/api/next`, `/api/prev` | | Transport |
| POST `/api/level` | `value` (1–10) | Push-mode loudness |
| POST `/api/test` | `motor` (0–4 or `all`), `note` (0–127, default 60), `ms` (100–10000, default 1000), `together=1` | Motor test / note tester; `all` plays the motors in turn, with `together=1` all at once |
| POST `/api/queue` | `source=playlist&name=` or none (all songs), `shuffle=1` | Start the queue |
| POST `/api/queue-settings` | `repeat` (`off`/`all`/`one`), `rest` (0–60 s) | Queue settings |
| POST `/api/playlist` | `name`, `songs` (one per line) | Save a playlist |
| POST `/api/playlist-delete` | `name` | Delete a playlist |
| POST `/api/motors` | `enabled=0\|1`, `X=41,44-45` … `E1=`, `less=Y,Z`, or `defaults=1` | Motor settings |
| POST `/api/motors-mark` | `motor` (X…E1), `note`, `avoid=0\|1` | The note tester's Mark as rattling |
| POST `/api/sound` | `style=<id>`, or `key=<setting>&value=<n>` | Sound style or one fine-tune setting |
| POST `/api/upload` | multipart file, optional `name` | Add a `.stepper` song |
| POST `/api/delete` | `song` | Delete a song (not the playing one) |
| POST `/api/rename` | `song`, `to` | Rename a song (playlists follow) |
| POST `/api/demos` | | Restore the built-in songs and playlists (music stopped) |
| POST `/api/light` | `on=0\|1` | Light |
| POST `/api/update` | multipart `.bin`, `size=<bytes>` | Firmware update (music stopped) |
| POST `/api/restart` | | Restart |
| POST `/api/console` | `cmd=<line>` | Runs an ESP console command; the answer appears in `/api/log` (409 "Busy" while the previous line waits) |
| POST `/api/factory-reset` | `confirm=RESET` | Erase everything and restart |

Routes use flat names on purpose: the async web server matches `/api/x` also for `/api/x/...`
(8.3).

---

## 6. Sound and motor drive

### 6.1 Drive methods (GT2560 `ToneGenerator`)

- Timer1 and Timer3 run freely at 2 MHz; each motor has its own output-compare channel (1A, 1B,
  1C, 3A, 3B) whose interrupt sends its next step. Timer4 drives D7 (light).
- **Continuous rotation ("even", used by every style):** one full step per note period, so the
  step rate is the pitch; with 1/16 microstepping that is 16 evenly spaced microsteps per
  period. *Grain* (`group`) = microsteps sent together per interrupt: 1 is smoothest, 16 equals
  full-step driving.
- **Bursts ("push", unused):** once per note period a burst of level × 2 microsteps, spaced
  `spacing` µs, with soft start (`ramp`) and stall guard (`maxfs`). The original stepper_music
  method, improved. Still in the firmware, hidden on the page.
- **Start ramp (`accel`, GT 0.8.0):** a motor starting from standstill accelerates at a constant
  rate (D. Austin's stepper ramp, one division per full step) and would reach 1000 Hz after
  `accel` ms (default 40; notes under ~150 Hz start directly). A motor already turning changes
  speed directly. A device setting: it stays when the style changes.
- **Motors off when silent:** a driver is switched off 0.4 s after its last note (`release`).
- **CPU guard (`budget`):** at most 24000 step pulses per second per motor. Late steps are
  dropped, not caught up. A note that would exceed the budget plays an octave lower: with 1/16
  that is above ~1500 Hz (1568 → 784 Hz).
- Notes are limited to 31–4000 Hz (31 Hz = the longest period of the 16-bit timer at 2 MHz).

### 6.2 Sound styles (ESP `Sound.cpp`)

A style applies from the next note, also mid-song, is saved in `/config/sound.txt` and is sent
to the GT2560 again after it restarts. **Fine-tune** changes single settings (octave,
microsteps together, motor off delay, driver microstepping, start ramp); a mix that matches no
style shows as **Custom**.

| Style | Grain | Octave | Character |
|---|---|---|---|
| **Smooth** | 1 | 0 | smoothest, quietest |
| **Soft** | 2 | 0 | smooth, a little more body |
| **Balanced** (firmware default) | 4 | 0 | like 1/4 stepping, more presence |
| **Fast & smooth** | 1 | +1 | the motors turn twice as fast |
| **Fast & soft** | 2 | +1 | |
| **Fast & balanced** | 4 | +1 | |
| **Smooth low** | 1 | −1 | slower, deeper |
| **Deep** | 4 | −1 | Balanced, an octave lower |

Rules for any change to the styles: continuous rotation only; speed stays tied to pitch; the
step budget and CPU guard stay (link safety); motors still switch off when silent; try changes
as Fine-tune settings first.

### 6.3 Motor choice while playing (ESP `MotorMap`, 0.17)

For each note sent, the ESP keeps the song's motor if it is free, plays the note cleanly and is
not "used only when needed"; otherwise it takes a free motor that plays the note cleanly, the
normal motors first and among them the least used in this song (spreads the heat); otherwise
any free motor. Works for every song without re-converting; `/status` shows `moved`. Nothing
guitar-specific is in the code: the defaults come from `MOTOR_AVOID` / `MOTOR_LESS` in `.env`.

### 6.4 Converter (browser)

`converter.js` is a port of `midi_to_stepper.py` (byte-identical with its defaults,
`tools/converter_test.html`). The page adds clean-ups, set in `web/settings.js`:

| Option | Default | Why |
|---|---|---|
| Note range | C2–F#6 (36–90), folded by octaves | deeper notes shook the guitar; higher ones play an octave lower anyway |
| Notes at once | 4; melody and bass always kept | more voices than motors made motors jump between notes ("mashed", shaking) |
| Doubled notes | Skip held doubles (both notes ≥ 0.3 s) | doubled and octave notes add up their shaking |
| Unisons | the same pitch at the same moment plays once | |
| Repeated notes | 25 ms gap on the same motor | repeated notes merged into one |
| Silent start | cut | some files start with seconds of silence |

---

## 7. Measurements

### 7.1 Link and web server

- First raw link test: 312/312 messages each way, 0 errors, ~4 ms round trip. Protocol test:
  5000/5000 pings, corrupted frames rejected, timeout releases the motors and recovers.
- SoftwareSerial on the ESP sees ~1 % bad frames while Wi-Fi is busy; retries recover all of
  them, never a late note.
- Stress test (`test_stress.ps1`): a song + 3 clients polling every 0.3 s + 70 KB upload: 0 late
  notes, 0 link failures, buffer ≥ 157–248 notes. A 70 KB upload during playback takes ~2.6 s.
- Web requests take ~30 ms; the page is ~23 KB gzipped.

### 7.2 Firmware update over Wi-Fi

- 0.12.0 → 0.12.1 → 0.12.2 over Wi-Fi in 10–13 s (617 KB); songs, style, light and Wi-Fi kept.
  Refused as intended: a text file, the GT2560's firmware, a tiny fake .bin, an update during
  playback. An upload cut off halfway left the old firmware running.
- Uploads broke off ("Empty reply") at −82…−85 dBm.

### 7.3 Power, temperature

- Temperature (sensor on a driver heatsink): 30 °C idle → 38.7 °C after 5 min of playing, still
  rising slowly; E1 ~42 °C; cools fast when idle.

### 7.4 Guitar vibration (recordings 2026-11-26 … 11-29)

- Every note sounds, no stalls. A constant 150–300 Hz band is the guitar body; the body
  resonates at ~150–195 Hz (E3–F#3). The microphone hardly hears body vibration.
- On X, Y and Z many notes come with strong components at ½, ¼ or 1.5× the pitch (uneven
  running) that hit that band: G2–C#3, D4–G4 (Y: +35 dB), D5–G5. E0 and E1 stay clean on the
  same notes. Smaller step groups and longer start ramps did not help.
- Several motors on the same or octave notes shake most (a single motor is fine): the worst
  song had 432 s of octave overlap, a song that sounds good 14 s.
- Measured rough notes on the first guitar (MIDI): X 41, 44–45, 62–67, 74–79, 87; Y 43–48,
  58–69, 74–79; Z 45–46, 48, 58–59, 61–63, 66–67, 69, 74–79, 81–87; E0 none; E1 62–63, 65,
  67–69, 72, 75–76, 78, 81, 88 (D4–G4: only E0 is clean). Y and Z shake the guitar most.
- Mountain King's opening shook the guitar whatever the ramp: the octave pair B0 (31 Hz) + B1
  (62 Hz) on two motors (the slow motor's knocks line up with every second one of the other).
  Fixed by the default note range C2–F#6.
- Some test songs had more voices than motors (up to 22 notes at once): motors were taken over
  mid-note. Fixed by "Notes at once" (0 notes cut short in all songs); built-in songs shrank
  from 514 to 319 KB.

---

## 8. Lessons learned

### 8.1 Link

- The GT2560's **LCD ENCODER header is physically reversed** compared with common diagrams.
  Always measure 5 V/GND on a header before wiring.
- A level shifter without HV supply passes signals weakly in one direction only: measure HV =
  5 V and LV = 3.3 V first whenever the link acts up. Swapped signal wires are the most common
  fault.
- SoftwareSerial can't receive while it transmits, so **one frame in flight** and the GT2560
  only answers.
- **Lost-reply race (fixed):** the ESP kept only the result of the last finished request. Saving
  an upload paused the ESP's loop for ~1 s; the late reply and an overdue heartbeat PING then
  finished in the same pass, the PONG replaced the Player's result, and the Player waited until
  the 8-bit seq came round again (~2 min): the GT2560 ran out of notes and Stop/Play were
  ignored. Now the last 8 results are kept. Found by `test_songs.ps1` (upload while playing,
  then Stop).
- A web request could block the ESP for up to 5 s on weak Wi-Fi, which hit the first 2 s link
  timeout and stopped songs: hence the 6 s timeout, the 256-note buffer, retries answered from
  the reply cache, and later the async web server.
- **Moving the link to the ESP's hardware UART was dropped** (2026-10-21): its only gain is
  removing the ~1 % automatic resends, which never caused a late note; the cost is re-wiring
  and using a boot-sensitive pin (D8). Revisit only if link problems
  appear (it would also be needed for an SD card, which needs D5–D7).

### 8.2 Motor drive and sound

- Bursts ~3 µs apart (the original method) are an instant jump the rotor can't follow:
  vibration, and stalls at level 7–10. Moving and stopping every period sounds rough;
  continuous rotation sounds smooth, as in other stepper instruments.
- Every step is an interrupt (~4 µs). Five busy motors at level 10 used ~100 % of the ATmega and
  the link failed: hence the per-motor step budget and dropping late steps. Main-loop pauses
  stay at 3–7 ms.
- Removed after listening (2026-10-02): Push and Classic (bursts: "grinding gears"), Punchy
  (grain 8) and Full step (grain 16). Anything that moves the rotor in jerks sounds bad.
- High notes (A5 880 Hz, C6 1047 Hz) stalled from standstill on all motors but ran cleanly once
  turning (a push by hand was enough): motors and drivers were fine, they just can't start at
  that speed. The start ramp fixed it (owner test 2026-11-20: all motors start C6/A5/G#5 at 20
  and 40 ms).
- Doubled notes: "Skip all doubles" chopped too much; "Skip held doubles" keeps more notes,
  because fewer voices must be left out. No setting suits every song: songs are converted one by
  one and listened to; built-in songs can have per-song exceptions (`options.txt`).
- Motor roles: the motors are identical; balance their energized time and never pin bass or
  melody to one motor (heat). The motor choice spreads notes to the least used motor.

### 8.3 Web server and ESP memory

- ESPAsyncWebServer: a route `/api/x` also answers `/api/x/anything`, and the first route
  registered wins (`/api/queue/settings` started "play all"). Routes now use flat names; no
  route may be another route plus `/...`.
- Firmware updates sometimes restarted MIMIC with the old firmware. Most likely cause: memory
  (free heap 10–16 KB, open pages polling during the upload), and a broken-off upload counted as
  complete because the size was unknown. Since 0.15.1 the upload must carry its exact size
  (`?size=`), other requests get 503 while it arrives, and `/api/info` shows `resetInfo`.
- 0.13.0 required a press of FLASH within 60 s to install an update; removed in 0.13.2: the
  button is hard to reach inside the guitar. The `X-MIMIC` header keeps other websites out.
  Signed updates were offered and declined.
- On weak Wi-Fi the page's script files sometimes don't arrive: the page loads them one by one
  and fetches a failed file again, bypassing the cache.

### 8.4 Wi-Fi, power and light

- Several saved networks: the SDK only retries one network, so the ESP scans first and picks
  the strongest; the page's own `/scan` can take the results first, so the Wi-Fi manager scans
  again if needed (15 s limit).
- On a cold start the ESP calibrates its radio and draws current bursts; through the thin 5 V
  wire from the LCD header it sometimes never joined Wi-Fi until a reset. A 220 µF capacitor at
  VIN fixed it (repeated cold starts OK). A GT2560 reset doesn't restart the ESP.
- RST can't be used for a timed Wi-Fi reset (the chip is off while it's held), so the Wi-Fi
  reset is "hold FLASH 10 s" (no feedback while held; the `MIMIC` hotspot appears afterwards).
- Fan headers aren't clean switches: the PWM FAN output leaks ~1 mA when off, which a white LED
  shows at half brightness. The 1 kΩ resistor across the LED fixes "off", but then the slow fan
  transistor can't dim (tested at 490 Hz and 30 Hz): the light is on/off only.
- The setup hotspot is called just `MIMIC` (no chip-ID suffix): one player per place.

### 8.5 Hardware decisions

- **Motors lock during a GT2560 reset: left as it is.** A 10 kΩ EN→VDD resistor on one driver
  did keep its motor free, but soldering on the plug-in driver module burned it out (replaced).
  No pull-ups on the driver modules.
- **Songs stay in the ESP's flash** (LittleFS, roughly 50–100 songs); an SD card is optional.
- **MIDI conversion in the browser** instead of on the ESP (decided 2026-10-01 for the gift):
  no server, no PC, and the ESP stays small.
- The original LCD + SD firmware (the earlier stepper_music project) is kept outside this repo.
- **No screen** (2026-12-02): the OLED was removed (hardware damaged). Status is on the page and
  in the USB log; the hotspot password is printed on a card with MIMIC.

### 8.6 Arrangement profiles (branch `feature/arrangement-profiles`, not in `main`)

Converter-only experiments (no firmware change), listened to by the owner:

- Profiles after other projects (Moppy2, miditones, mid2cnc and others, melody-only, melody +
  bass, heat-balanced): Moppy-style was unbalanced (low notes slow, high fast, sounds switching
  randomly); the rest brought no clear gain, because almost all motors played only their notes.
- **Rotate** (the owner's idea): every new note goes to the next free motor in turn, a playing
  note is never cut, skipped when all 5 are busy. Each motor then plays 60–93 % of a song's
  pitches (Classic 22–65 %), notes per motor even. Variants for when all 5 are busy: cut the
  oldest, cut the one with the least time left, or "natural" (piano-like decay).
- Note-length styles: Plucked (≤ 0.22 s), Detached (60 % of the written length), Fading
  (piano-like cap: low notes may ring longer).
- Notes are taken better, but get cut a bit. The motor choice on the ESP (6.3) and the
  converter's "Notes at once" covered much of the same ground in `main`.

### 8.7 Tools and working method

- One step at a time; each step ends with a test on the real boards.
- Local values (hotspot password, player name, motor defaults, tool paths) live in the
  git-ignored `.env`; `tools/prepare_firmware.ps1` turns them into `src/LocalConfig.h`.
- Generated files that the firmware needs (`WebAssets.h`, `EmbeddedSongs.cpp`) are committed and
  built with LF line endings, so builds are identical on every checkout.
- Opening the GT2560's USB port resets it; scripts that only need the ESP open only its port.
- Ask before every microphone recording, keep the current sound settings as a fallback, and
  restore the chosen style after tests that change it.

# MIMIC (Wi-Fi Stepper Music Player): Build Plan

GT2560 Rev A (ATmega2560) + NodeMCU ESP8266 0.9

Last updated: 2026-11-19 · Firmware in the code: GT2560 **0.7.0**, ESP8266 **0.13.2** (see README.md)

---

## Progress overview

What works today: Wi-Fi setup from a phone (hotspot `MIMIC`, password from `.env`),
web page with songs, MIDI upload (the original converter), playlists, playback controls, 8 sound
styles, OLED status, 11 public-domain demo songs in the ESP's flash, all 5 motors playing with
safety stops, a guitar light switched from the page, and the ESP powered from the GT2560 (one
12 V supply).

| Step | What | Status |
|---|---|---|
| A1 | Wiring + raw serial link ESP ↔ GT2560 | ✅ |
| A2 | Link protocol: frames + CRC, retries, heartbeat, safety timeout | ✅ |
| A3 | Motor test per motor, `disableAllMotors()` | ✅ · reset check 2026-10-21: all 5 motors hum and lock while RESET is held (ENABLE floats), free again ~2 s after release |
| A4 | Music engine on the GT2560 (buffer, song clock) | ✅ |
| B1 | ESP streams songs with flow control | ✅ |
| B2 | Web page with controls | ✅ |
| B3 = G1 | Song library in flash: upload, rename, delete, demo songs | ✅ |
| B4 | Pause / resume / stop | ✅ · Next / previous / Play All / Shuffle → G4 |
| C3 | OLED screens | ✅ (bold font; brighter on 5 V) |
| C5 | Wi-Fi setup hotspot + captive portal, FLASH-hold reset, `mimic.local` (was `musicplayer.local`) | ✅ (several saved networks → G5) |
| M1 | Motor drive rewrite: timers, soft start, stall guard, CPU guard, motors off when silent | ✅ |
| M2 | Continuous-rotation drive ("even" mode) after the jzkmath instrument | ✅ |
| M3 | **Sound styles**: selectable ways to play, chosen on the web page (section 0.1); narrowed to 8 smooth styles after listening | ✅ · gift default: Smooth or Balanced |
| G2 | Converter: JavaScript port of `midi_to_stepper.py` (`web/converter.js`), `.mid` upload on the page | ✅ all 5 songs byte-identical (`tools/converter_test.html`); end-to-end upload on the real page |
| G3 | Convert panel (`web/convert.js`): instruments/tracks with names (drums off by default), motor assignment (spread / one per instrument / by pitch), keep-in-range folding, transpose, speed 50–200 %, piano-roll preview, notes-at-once and cut-short counts, Listen in the browser | ✅ tested on this PC and on the player (ESP 0.9.0) |
| W1 | **Web server that never blocks the music**: ESP Async WebServer 3.12.1 + ESP Async TCP 2.0.0 (ESP32Async); ESP8266 core updated 3.0.2 → 3.1.2 (needed by the library; same flash layout) | ✅ `tools/test_stress.ps1`: song + 3 clients polling every 0.3 s + 70 KB upload: 0 late notes, 0 link failures, buffer ≥ 248 |
| G4 | Playlists (`/playlists/<name>.txt`, editor on the page), Play All, Shuffle (no song twice in a round), Repeat off/all/one, next/previous, rest between songs (0–10 s, "UP NEXT" screen); the queue stops on Stop or an error, not only at the end | ✅ 2026-10-02: playlist played through with rest, next/prev, Repeat One, rename updates playlists, stress test passed (buffer ≥ 157, 0 late, 0 link failures) |
| G5 | Up to 5 saved Wi-Fi networks (newest first; with several, a scan picks the strongest in range and the next is tried after 30 s), Settings card (networks, About, restart, factory reset = erase LittleFS + restart, demos come back), console `wifi remove`, `restart`, `factory reset` | ✅ 2026-10-02: fallback from an absent network to the home network, boot with 2 saved networks, remove. Factory reset run on the real player on 2026-10-21: demos back, hotspot, phone setup OK |
| G6 | **Firmware update over Wi-Fi** (ESP and web page; the GT2560 stays USB-only): `POST /api/update` (multipart .bin, written next to the running firmware with the core's Updater, switched to only when complete and checked; refused while playing; files under 100 KB or without the 0xE9 header are refused), Settings → Firmware update on the page (progress bar, installed versions, reloads itself after the restart), `tools/build_update.ps1` → `build/mimic-esp-<version>.bin`. ESP 0.12.0 installed over USB once | ✅ 2026-10-21: 0.12.0 → 0.12.1 → 0.12.2 over Wi-Fi (10–13 s, 617 KB); songs, style, light, Wi-Fi kept; refused: a text file, the GT2560's firmware, a tiny fake .bin, an update during playback; an upload cut off halfway left 0.12.2 running and the next try worked |
| S1 | **Security** (0.13.0, `system/FirmwareUpdate`, `WebPortal::isTrusted`): (A) every POST needs the header `X-MIMIC: 1` (the page adds it; other websites can't, so no commands through a visitor's browser), and API requests must be addressed to MIMIC's own name/IP (`mimic`, `.local`, `.lan`, `.home`, `.home.arpa`, `.localdomain`, `.fritz.box`, its IP, 192.168.4.1) against DNS rebinding; checked in a server middleware and again in the upload chunk handlers; 403 otherwise. (C) in 0.13.0 an uploaded update waited 60 s for a press of FLASH; **removed in 0.13.2** (2026-11-20): the button is too hard to reach inside the guitar, and the owner missed the 60 s. Updates install right after the upload again; (A) still keeps other websites out. Test scripts send the header. Signed updates (B) were offered and declined | ✅ 2026-10-21: 11 request-rule checks pass (no header, foreign Host, mimic.local/.lan allowed, page not blocked, song/firmware upload and factory reset refused, nothing stored) |
| G7 | Gift-proofing: one power supply, OLED on 5 V, guitar mounting, long-run test (link on hardware UART dropped) | power and OLED done; mounting and long-run test to do |
| P1 | *(On the local branch `arrangement-profiles`, not in `main`: the owner is still listening.)* **Arrangement profiles** (converter only, no firmware change): `web/optimizer.js` + `web/profiles.js`, profile choice and "Compare all profiles" in the Convert card. First 9 profiles after other projects (Moppy2, miditones, mid2cnc, VT Symphony, Stepper Synth, melody-only, melody + bass, a heat-balanced "Balanced"). Owner's verdict after listening: Moppy unbalanced (low notes slow, high fast, sounds switching randomly), the rest no clear gain, because "almost all motors play only their notes". Replaced by **Rotate** (owner's idea, now the default): every new note goes to the next free motor in turn, a playing note is never cut, skip when all 5 are busy. Kept: Classic (Python-identical) for comparison. Then 3 more Rotate choices for when all 5 are busy: cut the longest playing (oldest), cut the shortest (least time left), and "natural" (piano-like, from research on piano decay and synth voice stealing: `docs/research/note_stealing.md`) | ✅ 2026-10-08: `tools/optimizer_test.html` 22/22 (2 profiles × 11 demos, also checks that no note is cut); Rotate: each motor plays 60–93 % of a song's pitches (Classic 22–65 %), notes per motor even; Für Elise (Rotate) played, 0 late |
| P2 | *(Branch `arrangement-profiles` too.)* **Note-length styles** after the owner's target video (a stepper guitar: motors spin while a note plays, notes ~0.15 s with gaps, some 0.5–0.9 s): **Plucked** (notes at most 0.22 s), **Detached** (60 % of the written length), **Fading** (piano-like cap: low notes may ring longer than high ones). Findings in `docs/research/note_stealing.md` | ✅ 2026-10-08: all 8 profiles of the same song on the player for comparison. **Waiting for the owner's choice** of default profile (Rotate for now) |
| L1 | **Guitar light**: LED (later a 12 V white strip) on the GT2560's **PWM FAN** header (D7). `LIGHT` command, saved in the GT2560's EEPROM (comes back after a power cut by itself) and in the ESP's `/config/light.txt`; resent after a GT2560 restart. Green "Turn on" / red "Turn off" button on the page, console `light on/off` | ✅ 2026-10-21: switches within ~0.1 s, state survives restarts. **On/off only**: the header can't dim (section 3) |
| T1 | **Temperature sensor** on the GT2560's thermistor inputs (T0, T1, bed; 100 kΩ NTC, Beta formula, read every 0.6 s), sent in the heartbeat `PONG` and in `/status` (`temps`), shown at the top of the page ("● live · 31 °C"); `tools/log_temperature.ps1` logs it. Also new: the live indicator (dot blinks on every update, red "no answer for N s") | ✅ 2026-10-21: sensor in T0. Driver heatsink 30 °C idle → 38.7 °C after 5 min of playing, still rising slowly; E1 (new driver) ~42 °C; cools fast when idle. Sensor now left inside the guitar. **Next:** a longer run for the real maximum, then the "MIMIC is warm" pop-up (pause the playlist and ask) |
| H1 | **One power supply**: NodeMCU VIN ← GT2560 5 V (LCD ENCODER header), 220 µF / 16 V across VIN–GND at the NodeMCU | ✅ 2026-10-21: without the capacitor a cold start sometimes left the ESP off Wi-Fi for minutes (fixed by a reset); with it, repeated cold starts OK |
| C1 | Link on the ESP's hardware UART (removes the ~1% retries) | dropped 2026-10-21 (not worth the re-wiring) |
| C2 | SD card | optional (flash holds ~100 songs) |
| C4 | Printer knob or buttons on the device | optional |
| D1–D3 | MIDI on the ESP | replaced by the browser converter (G2/G3) |
| E1–E3 | Online songs / GitHub sync | optional: done by the browser, not the ESP |
| F1–F4 | Settings, recovery, OTA, final build | folded into G5–G7 |

**Done on 2026-10-21:** the player is named **MIMIC** (`mimic.local`, setup hotspot `MIMIC`
without a chip-ID suffix, screen and page titles); FLASH Wi-Fi reset and phone setup through the
hotspot tested; the light's 1 kΩ resistor soldered and the 12 V LED fitted; OLED on 5 V with
the strongest charge pump (0x8D 0x95; still fairly dim: a panel limit); docs split into
README (setup and use), `docs/WIRING.md`, `docs/BUILD.md`, with diagrams in `docs/images/`;
public docs no longer name copyrighted songs. **Factory reset tested on the device**: 11 demo
songs back, setup hotspot, Wi-Fi set up again by phone. **Cold starts with the capacitor OK.**

**Still to do:**

1. Owner's choices: whether the arrangement profiles (P1/P2) go into `main` (they live on the
   local branch `arrangement-profiles`: notes are taken better, but get cut a bit; the owner
   keeps listening), the default sound
   style (Balanced is the favourite; the code default is still Smooth) and **which songs are
   built in** (the songs a factory reset brings back; 11 public-domain demos now). The owner's
   own built-in songs come from git-ignored `songs/private/` (build support still to write).
2. Commit and push everything since `0086794` when the owner asks.
3. Factory reset test again once the owner's built-in songs are in.
4. ~~G6~~ done 2026-10-21 (firmware update over Wi-Fi; S1). Still to test by the owner: the
   page's upload button with a real .bin (0.13.2, without the FLASH step). Optional:
   a mock mode for `tools/serve.ps1` (fake API) to work on the page without the device.
5. G7: mounting on the guitar (antenna clear, air for the drivers, cable strain relief, USB
   ports and RST/FLASH reachable), then a long-run test of a few hours of Play All (logged:
   memory, late notes, link errors, Wi-Fi; motor and driver heat checked by hand).
   **Dropped (2026-10-21): moving the link to the ESP's hardware UART (C1).** Its only gain is
   removing the ~1 % automatic resends, which never caused a late note; the cost is re-wiring,
   moving the OLED reset and a boot-sensitive pin (D8). Revisit only if link problems appear.
6. ~~Motors lock during a GT2560 reset~~ **Decided: left as it is.** The A3 check (2026-10-21)
   showed all 5 motors lock for ~2 s at every power-on or reset, which is harmless. A 10 kΩ
   EN→VDD resistor on one driver did keep its motor free, but soldering on the plug-in driver
   module burned it out (replaced). No pull-ups on the driver modules.
7. **Sound work (2026-11-19):** the owner hears notes being chopped and some notes making the
   whole guitar rattle. Step 1, the **note tester** (Motor test card, ESP 0.13.2; 1/2/3 s,
   as the GT2560 cuts test tones at 3 s; song notes are not limited): find the rattling notes
   per motor. Next: use that list
   (avoid or move those notes an octave in the converter), then look at the chopped notes.
   **Open issue (2026-11-20), motor 0 · X only:** with the note tester, X sometimes stalls instead
   of spinning, at high notes (G#5 831 Hz, A5 880 Hz) and sometimes at 30–80 Hz: it barely turns,
   jerks, and the whole guitar vibrates. Not every time; the other four motors are fine at the
   same notes. Likely lost steps (the motor can't follow an instant start at full speed), with
   the cause on X's side. To check, no code: (1) swap the X and Y motor cables: if the problem
   follows the motor, it is the motor, flag or cable; if it stays on X, it is X's driver; (2) X's
   Vref (~0.65 V like the others), flag turning freely, plug seated. A5 on X is marked
   "rattling" in the tester's list, but this is a stall, not body resonance.
   **Update the same day:** it happens on all motors at C6 (1047 Hz); with a little help by hand
   they spin fast and clean. So motors and drivers are fine: they cannot start at that speed
   from standstill. **Fix (GT2560 0.8.0, ESP 0.14.0): start ramp** in continuous mode: a motor
   starting from standstill accelerates at a constant rate (D. Austin's ramp, one division per
   full step) until it reaches the note; a motor already turning changes speed directly.
   `CFG accel` = ms to reach 1000 Hz (default 40; notes under ~165 Hz start directly), on the
   page as Fine-tune → "Start ramp" (off / 20 / 40 / 80 / 150 ms), a device setting that stays
   when the style changes. Verified that the setting reaches the GT2560 (`accel=40`).
   **Owner test 2026-11-20: works.** All motors start C6/A5/G#5 without help at 20 and 40 ms;
   other songs play "quite nice now".
   Still open:
   - **Mountain King:** the first seconds shook the guitar whatever the ramp. One motor alone was
     fine; the cause was the **octave pair B0 (31 Hz) + B1 (62 Hz)** on two motors at once (the
     slow motor's knocks line up with every second one of the other). **Fix (ESP 0.15.0):** the
     converter's default note range is now **C2–F#6** (36–90): deeper notes move up by octaves,
     notes over ~1500 Hz down (as the GT2560 did anyway). All built-in songs were converted
     again with it. Side effect to watch: B0 and B1 both become B2, so two motors play the same
     note (a duplicate filter in the converter is possible). **Owner test pending:** Mountain King.
   - **Built-in songs (ESP 0.15.0):** the 11 demos plus the owner's 20 songs from
     `songs/private`, packed by `tools/build_demos.ps1` into the
     git-ignored `PrivateSongs.cpp` (weak empty fallback `PrivateSongsFallback.cpp`, so a fresh
     clone builds with the demos only). Firmware 963 KB of 1 MB. Installed on MIMIC over Wi-Fi and
     restored: 31 songs. "Restore demo songs" is now "Restore built-in songs".
   - **Sound lab (2026-11-26):** `tools/record_audio.ps1` (PC microphone via winmm, starts/stops
     a song on MIMIC), `tools/record_songs.sh` (several songs), `tools/sound_lab.html`
     (spectrogram, notes heard, rumble < 50 Hz, energy that is not a note). **Ask the owner
     before every recording.** Findings: every note sounds, no stalls; a constant 150–300 Hz
     band is the guitar body; the mic hardly hears body vibration. The bad songs had more voices
     than motors (8, 17 and 22 notes at once in three of the owner's songs), so motors
     were taken over mid-note ("mashed", shaking); Minuet's repeated notes merged; Mountain King
     doubled notes after folding; two songs started with 4 and 7.5 s of silence.
   - **Converter clean-ups (ESP 0.15.1, page defaults; off in converter.js so the Python
     comparison stays identical):** "Notes at once" (default 4: melody and bass always kept,
     extra voices left out instead of cutting playing notes: 0 notes cut short in all songs),
     repeated notes on one motor get a 25 ms gap, unisons play once, silent lead-ins cut.
     Songs can be left out (`songs/private/skip.txt`). Built-in songs 319 KB (was 514), firmware
     72 %. Fallback copies of the previous songs: `logs/fallback-2026-11-26/`. **Owner listens.**
   - **Wi-Fi updates (ESP 0.15.1):** updates sometimes restarted MIMIC with the old firmware.
     Cause most likely running out of memory (free heap 16 KB after start, down to 10 KB after a
     while; open pages polling during the upload). Now: the upload must have the exact size
     (`?size=`), other requests get "503 Updating" while it arrives, `/api/info` shows
     `resetInfo`. To look at: the free heap falling over time (a leak?).
   - **Notes above ~1500 Hz sound slower:** not a motor limit but the CPU guard (`budget` 24000
     pulses/s per motor ÷ 16 microsteps = 1500 full steps/s): such notes play an octave lower
     (1568 → 784 Hz, 2960 → 1480, 3136 → 1568 → 784). Could be raised for grouped styles
     (Balanced sends 4 pulses per interrupt, so the CPU cost is a quarter), if the motors can
     actually run faster; or the converter keeps melodies below 1500 Hz.
   - **Vibration sweeps (2026-11-29, single test tones on each motor, recorded):** the guitar body
     resonates at ~150–195 Hz (E3–F#3). On X, Y and Z many notes come with strong components at
     ½, ¼ or 1.5× the pitch (uneven running), which hit that band: G2–C#3, D4–G4 (Y: +35 dB),
     D5–G5; E0 and E1 stay clean on the same notes. Smaller step groups and longer start ramps
     did not help. Suggested: compare the drivers' Vref (X/Y/Z vs E0/E1), damp the motor mounts.
     The owner hears most vibration when several motors play the same or octave notes (a single
     motor is fine): the worst song had 432 s of octave overlap, a song that sounds good 14 s.
   - **Doubled notes (ESP 0.16.1):** converter option `dropDoublings` (Convert card →
     "Doubled notes": Keep / Skip held doubles / Skip all doubles). "Skip all" (trial B) chopped
     too much; "Skip held" (trial C: only both-held ≥ 0.3 s octave pairs, and exact-pitch held
     notes cut when the pitch starts elsewhere) also keeps more notes, because fewer voices must
     be left out. **No setting suits every song:** the owner converts songs one by one with the
     Convert card and listens. Trial files: `logs/lab/`. **Default since ESP 0.18.0: "Skip held doubles"**; per-song exceptions for the built-in songs in `<folder>/options.txt` (e.g. `<song>: doubles=keep`, read by `tools/convert_demos.ps1`).
   - **Motor choice while playing (ESP 0.17.0, 2026-11-30):** per motor a list of notes it
     avoids (`MotorMap`, `/config/motors.txt`, `GET/POST /api/motors`, `/api/motors-mark`). For
     each note sent, the ESP keeps the song's motor if it is free and plays the note cleanly,
     otherwise takes a free clean motor (the least used in this song, spreads heat), otherwise a
     free one. Works for every song without re-converting; `/status` shows `moved`. Page:
     Advanced → Motor test → "Notes each motor avoids" (on/off, lists, defaults); the note
     tester's "Mark as rattling" now edits these lists on MIMIC. Nothing guitar-specific in the
     code: the defaults come from `MOTOR_AVOID` in `.env` (this guitar's measured lists), and
     `tools/motor_sweep.ps1` measures another guitar. Rough notes measured here: X 41,44-45,
     62-67,74-79,87; Y 43-48,58-69,74-79; Z 45-46,48,58-59,61-63,66-67,69,74-79,81-87;
     E0 none; E1 62-63,65,67-69,72,75-76,78,81,88 (D4–G4: only E0 is clean). Owner listens.
     ESP 0.17.1: per motor "use only when the other motors are busy" (`less=` in motors.txt,
     `MOTOR_LESS` in .env; here Y,Z: they shake the guitar the most, owner 2026-11-30).
     GT 0.9.0 + ESP 0.17.1: the note tester's "all motors" plays every motor at once
     (`TEST,seq,5,...`; `/api/test?motor=all&together=1`); the Motor test's "All" still goes in turn.
   - **Seek and playlists (ESP 0.16.0):** the song position can be dragged, ±10 s buttons
     (`POST /api/seek?ms=`; notes still sounding at that point are played with their rest).
     Built-in playlists "Classical" (the demos) and private ones from
     `songs/private/playlists.txt` (`<name> = <folder>`), installed with the built-in songs and
     once on existing players. Open: after `/api/restart` (free heap had dropped to 7.8 KB, last
     reset a hardware watchdog) MIMIC stayed off Wi-Fi with no hotspot until a power cycle.
8. **Page modes (ESP 0.14.1):** Basic (listening: now playing, songs without rename/delete,
   playlists, light, status incl. temperature) and Advanced (adds sound styles, motor test,
   adding songs, Wi-Fi networks, firmware update, restart/reset); remembered per browser; the
   page shows Advanced by itself when MIMIC has no Wi-Fi (first-time setup). Installed over
   Wi-Fi as 0.14.2 (the first update without the FLASH step). Earlier uploads broke off
   ("Empty reply") at −82…−85 dBm; the NodeMCU's USB connection also keeps dropping (cable?).
9. Heat warning (T1): after a longer logged run, pick limits (e.g. warm ~55 °C: finish the song,
   pause the playlist, pop-up "rest or keep playing"; too hot ~70 °C: stop). Lower limits if
   anything on the guitar is hot-glued.
10. Optional: style review by a separate agent (0.1), stall flag, printer knob
   or buttons (C4), SD card (C2), online song library. (The light stays on/off: no dimmer.)

---

## 0. Direction change (2026-10-01): a stand-alone gift

The player will be given away, so it must work on any Wi-Fi with **no server of ours**. The
recipient joins the setup hotspot `MIMIC` (password set in `.env` when the firmware
is built, shown on the OLED), picks their Wi-Fi, and from then on uses the web page:
upload, play, playlists, settings.

**MIDI conversion runs in the browser.** The converter is JavaScript inside the web page that the
ESP serves from its flash; the phone or PC runs it, the ESP only stores and plays finished
`.stepper` songs. No internet, server or app needed.

| Step | What | Status |
|---|---|---|
| G1 | Songs in the ESP's flash (LittleFS `/songs`): upload `.stepper`, list, rename, delete, storage use; 5 demo songs installed on first start + "Restore demo songs"; uploads keep the music running; setup hotspot password | ✅ `tools/test_songs.ps1` |
| G2 | Converter page: JavaScript port of `midi_to_stepper.py`, byte-identical output on the 5 songs | ✅ |
| G3 | Converter settings (assignment mode, tempo, transpose, tracks/channels, motors used, note ranges) + preview (notes per motor, timeline, listen in browser) | ✅ |
| G4 | Playlists, Play All, Shuffle, Repeat, rest between songs | ✅ |
| G5 | Several saved Wi-Fi networks, settings page, factory reset | ✅ (factory reset untested on the device) |
| G6 | Firmware update from the web page | ✅ 2026-10-21 (ESP and page over Wi-Fi; GT2560 over USB) |
| G7 | Gift-proofing: single power supply, OLED on 5 V, mounting, long-run test | power and OLED ✅; mounting and long-run test to do |
| opt. | Online library fetched by the browser (public GitHub repo); printer knob / buttons | |

### 0.0 Web page files

The page is plain files in `esp8266_player/web/`: `index.html` (markup only), `style.css`,
`app.js` (player, songs with search and "Show more", playlists, sound, settings), `convert.js`
(Convert MIDI card) and `converter.js` (MIDI → .stepper). After editing them, run
`tools/build_web.ps1`: it gzips every file in the folder into `src/web/WebAssets.h`, which the
firmware serves with `Content-Encoding: gzip` (about 23 KB in total).
Converter test: run `tools/serve.ps1` (local web server, `/ref/` = the stepper_music folder) and
open `http://localhost:8123/tools/converter_test.html`.

### 0.1 How the motors play: sound styles

The web page's **Sound style** card switches between these ways of driving the motors. A style
applies from the next note, also mid-song, is saved on the ESP (`/config/sound.txt`) and is sent
to the GT2560 again after the GT2560 restarts. **Fine-tune** changes single settings; a mix that
matches no style shows as **Custom**.

Two drive methods underneath:

- **Continuous rotation ("even")**, after jzkmath's Arduino MIDI stepper instrument: the motor
  turns at one full step per note period, so the step rate is the pitch. With the 1/16 jumpers
  that is 16 evenly spaced microsteps per period. *Grain* = how many microsteps go out together:
  1 is smoothest, 16 equals full-step driving. Level has no effect.
- **Bursts ("push")**: once per note period a burst of level × 2 microsteps, spread by the step
  spacing, with soft start and stall guard. Level = loudness. This is the stepper_music method,
  improved.

Styles since ESP 0.7.1 (all continuous rotation; in continuous rotation speed is tied to pitch,
so "fast" = one octave higher):

| Style | Grain | Octave | Character |
|---|---|---|---|
| **Smooth** (default) | 1 | 0 | smoothest, quietest; "more beautiful" |
| **Soft** | 2 | 0 | smooth, a little more body |
| **Balanced** | 4 | 0 | like 1/4 stepping; **user's favourite so far** |
| **Fast & smooth** | 1 | +1 | twice the rotation speed, smooth |
| **Fast & soft** | 2 | +1 | |
| **Fast & balanced** | 4 | +1 | (was "Bright") |
| **Smooth low** | 1 | −1 | slower, deeper |
| **Deep** | 4 | −1 | Balanced, an octave lower |

Removed after listening (2026-10-02): **Push** and **Classic** (bursts: "grinding gears"),
**Punchy** (grain 8) and **Full step** (grain 16): too hard, vibrating, grinding. Anything that
moves the rotor in jerks sounds bad. The burst code stays in the GT2560 firmware, unused, and the
page no longer shows burst settings or the Level slider.

Fast styles: notes above about F♯5 would exceed the step budget at +1 octave and are played at
their normal octave.

All styles: motors are switched off 0.4 s after their last note. Fine-tune: octave (−1/0/+1),
microsteps together (1/2/4), motor-off delay, driver microstepping (must match the STEP_SIZE
jumpers).

To do: the user picks the gift's default (Smooth or Balanced so far).

#### Style review by a separate agent (planned, not started)

The styles are still being chosen by ear, so for now they stay as they are. Later, a **separate
agent** (its own session, working only on this) reviews and updates the playing styles:

- **Input:** the user's listening notes per style and song (what sounds smooth, grinding, too
  slow, too quiet); the current styles (`esp8266_player/src/music/Sound.cpp`); the GT2560 drive
  (`gt2560_engine/src/motors/ToneGenerator.cpp`); sections 0.1 and 0.2 of this plan; test songs.
- **Rules it keeps:** continuous rotation only (bursts and grain 8/16 were rejected as
  "grinding"); speed stays tied to pitch; per-motor step budget and CPU guard stay (link safety);
  motors still switch off when silent; changes go through the Fine-tune settings first, so the
  user can try them live before they become styles.
- **What it may try:** grain/octave combinations, a short speed ramp at note start for the fast
  styles, per-motor octave (bass motors lower), per-song style memory, a different default.
- **What it delivers:** an updated style list with the reason for each change, the GT2560/ESP
  changes if any, test results (no late notes, no dropped steps at the default budget), and an
  update of section 0.1.
- **Done when:** the user has picked the gift's default and at most 2–3 alternatives remain.

### 0.2 Lessons from the motor work (2026-10-02)

- The stepper_music method (bursts ~3 µs apart) is an instant jump the rotor can't follow:
  vibration, and stalls at level 7–10.
- Moving and stopping every period sounds rough ("like strong resistance"). Continuous rotation
  (one full step per period) sounds smooth: that is what stepper instruments do.
- Every step is an interrupt. Five busy motors at level 10 used ~100% of the ATmega's time and the
  link failed, so there is a step budget per motor (24000 pulses/s) and late steps are dropped
  instead of caught up. Main-loop pauses stay at 3–7 ms.

Lessons from G4/G5 (2026-10-02):

- ESPAsyncWebServer: a route `/api/x` also answers `/api/x/anything`, and the first route
  registered wins. `/api/queue/settings` started "play all". Routes now use flat names
  (`/api/queue-settings`, `/api/playlist-delete`); no route may be another route plus `/...`.
- Several Wi-Fi networks: the scan runs before connecting (the SDK only retries one network). The
  page's own `/scan` can take the results first, so the Wi-Fi manager starts the scan again if
  needed, with a 15 s limit.

Lessons from the repo preparation (2026-10-07):

- **Lost-reply race (fixed in Gt2560Link):** the link kept only the result of the *last*
  finished request. Saving an upload pauses the ESP's loop for ~1 s; afterwards the late reply
  arrived and, in the same pass, the overdue heartbeat PING went out. Its reply replaced the
  Player's result, so the Player waited until the 8-bit sequence number came round again
  (~2 minutes): the GT2560 ran out of notes and Stop/Play were ignored. The link now keeps the
  results of the last 8 requests. Found by `test_songs.ps1` (upload while playing, then Stop).
- Demo songs are public-domain MIDI files from the Mutopia Project (`songs/demos`), converted with
  the page's own converter (`tools/convert_demos.ps1`) and packed by `tools/build_demos.ps1`.
  Other songs stay in the git-ignored `songs/private/`.
- Local values (hotspot password, player name, tool paths) live in the git-ignored `.env`;
  `tools/prepare_firmware.ps1` turns them into `src/LocalConfig.h`.

Lessons from the light and power work (2026-10-15 … 10-21):

- Fan headers aren't clean switches: the PWM FAN output leaks ~1 mA when off, which a white LED
  shows as half brightness (the eye is very sensitive to dim light). A 1 kΩ resistor across the
  LED fixes "off", but then the slow fan transistor can't dim any more.
- On a cold start the ESP calibrates its radio and draws current bursts; through the thin 5 V
  wire from the LCD header, without a capacitor, it sometimes never joined Wi-Fi until reset. A
  220 µF capacitor at VIN fixed it. A reset of the GT2560 doesn't restart the ESP; the ESP's
  `/api/info` shows the last reset reason ("Power On", "External System" = reset button).

## 1. Goal

A standalone music box that plays MIDI songs on 5 stepper motors:

- manage songs from a phone or PC over Wi-Fi (upload, rename, delete, playlists)
- play one song, Play All, or Shuffle; pause / resume / stop / next / previous
- OLED display and joystick for use without a phone
- Wi-Fi setup through its own hotspot page, with no passwords in the code
- optional sync from a GitHub song repository, optional playback from a URL
- motors always released (drivers disabled) when playback ends or anything goes wrong

### Who does what

| ESP8266 (NodeMCU) | GT2560 (ATmega2560) |
|---|---|
| Wi-Fi, web UI, config portal | Real-time timing of notes |
| microSD song storage | Stepper step generation (hardware timers) |
| MIDI parsing, note → motor mapping | Motor enable / disable, safety timeout |
| Playlists, Play All, Shuffle | Event buffer, playback clock |
| OLED + joystick | Reports status back to the ESP |
| GitHub sync, URL playback, OTA | (No Wi-Fi, no SD, no HTTP) |

The GT2560 never needs the Internet, and the ESP8266 never generates step pulses.

---

## 2. Current status

| Item | Status |
|---|---|
| Toolchain (arduino-cli, AVR + ESP8266 cores) | ✅ Working, uploads from this PC |
| GT2560 on USB (COM5, FTDI) | ✅ |
| NodeMCU on USB (COM6, CP2102) | ✅ |
| Level shifter wired and powered (HV 5 V, LV 3.3 V) | ✅ Verified with multimeter + pin test |
| ESP ↔ GT2560 serial link | ✅ **Verified: 312/312 messages each way, 0 errors, ~4 ms round trip** |
| Live monitor for both boards (`tools/monitor.ps1`) | ✅ |
| A2 protocol: frames + CRC, retries, heartbeat, 2 s safety timeout | ✅ 5000/5000 pings; corrupted frames rejected; timeout disables motors and recovers |
| A3 motor test (`test all`) | ✅ X, Y, Z, E0, E1 each enabled, toned, released |
| A4 music engine on GT2560 (timers 1/3/4/5 + Timer2 for E1, 128-note buffer, song clock) | ✅ |
| B1 ESP streams a song | ✅ Songs built into the ESP firmware for now. one owner song: 1453 notes, 77.6 s, 0 late, 0 retries |
| Console scripting for tests (`tools/console.ps1`) | ✅ |
| Level range 1–10, default 5 (higher levels stall motors on high notes) | ✅ |
| C3 OLED, first version (U8g2, software SPI): idle / playing / paused / motor test screens | ✅ Full redraw 113 ms, so while playing only the time/progress rows are sent (44 ms, once a second) |
| Pause / resume / stop | ✅ Motors released on pause and stop |
| C5 Wi-Fi manager (own code, no library): open setup hotspot `MIMIC` + captive portal page (network list, password), credentials in LittleFS `/config/wifi.txt`, auto-reconnect, hotspot reopens after 30 s (never connected) / 60 s (lost), `mimic.local` | ✅ Hotspot verified; phone setup pending user test |
| Wi-Fi reset: **hold FLASH (GPIO0) 10 s** with countdown on the OLED (RST can't be timed: the chip is off while it's held). Also `wifi forget` in the console | ✅ Code; pending user test |
| OLED brightness: contrast 255, pre-charge 0xF1, VCOMH 0x40; bold 6×13 font | ✅ Still dim on 3.3 V: power from 5 V |
| B2 web page: now playing (progress, pause/resume, stop), level slider, song list with Play, motor test, Wi-Fi settings; JSON API `/status`, `/api/*` | ✅ Tested from the PC over Wi-Fi (`tools/test_web.ps1`) |
| Link hardening for Wi-Fi traffic: GT2560 buffer 256 notes, link timeout 6 s (web server can block up to 5 s on weak Wi-Fi), retries answered from a reply cache (never run twice), song time in every note ack | ✅ 2 × full test: 0 timeouts, 0 late notes, 0 failures; ~1% retries from software serial RX errors while Wi-Fi is busy |
| Web page responsiveness: connections closed after each answer, instant button feedback, request timeouts; motor test stops a song, Play cuts a test short | ✅ ~30 ms per request |
| G1 song library (`tools/test_songs.ps1`): upload during playback keeps the music running | ✅ 70 KB in ~2.6 s, buffer stays full |
| Motor drive + sound styles (`tools/test_sound.ps1`) | ✅ styles reach the GT2560 mid-song and after a GT2560 restart |

Note: FLASH is GPIO0 (D3), so the SD card CS must not use D3 (see 4.2).
Note: software serial RX on the ESP sees ~1% bad frames while Wi-Fi is busy (recovered by retries). Moving the link to the ESP's hardware UART (C1) removes this.
Note: the OLED looked dim at 3.3 V; its on-board regulator (662K) drops that to ~3.0 V. Power VCC from the NodeMCU's VIN (5 V) instead.

Link rule learned in A2: the ESP's software serial can't receive while it transmits (interrupts are blocked during each byte to avoid bit errors). So **only one frame is in flight at a time**, and the GT2560 only answers.

### Parts on hand (2026-09-30) and revised order

- On hand: OLED (type to be confirmed), 5 steppers, printer LCD + knob. **No SD module, no buttons yet.**
- Songs stay in the ESP's internal flash (LittleFS, 2–3 MB, roughly 50–100 songs). **The SD card (C2) is optional** and only needed for a bigger library.
- The web page on the phone is the controller until physical input exists.
- Physical input (C4) may use the **printer knob (rotary encoder + click)** instead of a 5-way switch. Two checks are needed first: the LCD board must not pull the encoder lines to 5 V, and the knob must not rest in a "closed" position at boot (it would use the boot-sensitive pins D3/D4).
- Revised order: **A2 → A3 → A4 → B1 → B2 → C3 (OLED) → B3 → B4 → C5 → D → E**, then C4 (knob or buttons) and C2 (SD) when parts arrive. C1 (move link to hardware UART) is only required together with C2.

Lessons from the link work:

- The LCD ENCODER header on this board is **physically reversed** compared with common diagrams. TX1/RX1 are at the end that diagrams label GND/5V. Always confirm header pins by measuring.
- If the level shifter's HV side has no supply, signals pass weakly in one direction only. Measure HV = 5 V and LV = 3.3 V first whenever the link acts up.
- If the link stops working, check in this order:
  1. Level shifter power: HV = 5 V (from the GT2560), LV = 3.3 V (from the NodeMCU), GND shared.
  2. The two signal wires: GT2560 D18 (TX1) → HV1/LV1 → NodeMCU D5, and D19 (RX1) ← HV2/LV2 ← D6.
     Swapped wires are the most common fault; check continuity with a multimeter, power off.
  3. With both firmwares running, `ping 100` in the ESP console (`tools\console.ps1`) must answer
     100 of 100. `stat` shows bad frames / timeouts on both sides.
  (The pin-level diagnostic sketches used during bring-up, step A1, are no longer in the repo.)

---

## 3. Hardware facts (verified)

### GT2560 Rev A

- ATmega2560, 16 MHz, 256 KB flash, **8 KB RAM** (keep buffers small).
- USB serial through FTDI on Serial0. Opening the port resets the board (DTR auto-reset).
- Serial ports:
  - Serial0 (0/1): USB, keep it for uploads and debug.
  - **Serial1 (TX1 = D18, RX1 = D19): link to the ESP**, on the LCD ENCODER header.
  - Serial2 (16/17): also on the LCD ENCODER header, spare.
  - Serial3 (14/15): not wired to any connector.
- Stepper pins, from Marlin `pins_GT2560_REV_A.h` and matching your `stepper_music/config.h`:

| Motor | STEP | DIR | ENABLE (LOW = on) |
|---|---|---|---|
| X  | 25 | 23 | 27 |
| Y  | 31 | 33 | 29 |
| Z  | 37 | 39 | 35 |
| E0 | 43 | 45 | 41 |
| E1 | 49 | 47 | 48 |

- Heaters D2, D3, D4 and the bed MOSFET: firmware forces them LOW at boot. Keep heaters and thermistors disconnected for this project.
- D7 switches the **PWM FAN** header (3-pin, right edge between Z MOTOR and FAN 2; the pin at the
  board edge is +12 V, the middle pin is the switched −). FAN 1–3 are always on. D7 now drives the
  guitar light (L1).
- The PWM FAN output leaks about 1 mA when off: enough to make a white LED glow at "off". A
  **1 kΩ resistor across the LED** (or strip) takes the leak and keeps it dark. With that resistor
  the header can't dim: in-between PWM levels stay dark (tested at 490 Hz and 30 Hz), so the light
  is on/off only (decided: no dimmer).
- Stepper-driver ENABLE lines have no pull-up in the schematic, so they may float during a reset or while the bootloader runs. This is **checked in step A3**, and fixed with 10 kΩ pull-ups if needed.

### NodeMCU 0.9 (ESP-12, 4 MB flash)

- About 40–50 KB free RAM for the application. HTTPS (GitHub) needs 20–30 KB, so network jobs run only when nothing is playing.
- Boot-sensitive pins:
  - GPIO0 (D3) and GPIO2 (D4) must be HIGH at boot.
  - GPIO15 (D8) must be LOW at boot.
  - Never hold a button on these pins during power-up.
- A0 range is 0–1 V or 0–3.3 V depending on the board variant. It gets measured before designing the joystick resistor ladder.
- Your board enumerates as CP2102. Its USB-serial chip is wired to TX/RX (GPIO1/GPIO3).

---

## 4. Wiring

### 4.1 Now (steps A–B): link on D5/D6

```
GT2560 LCD ENCODER            Level shifter            NodeMCU
D18 (TX1)  ─────────────►  HV1 ═══ LV1  ─────────►  D5  (ESP RX, software serial)
D19 (RX1)  ◄─────────────  HV2 ═══ LV2  ◄─────────  D6  (ESP TX, software serial)
5V         ─────────────►  HV
                               LV   ◄─────────────  3V3
GND        ─────────────►  GND  ◄─────────────────  GND
```

The NodeMCU is now powered from the GT2560 (section 4.2). It has a diode between USB 5 V and VIN,
so USB can stay plugged in for uploads **while the 12 V supply is on**. With the 12 V supply off,
unplug the VIN wire first, or the PC's USB tries to power the GT2560's 5 V side.

### 4.2 Final: the link moves to hardware UART, and SD/OLED/joystick are added

The SD card needs D5/D6/D7 (hardware SPI), so in step C1 the link moves to the ESP's real UART:

| Function | NodeMCU pin | GPIO | Goes to |
|---|---|---|---|
| Link: ESP RX | **RX** | 3 | LV1 (from GT2560 D18 TX1) |
| Link: ESP TX | **TX** | 1 | LV2 (to GT2560 D19 RX1) |
| SD SCK | D5 | 14 | SD module SCK |
| SD MISO | D6 | 12 | SD module MISO |
| SD MOSI | D7 | 13 | SD module MOSI |
| SD CS | D8 | 15 | SD module CS. D3 is the FLASH button (Wi-Fi reset) and D0 is OLED DC. D8 must be LOW at boot: use an SD module without a pull-up on CS, and move the GT2560 reset transistor to another pin (decide at C2) |
| OLED clock (module pin D0) | D1 | 5 | 7-pin SPI SSD1306, software SPI |
| OLED data (module pin D1) | D2 | 4 | |
| OLED RES | D7 | 13 | |
| OLED DC | D0 | 16 | |
| OLED CS | — | — | Tied to GND (only device on these lines) |
| OLED VCC / GND | **5 V** / GND | | The module's own regulator makes 3.3 V; on 3V3 it is dim. 5 V from the level shifter's HV pin or NodeMCU VIN |
| Joystick (5 directions) | A0 | ADC | Resistor ladder (section 4.3) |
| GT2560 reset | D8 | 15 | 1 kΩ → NPN base; collector → GT2560 RESET (SD CARD header); emitter → GND |
| Spare | D3, D4 | 0, 2 | Keep free. D4 can carry a debug log (TX only) |

Power in the final build:

```
12 V PSU ──► GT2560 DC IN ──► on-board 5 V regulator (MP2303, 3 A)
                                   │
                                   ├─► LCD ENCODER 5V ──► NodeMCU VIN   (+ 220 µF cap at VIN, fitted)
                                   └─► level shifter HV
NodeMCU 3V3 ──► level shifter LV, SD module (if 3.3 V type), OLED VCC
```

Uploading ESP firmware over USB still works with the link connected. The GT2560 only talks when spoken to, and ignores anything that isn't a valid frame, including the ESP's boot messages and upload traffic.

### 4.3 Joystick resistor ladder (values confirmed after the A0 measurement)

One resistor from 3.3 V to A0, and each button pulls A0 toward GND through a different resistor. Starting values if A0 accepts 0–3.3 V:

| Button | Resistor to GND | ≈ Voltage |
|---|---|---|
| none | — | 3.3 V |
| UP | 0 Ω | 0.0 V |
| RIGHT | 1 kΩ | 0.3 V |
| DOWN | 2.2 kΩ | 0.6 V |
| LEFT | 4.7 kΩ | 1.05 V |
| PRESS | 10 kΩ | 1.65 V |

The pull-up to 3.3 V is 10 kΩ. Holding **PRESS at power-up = Wi-Fi config mode**. This uses A0, so it's safe at boot.

---

## 5. Firmware architecture

### 5.1 Project layout

```
stepper-music/
├── .env.example          local settings template (hotspot password, player name, tool paths)
├── docs/                 PLAN.md (this file)
├── gt2560_engine/        GT2560 firmware (Arduino sketch)
│   └── src/
│       ├── config.h      all settings, with units
│       ├── comm/         EspLink (commands from the ESP), LinkFrame (frames + CRC)
│       ├── motors/       MotorManager (enable pins), ToneGenerator (timer-driven steps)
│       ├── light/        Light (guitar light on D7, saved in EEPROM)
│       └── music/        MusicEngine (note buffer, song clock)
├── esp8266_player/       ESP8266 firmware
│   ├── web/              the web page: index.html, style.css, settings.js, app.js, convert.js, converter.js
│   └── src/
│       ├── config.h      all settings; LocalConfig.h is generated from .env (not committed)
│       ├── gt2560/       Gt2560Link (link to the GT2560), LinkFrame (same codec as the GT side)
│       ├── music/        Player, Queue (playlists), SongLibrary (LittleFS), Sound (styles), EmbeddedSongs (demos)
│       ├── web/          WebPortal (HTTP API), WebAssets.h (packed page, generated)
│       ├── wifi/         WifiManager (saved networks, setup hotspot, mDNS)
│       ├── display/      Display (OLED screens)
│       └── system/       Console (USB serial commands), Light (guitar light setting)
├── songs/demos/          public-domain demo songs (songs/private/ is ignored)
├── tools/                build and test scripts (see tools/README.md)
└── logs/                 test output (ignored)
```

Libraries:
- ESP8266 core 3.1.2 built-ins: WiFi, mDNS, DNSServer, LittleFS, SoftwareSerial
- **U8g2** (OLED, supports SSD1306 and SH1106)
- **ESP Async WebServer** 3.12.1 + **ESP Async TCP** 2.0.0 (ESP32Async); JSON is built by hand
- No extra libraries on the GT2560

### 5.2 Motor drive (GT2560 `ToneGenerator`)

- Timer1 and Timer3 run freely at 2 MHz; each motor has its own output-compare channel
  (1A, 1B, 1C, 3A, 3B) that schedules its next step. Timer4 drives the light's PWM on D7; timers
  2 and 5 are unused.
- One interrupt = one step, or one group of steps (the style's grain).
- Guards: stall guard (push mode), step budget per motor (CPU), late steps dropped, notes over
  the budget played an octave lower (continuous mode).
- Each motor's driver is switched on at its note and off after the release time.
- Settings change at run time with the `CFG` frame (section 0.1); the ESP owns the saved values.
- `.stepper` format (time_ms, motor, note, duration_ms) is the song format. `midi_to_stepper.py`
  is the reference for the browser converter (G2).
- The original LCD + SD firmware (the earlier stepper_music project) is kept outside this repo as a fallback.

### 5.3 Link protocol (both directions)

Readable text frames, so the traffic can be followed in the monitor:

```
$<TYPE>,<seq>[,<fields>...]*<CRC8 hex>\n        max 60 bytes per frame
```

- Anything that doesn't start with `$` or fails its CRC is dropped and counted. This makes the link immune to boot messages and noise.
- `seq` goes 0–255 and wraps. Replies echo the sequence number they answer.
- Link speed:
  - 57600 baud while on software serial (steps A–B)
  - 250000 baud on hardware UART (step C1 onward): 0% timing error on both chips
  - fallback 115200

As implemented (57600 baud, software serial on the ESP):

| ESP → GT2560 | Meaning | GT2560 reply |
|---|---|---|
| `PING` | Heartbeat every 500 ms, also used to poll buffer space | `PONG,<state>,<free>,<songMs>,<t0>,<t1>,<tbed>` (temperatures in 0.1 °C, −999 = no sensor) |
| `VER` | Firmware version | `VER,<version>` |
| `STAT` | Link counters | `STAT,<state>,<uptime>,<ok>,<bad>,<overflow>,<junk>,<timeouts>,<motors>` |
| `PS` | Playback status | `PS,<state>,<songMs>,<buffered>,<late>,<motors>,<level>,<repeats>,<loopGapMs>,<droppedSteps>` |
| `LOAD` | Clear buffer and song clock, state READY | `OK` |
| `N,<t>,<motor>,<note>,<dur>` | Note event | `A,<free>,<songMs>` |
| `END,<t>` | Song ends at time t | `OK` |
| `PLAY` / `PAUSE` / `RESUME` / `STOP` | Transport | `OK` |
| `LEVEL,<n>` | Burst loudness | `OK` |
| `CFG,<key>,<value>` | Drive setting: `mode group oct level spacing ramp maxfs release micro budget`; presets `classic`, `default`; `show` | `OK`, or `TUNE,...` for show |
| `TEST,<motor>,<note>,<ms>` | Test tone | `OK` |
| `LIGHT,<0-255>` | Guitar light on the PWM FAN output (D7, Timer4 PWM); saved in the GT2560's EEPROM, restored at power-up. The ESP sends only 0 or 255 (the header can't dim); 1–254 are kept for a real dimmer | `OK`, `ERR,ARG` |

| GT2560 → ESP (unrequested) | Meaning |
|---|---|
| `BOOT,<version>` | Sent once after every reset; the ESP re-sends the sound style |

Rules:
- **One frame in flight:** the ESP waits for each reply (the software serial port can't receive
  while it transmits). No reply in 100 ms → the same frame again, up to 3 tries. A repeated frame
  (same seq and type within 1 s) gets the cached reply and is never executed twice.
- **Flow control:** notes are sent while the GT2560 reports free space; playback starts after 64
  notes. Buffer: 256 notes (6–12 s of music).
- **Timing:** the GT2560 keeps the song clock; the ESP never times notes.
- **Safety timeout:** no valid frame for 6 s → playback stopped, all motors released, IDLE.
  (6 s because the ESP's web server can block for up to 5 s on a weak Wi-Fi link.)

### 5.4 GT2560 states

```
BOOT ──► IDLE ◄──────────────────────────────┐
          │ LOAD                              │ STOP / DONE / timeout / error
          ▼                                   │   (always via disableAllMotors)
        READY ──PLAY──► PLAYING ◄──RESUME── PAUSED
                          │  └──PAUSE──────────┘
                          └── END reached ─► DONE ─► IDLE
```

`disableAllMotors()` is the only function that releases motors: it stops the timers, sets STEP LOW and sets ENABLE HIGH. Every stop and error path calls it.

### 5.5 ESP player states (shown on both the OLED and the web page)

`STOPPED → LOADING → PLAYING ⇄ PAUSED → FINISHED → (next song | STOPPED)`, plus `ERROR`.

Play modes: single song, Play All (in order), Shuffle (every song once per round, no immediate repeat), and optional Repeat. A configurable rest between songs keeps your old 10 s motor cooldown.

---

## 6. Build steps (each ends with a test)

These are the original step descriptions. **Current status is in the Progress overview at the
top**; since the gift decision, stages D–F are replaced by G2–G7.

Legend: 🔧 = needs new parts, 🎵 = motors + 12 V needed.

### Stage A: link and safety (no new parts)

| Step | What | Test |
|---|---|---|
| **A1** ✅ | Wiring and raw serial link | 312/312 each way, 0 errors (done) |
| **A2** | Protocol v1: frames, CRC, `PING/PONG`, `VER`, `STAT`, heartbeat, 2 s timeout. GT2560 boots with motors disabled | 1000 PINGs with 0 losses; corrupted frames rejected and counted; unplug a data wire → GT2560 logs timeout and goes IDLE; reconnect → recovers by itself |
| **A3** 🎵 | MotorManager on GT2560: `MEN`, `MDIS`, `TEST`, `disableAllMotors()` | Each motor hums in turn (X, Y, Z, E0, E1), then turns freely by hand. **Reset check:** hold GT2560 reset with 12 V on; if any motor locks, fit the 10 kΩ EN pull-ups |
| **A4** 🎵 | MusicEngine: port timer code from `playback.cpp`, E1 on Timer2, event buffer, song clock | ESP sends a hard-coded scale; notes sound in time on all 5 motors; motors released at the end |

### Stage B: music over Wi-Fi (no new parts)

| Step | What | Test |
|---|---|---|
| **B1** 🎵 | ESP streams a `.stepper` file from its internal flash (LittleFS) with flow control | a song plays start to finish with correct tempo; `DONE` received; motors released |
| **B2** | Minimal web page (Wi-Fi password in a local `secrets.h`, not committed): status, song list, Play, Stop, motor test | Control from your phone's browser at the ESP's IP address |
| **B3** | Upload / delete / rename songs in LittleFS from the web page | Upload a song from the phone, play it, delete it |
| **B4** | Pause / Resume / Stop / Next / Previous, Play All, Shuffle, rest between songs, motors off at the end | Play All over 3 songs; Shuffle over 5 songs plays each once; after the last song all motors are free |

After stage B you already have a working Wi-Fi music box. Everything after this adds convenience.

### Stage C: local hardware (🔧 parts needed)

| Step | What | Test |
|---|---|---|
| **C1** | Move the link to hardware UART: D5 wire → RX, D6 wire → TX; 250000 baud | Rerun the A2 tests at the new speed |
| **C2** 🔧 | SD card + Storage abstraction (`/songs`, `/playlists`, `/cache`, `/config`); songs move to SD; filename validation | List, create, read, rename, delete each tested; SD removed → "SD: NOT FOUND", internal flash songs still play |
| **C3** 🔧 | OLED: startup diagnostics, Wi-Fi status, main screen, browser, now playing with time, settings, errors, sync | Every screen shown once; unplugged OLED doesn't stop anything else |
| **C4** 🔧 | Joystick: measure A0 range, calibrate ladder, debounce, short and long press | Each direction recognised 20/20 times; menu navigation and playback controls work without Wi-Fi |
| **C5** | Wi-Fi manager: hotspot `MIMIC` + setup page, saved credentials, reconnect, clear credentials (hold PRESS at boot), `mimic.local` | Configure from phone → reboot → reconnects by itself; router off/on → reconnects; clear credentials works without Wi-Fi |

### Stage D: MIDI directly (no new parts)

| Step | What | Test |
|---|---|---|
| **D1** | MIDI parser on ESP: format 0 and 1, tempo changes, running status, note on/off, velocity | For all 5 songs in `stepper_music`, event times and notes match `midi_to_stepper.py` output within 1 ms |
| **D2** | Note → motor mapping from `/config/mapping.json`: note range per motor, octave folding, transpose, invert, enable, voice allocation (round-robin / by pitch / by channel, like the Python options) | Change mapping in the web page → audible difference; notes outside a motor's range are folded instead of dropped |
| **D3** | Play `.mid` files directly (`.stepper` still supported) | Upload a `.mid` file from the phone and play it with no PC conversion |

### Stage E: online (no new parts; only after stage D is solid)

| Step | What | Test |
|---|---|---|
| **E1** | Play from URL (HTTP/HTTPS): download to `/cache`, then play. MIDI files are 10–60 KB, so this takes about a second | Paste a raw GitHub MIDI link → it plays; pull the Wi-Fi mid-download → clean error, motors off |
| **E2** | GitHub sync: `manifest.json` with name, path, size, sha; only changed files downloaded (temp file then rename); optional cleanup | Add, change and remove songs in the repo → sync result matches; second sync downloads nothing |
| **E3** | Startup sequence: SD → GT2560 → config → Wi-Fi → sync (if configured) → library → Ready, with offline mode | No Internet → "Offline mode" and local songs still play |

### Stage F: finishing

| Step | What | Test |
|---|---|---|
| **F1** | Web settings: Wi-Fi, music, playback, online, hardware (versions, motor status), system (restart ESP, restart GT2560, factory reset) | Every setting survives a reboot |
| **F2** | Recovery: ESP watchdog, GT2560 watchdog, ESP reboot mid-song, GT2560 reboot mid-song | In every case the motors end up disabled and the system recovers without USB |
| **F3** | OTA firmware update for the ESP from the web page | Update from the browser; USB flashing still works as a fallback |
| **F4** 🔧 | Final power (ESP from GT2560 5 V), mount motors on the guitar, cable tidy | Full day of Play All without a fault |

GT2560 firmware updates stay USB-only, because its bootloader only listens on the USB port.

---

## 7. Parts list

### Already have

| Part | Notes |
|---|---|
| Geeetech GT2560 Rev A | Drivers on board |
| NodeMCU ESP8266 0.9 | |
| 5 × stepper motors + cables | X, Y, Z, E0, E1 |
| 12 V power supply (from the printer) | Motors only, heaters disconnected, so it needs little current |
| Bidirectional level shifter (BSS138, 4 channels) | 2 channels used, 2 spare |
| USB cables × 2, multimeter | |
| RepRapDiscount Smart Controller (LCD + SD slot) | Not used in this project: its SD slot is built for the GT2560's 5 V signals, and SD belongs to the ESP. Kept as a fallback for the old `stepper_music` firmware |
| Printer SD card | Reused in the ESP's SD module (if ≤ 32 GB) |

### Needed

| # | Part | Qty | Needed for | What to look for |
|---|---|---|---|---|
| 1 | **SD card module (SPI) for the ESP** | 1 | C2 | **Full-size SD type**, so the SD card from the printer can be reused. A microSD module works too (then buy a microSD card). Either the plain 3.3 V type or the 5 V type with an on-board regulator + level shifter |
| 2 | **SD card** | 1 | C2 | Reuse the printer's card if it's 32 GB or smaller; reformat as FAT32. Songs are only kilobytes |
| 3 | **OLED display, I2C** | 1 | C3 | 0.96" SSD1306 128×64 (4 pins: GND, VCC, SCL, SDA), or 1.3" SH1106 (easier to read). Must run on 3.3 V (most do) |
| 4 | **5-way navigation switch** | 1 | C4 | A "5-way tactile / navigation switch module" (UP, DOWN, LEFT, RIGHT, CENTER + COM). **Not** the analog thumb joystick. 5 separate push buttons also work |
| 5 | **Resistor assortment** | 1 kit | C4, A3 | 1 kΩ, 2.2 kΩ, 4.7 kΩ, 10 kΩ, 22 kΩ at minimum; a 1/4 W kit covers everything |
| 6 | **2×5 IDC ribbon cable + 2×5 breakout board** | 1 | Now / C1 | Plugs into the LCD ENCODER header and gives labelled screw or pin terminals. Stops loose jumpers and header-orientation mistakes |
| 7 | **Dupont jumper wires** (M-F, F-F, M-M) | 1 set each | All | 10–20 cm |
| 8 | **Electrolytic capacitor 220–470 µF, 10 V or more** | 1 | F4 | ✅ 220 µF / 16 V fitted across NodeMCU VIN/GND: absorbs Wi-Fi current spikes, needed for a reliable cold start |
| 9 | **Ceramic capacitors 100 nF** | a few | C2, C3 | Next to SD module and OLED power pins |
| 10 | **Perfboard / prototype PCB + female pin headers** | 1–2 | C2 onward | A carrier board for NodeMCU, level shifter, SD, OLED, joystick ladder |
| 11 | **NPN transistor** (2N2222, 2N3904 or BC547) + 1 kΩ base resistor | 1 | F1, F2 | Lets the ESP restart the GT2560: "Restart GT2560" in the web UI, automatic recovery. Collector → RESET on the GT2560 SD CARD header, emitter → GND, base ← 1 kΩ ← NodeMCU D8 |

### Maybe needed

| # | Part | Qty | When |
|---|---|---|---|
| 12 | **10 kΩ resistors** for stepper ENABLE pull-ups | 5 | Only if the A3 reset check shows motors locking during reset (covered by the kit in #5) |
| 13 | **USB-TTL adapter, 3.3 V** (CP2102 / CH340) | 1 | Handy after C1 to read ESP debug on D4 while the USB port carries the link. Not required |
| 14 | **ESP32 DevKit** | 1 | Only if the ESP8266 runs out of memory for HTTPS sync + web UI (stage E). The plan works on the ESP8266 first |

### Nice to have for the final build

| Part | Why |
|---|---|
| **Old guitar (soundboard)** + a hardwood strip or plate | Motors mounted near the bridge through a strip or plate (not directly on the thin top); total motor weight ≈ 1.5 kg. Loosen or remove strings to avoid unwanted ringing, or keep them for the effect |
| M3 standoffs, screws, rubber feet | Mounting the boards and damping rattles |
| Heat-shrink, cable ties, spiral wrap | Tidy, reliable cabling |
| Soldering iron + solder | Perfboard carrier and final wiring |

### Shopping summary (minimum)

Full-size SD card module (reuse the printer's SD card), I2C OLED, 5-way switch module, resistor kit, 2×5 IDC breakout + ribbon, jumper wires, 470 µF capacitors, 100 nF capacitors, perfboard + headers, NPN transistor (2N2222 / 2N3904 / BC547).

---

## 8. Risks and how they're handled

| Risk | Handling |
|---|---|
| Motors energised during GT2560 reset (floating ENABLE) | Measured 2026-10-21: yes, all 5 lock for ~2 s (harmless for that time). Accepted: pull-ups on the driver modules were tried and cost a driver, so none are fitted |
| Software serial drops bytes while Wi-Fi is busy | Only used in stages A–B; CRC + sequence numbers catch it; moves to hardware UART in C1 |
| ESP8266 memory (≈ 40–50 KB) for HTTPS + web UI + SD | Network jobs only when idle; small TLS buffers; ESP32 as fallback |
| A0 voltage range unknown | Measured in C4 before choosing ladder resistors |
| SD module pull-ups interfering with boot | CS on D0, not D8 |
| Very high notes can make steppers stall | Stall guard (bursts) / octave down when over the step budget (continuous); converter can fold notes (G3) |
| Step interrupts starving the link | Step budget per motor, late steps dropped; loop gap reported in `PS` |
| Driver heat during long Play All | Rest between songs (configurable), lower driver current (trim pots), motors off when idle |
| GT2560 8 KB RAM | 256-event buffer (2 KB), fixed buffers, no String objects; 43% RAM used |
| Header orientation mistakes | Always measure 5 V/GND on a header before wiring; IDC breakout board (#6) |

---

## 9. Working method

- One step at a time. Each step ends with its test, run on the real boards, and gets reviewed before the next step starts.
- I build and upload with arduino-cli and read both serial ports myself. You can watch live with:
  `powershell -ExecutionPolicy Bypass -File tools\monitor.ps1` (from the repo folder)
  Press Ctrl+C in the monitor before each upload, because it holds the COM ports.
- The protocol and wiring docs are updated whenever they change.

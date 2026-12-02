# tools: PowerShell helpers

[← back to the main page](../README.md)

These scripts run in Windows PowerShell 5.1 with nothing to install. They use `curl.exe`, which
comes with Windows 10/11. Each `.ps1` script has a help header, which you can read with
`Get-Help .\tools\<script>.ps1 -Full`. If scripts are blocked, start them like this:

```powershell
powershell -ExecutionPolicy Bypass -File tools\monitor.ps1
```

"Wi-Fi" below means the script uses MIMIC's web API; "USB" means it opens a board's USB serial
port (GT2560 = motor board, ESP = Wi-Fi board). "ESP: USB or Wi-Fi": the script uses the ESP's
USB port if it opens, else its console and log over Wi-Fi (`/api/console`, `/api/log`), so it
also works when the NodeMCU's USB socket can't be reached; `-EspPort wifi` chooses Wi-Fi.

## Building the firmware

| Script | What it does | Talks to |
|---|---|---|
| `prepare_firmware.ps1` | **Run before compiling the ESP firmware** (after a fresh clone, after editing `.env` or the web page): writes `esp8266_player/src/LocalConfig.h` from `.env` (hotspot password, player name, `MOTOR_AVOID`, `MOTOR_LESS`), then runs `build_web.ps1` | files only |
| `build_web.ps1` | Gzips every `.html`, `.js` and `.css` file in `esp8266_player/web/` into `esp8266_player/src/web/WebAssets.h` | files only |
| `build_update.ps1` | Runs `prepare_firmware.ps1`, compiles the ESP firmware with arduino-cli and writes the update file `build\mimic-esp-<version>.bin` for **Settings → Firmware update** on MIMIC's page. `-ArduinoCli <path>` if arduino-cli is not found | files + arduino-cli |
| `DotEnv.ps1` | Shared helpers for the other scripts (not run on its own): reads `.env`, finds MIMIC's address, sends API commands with the `X-MIMIC` header, opens serial ports | — |

## Built-in songs

| Script | What it does | Talks to |
|---|---|---|
| `convert_demos.ps1` + `convert_demos.html` | Converts the built-in songs' MIDI files (`songs/demos/`, and everything below `songs/private/`) to `.stepper` with the web page's own converter and default settings, plus the per-song exceptions in `options.txt`. Starts a local server on port 8124 and opens the page in your browser; Ctrl+C when it says "Done" | files + local browser |
| `build_demos.ps1` | Packs the `.stepper` files and the built-in playlists into `esp8266_player/src/music/EmbeddedSongs.cpp` (demos) and `PrivateSongs.cpp` (your own songs, git-ignored) | files only |

How the folders and the `playlists.txt`, `options.txt` and `skip.txt` files work:
[docs/BUILD.md → Built-in songs and playlists](../docs/BUILD.md#built-in-songs-and-playlists).

## Watching and controlling the boards

| Script | What it does | Talks to |
|---|---|---|
| `monitor.ps1` | Live log of both boards (GT2560 yellow, ESP cyan), saved to `logs/gt2560.log` and `logs/esp8266.log`. Ctrl+C to stop | GT2560 USB + ESP: USB or Wi-Fi |
| `console.ps1` | Types commands into the ESP's console and prints both boards' output, e.g. `-Steps "test all\|8\|motor test done"`; `help` lists the commands. `-ResetEsp` restarts the ESP first. `-EspPort wifi -GtPort none` = over Wi-Fi only, without resetting the GT2560 | GT2560 USB + ESP: USB or Wi-Fi |
| `log_temperature.ps1` | Logs the temperature sensors with what is playing and the Wi-Fi signal, every 5 s, to `logs/temperature-<date>.csv` | Wi-Fi |
| `serve.ps1` | Local web server on http://localhost:8123 for trying the page, the converter test and the sound lab in a browser; `/ref/` serves `REFERENCE_SONG_DIR` | files only |

## Tests

| Script | What it does | Talks to |
|---|---|---|
| `test_link.ps1` | Link protocol test between the boards: startup, 1000 pings, corrupted frames, heartbeat loss (the GT2560 must stop and release the motors) and recovery | GT2560 USB (or `-GtPort none`) + ESP: USB or Wi-Fi |
| `test_web.ps1` | Web API test: play, switch songs, level, pause/resume, stop, motor test, while polling `/status` like the page | Wi-Fi + GT2560 USB (or `-GtPort none`) + ESP: USB or Wi-Fi |
| `test_songs.ps1` | Song library test: uploads (also invalid ones and one while a song plays), rename, delete, restore the built-in songs, storage use | Wi-Fi |
| `test_sound.ps1` | Sound styles: switching during a song, fine-tune, an invalid value, and a check that the GT2560 got each setting. Ends on "balanced" | Wi-Fi + ESP: USB or Wi-Fi |
| `test_stress.ps1` | A song plays while several clients poll `/status` and a 43 KB song is uploaded. The link must never drop and the GT2560's buffer never run empty | Wi-Fi + ESP: USB or Wi-Fi |
| `converter_test.html` | Checks that the browser converter gives byte-identical output to the `.stepper` files of the original Python converter in `REFERENCE_SONG_DIR`. Open it through `serve.ps1`: http://localhost:8123/tools/converter_test.html | files only |

## Sound recordings and measurements

These use the PC's microphone. **The motors play.**

| Script | What it does | Talks to |
|---|---|---|
| `motor_sweep.ps1` | Each motor plays a range of notes alone (note tester) while the microphone records; lists the notes that make the guitar rattle and suggests a `MOTOR_AVOID=` line for `.env` (about 1.5 s per note and motor). See [docs/BUILD.md → Measuring a new guitar](../docs/BUILD.md#measuring-a-new-guitar) | microphone + Wi-Fi |
| `record_audio.ps1` | Records the microphone to a WAV file (Windows' own recorder). With `-Song`, starts that song on MIMIC and stops it at the end; with several songs (`-Song "Song 1", "Song 2" -Tag before`) records one after another to `logs/sound/<song>_<tag>.wav` | microphone + Wi-Fi |
| `sound_lab.html` | Analyses a recording against the song's notes: spectrogram, notes heard, deep rumble, sound that is not a note. Through `serve.ps1`: `sound_lab.html?wav=logs/sound/x.wav&song=songs/demos/x.stepper` | files only |

## Things to know

- **The motors play during the tests and measurements**, and the tests change MIMIC's state:
  `test_songs.ps1` deletes and restores built-in songs, and `test_sound.ps1` leaves the sound
  style on "Balanced". Stop the music first.
- **One program per COM port.** Close `monitor.ps1` (Ctrl+C) and any Arduino IDE serial monitor
  before you run a test or upload firmware.
- **Opening the GT2560's USB port resets the board** (FTDI DTR auto-reset). Scripts that only
  need the ESP open only its port, so a song keeps playing; `-GtPort none` skips the GT2560 in
  `console.ps1`, `monitor.ps1`, `test_link.ps1` and `test_web.ps1`. On the NodeMCU, RTS restarts
  the ESP (over Wi-Fi: `/api/restart`): `console.ps1 -ResetEsp` uses this on purpose.
- **Settings come from `.env`** (copy `.env.example`): MIMIC's address is `PLAYER_HOST`, or
  `<PLAYER_NAME>.local` when that is empty; the reference song folder is `REFERENCE_SONG_DIR`.
  Scripts that talk to MIMIC take `-Ip` to override the address; scripts that open USB ports
  take `-GtPort` / `-EspPort` (defaults COM5 / COM6: check yours in Device Manager).
- **If `mimic.local` doesn't work** on your PC, use the IP address instead (in `PLAYER_HOST` or
  with `-Ip`). The router hands it out, so it can change. Find it on the Settings card, in
  the router's list of devices, or with `.\tools\console.ps1 -Steps "wifi|2"`.
- Every command (POST) to MIMIC must carry the header `X-MIMIC: 1`; the scripts add it
  ([why](../docs/BUILD.md#security)).
- MIMIC is often on weak Wi-Fi, so the scripts use generous timeouts. A single failed poll is
  counted, not fatal.
- If the link between the boards stops working, follow the checklist in
  [docs/WIRING.md](../docs/WIRING.md#serial-link-gt2560--nodemcu).

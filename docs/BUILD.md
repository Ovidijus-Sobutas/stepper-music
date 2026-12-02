# MIMIC: building, uploading and updating

[← back to the main page](../README.md)

Both boards are programmed from a Windows PC with **arduino-cli**: the motor board (GT2560) over
USB, the Wi-Fi board (NodeMCU ESP8266) over USB or over Wi-Fi. The helper scripts in
[`tools/`](../tools/README.md) run in Windows PowerShell 5.1 with nothing else to install.

## One-time setup on the PC

You need [arduino-cli](https://arduino.github.io/arduino-cli/). The copy that comes with
Arduino IDE 2 works too: `C:\Program Files\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe`
(`tools\build_update.ps1` finds it there by itself, or takes `-ArduinoCli <path>`).

```powershell
arduino-cli core update-index --additional-urls https://arduino.esp8266.com/stable/package_esp8266com_index.json
arduino-cli core install arduino:avr
arduino-cli core install esp8266:esp8266@3.1.2 --additional-urls https://arduino.esp8266.com/stable/package_esp8266com_index.json
arduino-cli lib install "ESP Async WebServer@3.12.1" "ESP Async TCP@2.0.0"
```

ESP Async WebServer and ESP Async TCP are the **ESP32Async** versions; they need ESP8266 core
3.1.x. The GT2560 firmware uses no extra libraries.

### Local settings (`.env`)

Values that differ from one MIMIC to the next live in `.env`, which is not in git:

1. Copy `.env.example` to `.env` (in the repo folder).
2. Edit `.env`. After every change, run `tools\prepare_firmware.ps1` and update the Wi-Fi board.

| Key | Used by | What it is |
|---|---|---|
| `WIFI_AP_PASSWORD` | Wi-Fi board firmware | Password of the setup hotspot `MIMIC`: 8–63 characters, no `"` or `\`. Print it on the card (or QR code) that goes with MIMIC: MIMIC itself has no way to show it. **Required** |
| `PLAYER_NAME` | Wi-Fi board firmware | Network name: the page opens at `http://<PLAYER_NAME>.local`. Letters, digits and `-`, at most 32. Default `mimic` |
| `MOTOR_AVOID` | Wi-Fi board firmware | Default lists of [notes each motor avoids](../README.md#motor-settings), as MIDI note numbers: `X=41,44-45;Y=62-67`. Measure them with [`tools\motor_sweep.ps1`](#measuring-a-new-guitar). Empty = every motor plays every note |
| `MOTOR_LESS` | Wi-Fi board firmware | Default motors that are used only when the other motors are busy, e.g. `Y,Z`. Empty = all motors alike |
| `PLAYER_HOST` | tools on the PC | MIMIC's address for the scripts. Empty = `<PLAYER_NAME>.local`. Put the IP here if `.local` names don't work on your PC |
| `REFERENCE_SONG_DIR` | tools on the PC | Folder with `.mid` + `.stepper` pairs made by the original Python converter, for the converter test. Empty = `songs\demos` |

`MOTOR_AVOID` and `MOTOR_LESS` are only the starting values of a new (or factory-reset) MIMIC
and of the **This guitar's defaults** button; the lists edited on the page are kept on MIMIC.

## Uploading the firmware over USB

**Connect:** switch MIMIC's 12 V supply **on** (see the USB and VIN note in
[WIRING.md](WIRING.md#power)), then connect the boards to the PC with USB cables. Find their COM
ports in Windows Device Manager → Ports: the GT2560 shows as a *USB Serial Port* (FTDI), the
NodeMCU as *Silicon Labs CP210x*. The commands below use COM5 and COM6; use your numbers.

**Close every serial monitor first** (Arduino IDE, `tools\monitor.ps1`): a COM port can be open
in only one program at a time.

**Motor board (GT2560):**

```powershell
arduino-cli compile --fqbn arduino:avr:mega:cpu=atmega2560 gt2560_engine
arduino-cli upload  --fqbn arduino:avr:mega:cpu=atmega2560 -p COM5 gt2560_engine
```

**Wi-Fi board (ESP8266):** `prepare_firmware.ps1` writes `esp8266_player/src/LocalConfig.h` from
`.env` and packs the web page into the firmware. Run it before every ESP build (without it the
build stops with "src/LocalConfig.h is missing").

```powershell
powershell -ExecutionPolicy Bypass -File tools\prepare_firmware.ps1
arduino-cli compile --fqbn esp8266:esp8266:nodemcu esp8266_player
arduino-cli upload  --fqbn esp8266:esp8266:nodemcu -p COM6 esp8266_player
```

The default flash layout is used (4 MB: 1 MB for the firmware, 2 MB for songs and settings).
You can upload to the ESP with the link wires connected: the GT2560 ignores everything that is
not a valid frame.

**Problems:** "access denied" or "port busy" means a serial monitor still has the port open. If
the ESP upload can't connect, hold its **FLASH** button while the upload starts.

## Updating over Wi-Fi (no USB)

The **Wi-Fi board and the web page** can be updated from MIMIC's own page; the web page is part
of the ESP firmware, so it is updated with it. Songs, playlists, Wi-Fi networks and settings
are kept.

1. **Make the update file** on the PC (with the [one-time setup](#one-time-setup-on-the-pc) and
   your `.env`):

   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\build_update.ps1
   ```

   It runs `prepare_firmware.ps1`, compiles, and writes `build\mimic-esp-<version>.bin`
   (600–850 KB, depending on the built-in songs). The version is `FW_VERSION` in
   `esp8266_player/src/config.h`: raise it, so you can see that the update arrived.
2. **Install it:** on MIMIC's page (Advanced), **Settings → Firmware update**, choose the
   `.bin` file, **Install update**. The music must be stopped. The upload takes 10–60 s, longer
   on weak Wi-Fi; MIMIC then installs it and restarts, and the page reloads itself when MIMIC is
   back. The installed versions are shown in the same section.

**Safe by design:** the new firmware is written next to the running one and only switched to
when it arrived complete and checked out. A broken upload (Wi-Fi drop, page closed) or a wrong
file (a song, the GT2560's firmware, anything under 100 KB) changes nothing. The `.bin` can also
be sent to whoever has MIMIC, who installs it from a phone.

**If an update fails** (the upload breaks off, or MIMIC restarts with the old version): restart
MIMIC first (**Settings → Restart / factory reset → Restart player**), so it has the most free
memory, then try again. Weak Wi-Fi makes uploads break off more often. While an update arrives,
MIMIC answers every other request (other open MIMIC pages, for example) with a short "503
Updating", so the upload gets the memory.

From a script (the size in bytes lets MIMIC check that the whole file arrived):

```powershell
curl.exe -X POST -H "X-MIMIC: 1" -F "firmware=@build\mimic-esp-<version>.bin" "http://mimic.local/api/update?size=<file size in bytes>"
```

**Not over Wi-Fi:** the **motor board (GT2560)**: its bootloader only listens on its USB port,
so changes in `gt2560_engine/` need [a USB upload](#uploading-the-firmware-over-usb). A Wi-Fi
board with firmware older than 0.12.0 (no update function yet) also needs one USB upload first.

## Updating a finished MIMIC

When there is a new version of the code, update **both boards**: the two firmwares talk to each
other, so a new version of one may need the new version of the other. Nothing on MIMIC is lost:
songs, playlists, Wi-Fi networks, the sound style, the motor settings and the light are kept.

1. **Get the new code:** `git pull` in your copy of the repo, or download it again from GitHub
   (Code → Download ZIP) and copy your `.env` into the new folder.
2. **Tools:** do the [one-time setup](#one-time-setup-on-the-pc) if this PC doesn't have it yet.
3. **Motor board:** upload over USB as in [Uploading the firmware](#uploading-the-firmware-over-usb).
4. **Wi-Fi board:** [over Wi-Fi](#updating-over-wi-fi-no-usb), or over USB.
5. **Check:** open the web page. **Settings → About this player** shows both firmware versions,
   and "GT2560" on the Settings card must say *connected*. Then unplug the USB cables.

## Built-in songs and playlists

The songs that a new MIMIC starts with, and that a factory reset or **Restore built-in songs**
brings back, are built into the Wi-Fi board's firmware. They come from two folders:

| Folder | In git? | Packed into | Built-in playlist |
|---|---|---|---|
| `songs/demos/` | yes: public-domain MIDI files, see [songs/demos/README.md](../songs/demos/README.md) | `esp8266_player/src/music/EmbeddedSongs.cpp` (committed) | **Classical**: all demo songs |
| `songs/private/` | **no** (git-ignored) | `esp8266_player/src/music/PrivateSongs.cpp` (git-ignored, generated) | one per line of `songs/private/playlists.txt` |

Without `PrivateSongs.cpp` (a fresh clone) the firmware has the demos only
(`PrivateSongsFallback.cpp` supplies an empty list).

**Your own songs** go anywhere below `songs/private/`, in sub-folders too (`.mid` or `.midi`).
The file name becomes the song name, shortened to the 23 characters MIMIC allows (the part
before " - " if the name is too long; underscores become spaces). Three optional text files
control them:

- **`songs/private/playlists.txt`**: one built-in playlist per line, `<playlist name> = <folder>`,
  for example `Favourites = favourites`. The playlist holds every MIDI file directly in
  `songs/private/<folder>/`, in file-name order. Give these files names that are already valid
  song names (at most 23 characters), or the build stops with "not built-in songs". Lines
  starting with `#` are ignored.
- **`songs/private/skip.txt`**: song names (one per line) that are left out.
- **`options.txt`** in `songs/demos/` or `songs/private/`: per-song exceptions to the Convert
  card's defaults, one line per song: `<song>: doubles=keep voices=5 transpose=-12 speed=90`.
  Keys: `doubles=keep|held|all` (Doubled notes), `voices=0|3|4|5` (Notes at once, 0 = all),
  `transpose=<semitones>`, `speed=<percent>`. Lines starting with `#` are ignored.

**To build them in:**

1. `tools\convert_demos.ps1`: converts every MIDI file with the web page's own converter and
   the Convert card's default settings (all instruments except drums, *Spread*, note range
   C2–F#6, 4 notes at once, *Skip held doubles*), plus the exceptions from `options.txt`. It
   opens a page in your browser; press Ctrl+C when the page says "Done". The demos land next to
   their MIDI files, your songs in `songs/private/built-in/`.
2. `tools\build_demos.ps1`: packs both sets and the playlists into the two `.cpp` files.
3. Build and install the Wi-Fi board's firmware ([over Wi-Fi](#updating-over-wi-fi-no-usb) or
   USB). On MIMIC, **Songs → Restore built-in songs** (Advanced) copies the new versions into the
   song list and installs the built-in playlists (a factory reset does too). New built-in songs
   are copied automatically only on the very first start.

**Space:** the firmware may be at most about 1 MB. With the 11 demos only it is about 620 KB,
which leaves roughly 350 KB for your own songs; long songs (thousands of notes) take the most.
`arduino-cli compile` prints how full it is.

## Measuring a new guitar

Which notes make the guitar rattle depends on the guitar and on each motor.
`tools\motor_sweep.ps1` measures it: every motor plays every note of a range alone (MIMIC's note
tester) while the PC's microphone records, and the script prints a suggested `MOTOR_AVOID=` line.

```powershell
powershell -ExecutionPolicy Bypass -File tools\motor_sweep.ps1                         # all motors, notes 36-90
powershell -ExecutionPolicy Bypass -File tools\motor_sweep.ps1 -Motors 1,2 -From 55 -To 70
```

- Stop the music, put the microphone near the guitar and keep the room quiet. The motors play
  for about 1.5 s per note and motor (all five motors, notes 36–90: about 7 minutes).
- Check the suggestion with the note tester (Advanced → Motor test) before you use it. Then put
  it in `.env` (the defaults of a new MIMIC) or straight into **Notes each motor avoids** on the
  page. Recordings and a CSV land in `logs\sweep-<date>\`.
- Motors that shake the guitar most can go into `MOTOR_LESS` (or get the page's checkbox "Use
  only when the other motors are busy").

## Security

MIMIC is meant for a home network. What protects it:

- **Not reachable from the internet:** it sits behind the router and asks for no open ports.
  Never forward a router port to it.
- **Only MIMIC's own page can control it.** Every command (POST) must carry the header
  `X-MIMIC: 1`, which MIMIC's page adds. Browsers don't let other websites add such a header to
  requests they send to MIMIC, so a website opened on a phone in the same Wi-Fi can't send
  commands through that browser. API requests must also be addressed to one of MIMIC's own names
  (`mimic`, `mimic.local`, and the names routers give it: `.lan`, `.home`, `.home.arpa`,
  `.localdomain`, `.fritz.box`), its IP or `192.168.4.1`, which stops websites that point their
  own name at MIMIC's IP ("DNS rebinding"). Anything else is answered with 403.
- **No login:** anyone on the same Wi-Fi can use the page (play, delete songs, change settings,
  install a firmware update). That is the usual trade-off for a home device: whoever is on the
  Wi-Fi was let in.
- The setup hotspot is protected by its password (`WIFI_AP_PASSWORD`, printed on the card that comes with MIMIC);
  saved Wi-Fi passwords are never sent out by the API.

Your own scripts that send commands must add the header too, for example
`curl.exe -X POST -H "X-MIMIC: 1" http://mimic.local/api/stop`. The whole API is listed in
[PLAN.md](PLAN.md#web-api).

## Folder layout

```
gt2560_engine/      motor board firmware (link, motors, music engine, light, thermistors). Settings: src/config.h
esp8266_player/     Wi-Fi board firmware. Settings: src/config.h
  web/              the web page (index.html, style.css, settings.js, app.js, convert.js,
                    converter.js); page settings and drop-down choices in web/settings.js
  src/LocalConfig.h            GENERATED from .env by tools/prepare_firmware.ps1 (not in git)
  src/web/WebAssets.h          GENERATED from web/ by tools/build_web.ps1 (committed, so the
                               firmware compiles without running the script; don't edit it)
  src/music/EmbeddedSongs.cpp  the demo songs (GENERATED by tools/build_demos.ps1, committed)
  src/music/PrivateSongs.cpp   your own built-in songs (GENERATED, not in git)
songs/demos/        public-domain demo songs (songs/private/ is for your own songs, not in git)
.env.example        template for your local settings (copy to .env, which is not in git)
docs/               PLAN.md (status, protocol, API, lessons), WIRING.md, BUILD.md, images/
tools/              PowerShell helpers: firmware build, serial monitor, tests (tools/README.md)
build/              update files from tools/build_update.ps1 (not in git)
logs/               output of the monitor, test and recording scripts (not in git)
```

## The MIDI converter (for developers)

The Convert card's converter is `esp8266_player/web/converter.js`, a JavaScript port of the
original Python converter (`midi_to_stepper.py`). With the clean-ups switched off (its defaults)
the output is byte-identical to the Python script's; `tools/converter_test.html` checks that
(see [tools/README.md](../tools/README.md)). The page's own defaults (note range, notes at once,
doubled notes, silent start cut, unisons, repeated-note gap) are set in `web/settings.js`.

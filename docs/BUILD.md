# MIMIC: building, uploading and updating

[← back to the main page](../README.md)

Both boards are programmed over USB from a Windows PC with **arduino-cli**. The helper scripts
in [`tools/`](../tools) run in Windows PowerShell with nothing else to install.

## One-time setup on the PC

You need [arduino-cli](https://arduino.github.io/arduino-cli/). The copy that comes with
Arduino IDE 2 works too: `C:\Program Files\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe`.

```powershell
arduino-cli core update-index --additional-urls https://arduino.esp8266.com/stable/package_esp8266com_index.json
arduino-cli core install arduino:avr
arduino-cli core install esp8266:esp8266@3.1.2 --additional-urls https://arduino.esp8266.com/stable/package_esp8266com_index.json
arduino-cli lib install "U8g2" "ESP Async WebServer@3.12.1" "ESP Async TCP@2.0.0"
```

ESP Async WebServer and ESP Async TCP are the **ESP32Async** versions. They need ESP8266 core
3.1.x. The GT2560 firmware uses no extra libraries.

**Local settings (`.env`).** They are not in git, so each copy of the project has its own:

1. Copy `.env.example` to `.env` (in the repo folder).
2. Edit `.env`: set **`WIFI_AP_PASSWORD`** (the setup hotspot's password, 8–63 characters) and,
   if you like, **`PLAYER_NAME`** (default `mimic`: the page opens at `http://<PLAYER_NAME>.local`).

## Uploading the firmware

**Connect:** switch the player's 12 V supply **on** (see the USB and VIN note in
[WIRING.md](WIRING.md#power)), then connect the boards to the PC with USB cables. Find their COM
ports in Windows Device Manager → Ports: the GT2560 shows as a *USB Serial Port* (FTDI), the
NodeMCU as *Silicon Labs CP210x*. The commands below use COM5 and COM6; use your numbers.

**Close every serial monitor first** (Arduino IDE, `tools\monitor.ps1`): a COM port can be open
in only one program.

**GT2560:**

```powershell
arduino-cli compile --fqbn arduino:avr:mega:cpu=atmega2560 gt2560_engine
arduino-cli upload  --fqbn arduino:avr:mega:cpu=atmega2560 -p COM5 gt2560_engine
```

**ESP8266:** `prepare_firmware.ps1` writes `esp8266_player/src/LocalConfig.h` from `.env` and
packs the web page into the firmware. Run it before every ESP build (without it the build stops
with "LocalConfig.h is missing").

```powershell
powershell -ExecutionPolicy Bypass -File tools\prepare_firmware.ps1
arduino-cli compile --fqbn esp8266:esp8266:nodemcu esp8266_player
arduino-cli upload  --fqbn esp8266:esp8266:nodemcu -p COM6 esp8266_player
```

The default flash layout is used (4 MB, 2 MB for songs and settings). You can upload to the ESP
with the link wires connected.

**Problems:** "access denied" or "port busy" means a serial monitor still has the port open. If
the ESP upload can't connect, hold its **FLASH** button while the upload starts.

## Updating over Wi-Fi (no USB)

The **Wi-Fi board (ESP8266) and the web page** can be updated from MIMIC's own page; the web
page is part of the ESP firmware, so it is updated with it. Songs, playlists, Wi-Fi networks and
settings are kept.

1. **Make the update file** on the PC (with the [one-time setup](#one-time-setup-on-the-pc) and
   your `.env`):

   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\build_update.ps1
   ```

   It writes `build\mimic-esp-<version>.bin` (about 600 KB; the version is `FW_VERSION` in
   `esp8266_player/src/config.h`: raise it, so you can see that the update arrived).
2. **Upload it:** on MIMIC's page, **Settings → Firmware update**, choose the `.bin` file,
   **Install update**. The music must be stopped. The upload takes 10–60 s on weak Wi-Fi.
3. **Confirm at the guitar:** the page and the screen then say *"Press the FLASH button"*.
   **Press the FLASH button** on the NodeMCU (right button next to its USB socket) **within
   60 seconds**. MIMIC installs the update and restarts, and the page reloads itself when MIMIC
   is back. The new version is shown in the same section ("Installed: Wi-Fi board …").
   Without the press, the update is dropped after 60 s and nothing changes.

**Safe by design:** the new firmware is written next to the running one and only switched to
when it arrived complete, checked out and the FLASH button was pressed. A broken upload (Wi-Fi
drop, page closed), a wrong file (a song, the GT2560's firmware) or a missing button press
changes nothing. The `.bin` can also be sent to whoever has MIMIC, who uploads it from a phone
and presses FLASH.

**Not over Wi-Fi:** the **GT2560** (motor board): its bootloader only listens on its USB port.
Changes in `gt2560_engine/` still need [a USB upload](#uploading-the-firmware). The very first
firmware with the update function (0.12.0) also has to be installed over USB once.

## Security

MIMIC is meant for a home network. What protects it:

- **Not reachable from the internet:** it sits behind the router and asks for no open ports.
  Never forward a router port to it.
- **Only MIMIC's own page can control it.** Every command (POST) must carry the header
  `X-MIMIC: 1`, which MIMIC's page adds. Browsers don't let other websites add such a header to
  requests they send to MIMIC, so a website opened on a phone in the same Wi-Fi can't send
  commands through that browser. API requests must also be addressed to MIMIC's own name or IP
  (`mimic.local`, `mimic`, router names like `mimic.lan`, its IP, `192.168.4.1`), which stops
  websites that point their own name at MIMIC's IP. Anything else is answered with 403.
- **Updates need the FLASH button:** someone who can reach MIMIC can upload a file, but it is
  only installed after a press on the FLASH button at the guitar.
- **No login:** anyone on the same Wi-Fi can use the page (play, delete songs, change settings).
  That is the usual trade-off for a home device: whoever is on the Wi-Fi was let in.
- The setup hotspot is protected by its password (`WIFI_AP_PASSWORD` in `.env`, shown on the
  screen); saved Wi-Fi passwords are never sent out by the API.

Your own scripts that send commands must add the header too, for example
`curl -X POST -H "X-MIMIC: 1" http://mimic.local/api/stop`.

## Updating a finished player

When there is a new version of the code, update **both boards**: the two firmwares talk to each
other, so a new version of one may need the new version of the other. Nothing on the player is
lost: songs, playlists, Wi-Fi networks, the sound style and the light setting are all kept.

1. **Get the new code:** `git pull` in your copy of the repo, or download it again from GitHub
   (Code → Download ZIP) and copy your `.env` into the new folder.
2. **Tools:** do the [one-time setup](#one-time-setup-on-the-pc) if this PC doesn't have it yet.
3. **Upload** to the GT2560 and then to the ESP8266 as in [Uploading the firmware](#uploading-the-firmware).
4. **Check:** after 10–20 s open the web page. **Settings → About this player** shows both
   firmware versions, and "GT2560" on the Settings card must say *connected*. Then unplug the
   USB cables.

## Built-in songs

The songs a factory reset brings back are built into the ESP firmware:

- **Demo songs:** public-domain MIDI files in [`songs/demos/`](../songs/demos). To change them,
  run `tools\convert_demos.ps1` (MIDI → `.stepper` with the page's own converter), then
  `tools\build_demos.ps1` (packs them into `esp8266_player/src/music/EmbeddedSongs.cpp`). See
  [songs/demos/README.md](../songs/demos/README.md).
- **Your own songs** go in `songs/private/`, which git ignores, so they stay out of the repo.

## Folder layout

```
gt2560_engine/      GT2560 firmware (link, motors, music engine, light). Settings: src/config.h
esp8266_player/     ESP8266 firmware. Settings: src/config.h
  web/              the web page (index.html, style.css, settings.js, app.js, convert.js,
                    converter.js, profiles.js, optimizer.js); page settings in web/settings.js
  src/LocalConfig.h     GENERATED from .env by tools/prepare_firmware.ps1 (not in git)
  src/web/WebAssets.h   GENERATED from web/ by tools/build_web.ps1 (committed, so the firmware
                        compiles without running the script; don't edit it by hand)
  src/music/EmbeddedSongs.cpp  the built-in songs (GENERATED by tools/build_demos.ps1)
songs/demos/        public-domain demo songs (songs/private/ is for your own songs, not in git)
.env.example        template for your local settings (copy to .env, which is not in git)
docs/               PLAN.md (protocol, progress, lessons), WIRING.md, BUILD.md, images/
tools/              PowerShell helpers: serial monitor, web build, hardware tests (tools/README.md)
logs/               output of the monitor and test scripts (not in git)
```

## Arrangement profiles (for developers)

The profiles in the Convert card are plain data in `esp8266_player/web/profiles.js`; the engine
is `esp8266_player/web/optimizer.js`, and the default profile is `SETTINGS.defaultProfile` in
`settings.js`. **Classic** is the original converter (motor chosen by pitch, byte-identical to
the old Python converter). `tools/optimizer_test.html` checks every profile on the demo songs.
The background research is in [research/note_stealing.md](research/note_stealing.md).

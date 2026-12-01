# MIMIC: a Wi-Fi stepper music player

MIMIC plays music on **5 stepper motors** mounted on a guitar. Each motor spins at the pitch of
its note, and the guitar body makes the sound loud. You control it from a phone or a PC in a web
browser: add MIDI songs, play songs and playlists, choose a sound style and switch the light.
It works on any Wi-Fi network and needs no app, account or internet service.

| Page | What's in it |
|---|---|
| **This page** | Setting MIMIC up and using it |
| [docs/WIRING.md](docs/WIRING.md) | The parts, the wiring between the boards, pins and power |
| [docs/BUILD.md](docs/BUILD.md) | Building the firmware, uploading it, updating a finished MIMIC, built-in songs |
| [docs/PLAN.md](docs/PLAN.md) | For developers: status, link protocol, web API, design decisions, lessons learned |
| [tools/README.md](tools/README.md) | The PowerShell helper and test scripts |

![MIMIC wiring overview](docs/images/wiring-overview.svg)

## First-time setup

1. **Switch MIMIC on.** After 10–20 seconds the little screen shows **WIFI SETUP**: MIMIC opens
   its own Wi-Fi hotspot called **`MIMIC`**. The screen also shows the hotspot's password.
2. **Join the `MIMIC` hotspot** with your phone. The setup page opens by itself. If it doesn't,
   open **http://192.168.4.1** in the browser.
3. **Choose your home Wi-Fi** and type its password. The page and the screen show the result and
   MIMIC's new address on your network (an IP address).
4. **Open MIMIC's page:** connect the phone to your home Wi-Fi again and open
   **http://mimic.local** (or the IP address). Bookmark it.

MIMIC remembers up to 5 Wi-Fi networks and joins the strongest one in range. If it can't reach
any of them for a while (30 s after switching on, 60 s after losing the connection), the
`MIMIC` setup hotspot opens again, so you can always get back in.

**If http://mimic.local doesn't open:**
- Type the whole address, including `http://`. Otherwise some browsers search the web, or try
  `https://`, which MIMIC doesn't use.
- Some Android phones, and Windows PCs on a "Public" network, don't support `.local` names. Use
  the IP address instead: it is on the screen (bottom line) and on the Settings card.
- The IP address comes from your router and can change. To keep it fixed, reserve it for the
  device named `mimic` in your router's settings ("DHCP reservation" or "address reservation").
  Many routers then also open **http://mimic**.

## Using MIMIC

At the top right, a **dot** shows that the page is live: it blinks green with every update from
MIMIC and turns red ("no answer for … s") when MIMIC hasn't answered for more than 4 seconds. There is no need to
reload: it turns green again by itself. With a temperature sensor fitted, the temperature is
shown next to it ("● live · 31 °C").

### Basic and Advanced

Below the title, **Basic / Advanced** switches the page (each browser remembers its choice):

- **Basic** is for listening: now playing, songs, playlists, the light and the connection status
  (Wi-Fi, address, motor board, temperature).
- **Advanced** adds the sound styles, adding, renaming and deleting songs, the motor test and
  motor settings, and the full settings (Wi-Fi networks, firmware update, restart and factory
  reset).

During the first-time setup (no Wi-Fi yet) the page shows Advanced by itself.

### The cards

| Card | What you can do |
|---|---|
| **Now playing** | Pause, Stop, previous and next song. Drag the **position bar** to jump within the song, or use **−10 s / +10 s**. **Play all** and **Shuffle all** (every song once per round). **Repeat** (off, all, one song) and a **pause between songs** (none, 2, 5 or 10 s) |
| **Sound style** (Advanced) | How the motors play: Smooth, Soft, Balanced, the faster *Fast & …* styles, or the deeper *Smooth low* and *Deep*. **Fine-tune** changes single settings. Changes apply from the next note, also during a song |
| **Songs** | Search and play songs. In Advanced: rename (✎), delete (✕), add songs (see below) and **Restore built-in songs** |
| **Playlists** | Make playlists from your songs and play them, in order or shuffled. MIMIC comes with the playlist **Classical** (the demo songs) |
| **Light** | Switch the light inside the guitar on or off. MIMIC remembers it, also after a power cut |
| **Motor test** (Advanced) | Plays a short tone on one motor or on all five in turn, the **note tester**, and the **notes each motor avoids** (see [Motor settings](#motor-settings)) |
| **Settings** | Wi-Fi, address, motor board and temperature status. In Advanced: saved Wi-Fi networks, *About this player* (versions, storage), **Firmware update**, restart and factory reset |

**The screen** on MIMIC shows what it is doing: "Ready" with the number of songs, the song and
time while playing, the connection to the motor board ("GT2560 OK"), and the Wi-Fi address.

### Adding songs

In Advanced mode, on the **Songs** card, choose one or more **MIDI files (`.mid`)**. The page
converts each one in the browser and shows the **Convert MIDI** card before saving:

| Option | What it does |
|---|---|
| **Song name** | Up to 23 characters: letters, digits, space and `- _ ( ) .` |
| **Instruments** | Tick the parts to play (drums are off by default) |
| **Motor assignment** | How the notes are shared between the 5 motors: *Spread* (default), *One motor per instrument*, or *By pitch* (low notes on motor X) |
| **Keep notes in range** | Notes outside the range are moved by whole octaves into it. The default **C2–F#6** keeps very deep notes (which shake the guitar) and very high ones (which the motors play an octave lower anyway) out; *Off* plays the notes as written |
| **Notes at once** | At most this many notes sound together (default **4**). Melody and bass are always kept; extra inner voices are left out, so no playing note gets cut short. *All* keeps every note, but then notes get cut |
| **Doubled notes** | The same note on two motors at once (in unison or in octaves) adds up the shaking. *Skip held doubles* (default) leaves out a doubled note when both are held; *Skip all doubles* leaves out every one; *Keep* plays them all. What sounds best depends on the song: try and listen |
| **Transpose** | Moves the whole song up or down (−12 to +12 semitones) |
| **Speed** | 50–200 % of the original tempo |

The **piano roll** shows the result, coloured by motor, with the number of notes. **Listen**
plays a preview in the browser. Then **Add to player**. MIMIC holds roughly 50–100 songs,
depending on their length. Ready-made `.stepper` files can be added directly too.

### Motor settings

The guitar body rattles or shakes at some notes, and which notes depends on the guitar and on
each motor. In Advanced mode, the **Motor test** card helps:

- **Note tester:** choose a motor (or **all motors**, which plays the note on all five at once),
  a note (C1–C8) and a length (1–3 s), then **Play**. ◀ ▶ step one note down or up and play it.
  **Mark as rattling** puts the note on that motor's avoid list on MIMIC (press it again to
  unmark).
- **Notes each motor avoids:** one list per motor, as MIDI note numbers (60 = middle C), for
  example `41, 44-47`. While a song plays, a note that its motor avoids goes to another free
  motor that plays it cleanly (the least used one, which also spreads the heat). Songs need no
  new conversion. The checkbox at the top turns this on or off; **This guitar's defaults**
  restores the lists built into the firmware.
- **Use only when the other motors are busy:** tick this for motors that shake the guitar the
  most. They then only play when every other motor is busy.

Press **Save**; the changes apply from the next song.

## Restarting and resetting

![The NodeMCU's RST and FLASH buttons](docs/images/nodemcu-buttons.svg)

The two small buttons next to the USB socket of the **Wi-Fi board** (the NodeMCU) are for this.
With the USB socket towards you, **FLASH is the right button** and RST the left one.

| What | How | What is kept |
|---|---|---|
| **Restart** | Press **RST** once, or on the page **Settings → Restart / factory reset → Restart player** | everything |
| **Wi-Fi reset** | Hold **FLASH** for **10 seconds**. The screen counts down; let go early to cancel. MIMIC forgets all Wi-Fi networks and opens the `MIMIC` setup hotspot | songs, playlists, sound style, motor settings, light |
| **Factory reset** | On the page: **Settings → Restart / factory reset → Factory reset** | nothing: songs, playlists, Wi-Fi networks and settings are erased. The built-in songs come back and the setup hotspot opens, as when MIMIC was new |

**New Wi-Fi (moving house, new router or password)**, try in this order:

1. **Nothing to press:** when MIMIC can't reach any of its saved networks, it opens the `MIMIC`
   setup hotspot by itself (about 30 s after switching on). Do the
   [first-time setup](#first-time-setup) again.
2. **From the page**, while MIMIC is still on a known Wi-Fi: **Settings → Wi-Fi networks** adds
   or removes networks, or **Forget all networks**.
3. **If both fail:** hold **FLASH** for 10 seconds, then do the first-time setup again.

A factory reset is only needed to start completely fresh.

## Updating MIMIC

MIMIC has two boards, and they are updated in different ways. Songs, playlists, Wi-Fi networks
and settings are kept in both cases.

| What changed | How to update | Cable? |
|---|---|---|
| **Wi-Fi board and web page** (`esp8266_player/`) | Make the update file on a PC with `tools\build_update.ps1`, then on MIMIC's page: **Settings → Firmware update** → choose the `.bin` → **Install update**. MIMIC installs it, restarts, and the page reloads itself | **No**, over Wi-Fi (or over USB) |
| **Motor board** (`gt2560_engine/`: motors, light, temperature) | Upload with arduino-cli over the GT2560's USB port | **Yes**, USB |

A firmware update over Wi-Fi is safe to try: the new version is only switched to when the file
arrived complete and checked out. A broken upload or a wrong file changes nothing.

Step-by-step instructions, the one-time PC setup and what to do when an upload fails are in
**[docs/BUILD.md](docs/BUILD.md)**: [updating over Wi-Fi](docs/BUILD.md#updating-over-wi-fi-no-usb),
[uploading over USB](docs/BUILD.md#uploading-the-firmware-over-usb),
[updating both boards](docs/BUILD.md#updating-a-finished-mimic) and
[how MIMIC is protected on the network](docs/BUILD.md#security).

## Good to know

- **Weak Wi-Fi** makes the page slow or briefly "not responding". The Wi-Fi antenna is the gold
  zig-zag at the end of the NodeMCU's metal module: keep it away from the motors and wires, near
  the guitar's soundhole or edge. The music itself never stutters: MIMIC plays the songs from
  its own memory.
- **Motors get warm** during long sessions. They are switched off between notes and songs, and
  a pause between songs (Now playing card) gives them a rest.
- **Built-in songs:** a factory reset (or **Restore built-in songs**) brings back the songs built
  into the firmware. Firmware built from this repository comes with the public-domain demo songs
  in [songs/demos](songs/demos/README.md). For other built-in songs, contact the creator through
  this project's GitHub page.

## Under the hood

Two boards share the work:

- **Motor board: GT2560 Rev A** (a 3D-printer board with an ATmega2560). It times the notes and
  makes the step pulses for the 5 motors (X, Y, Z, E0, E1), switches the light and reads the
  temperature sensor. Firmware: [`gt2560_engine/`](gt2560_engine).
- **Wi-Fi board: NodeMCU ESP8266.** Wi-Fi, the web page, the song storage, the screen, the
  playlists and the choice of motor for each note. It streams the notes to the motor board over
  a serial link. Firmware: [`esp8266_player/`](esp8266_player).

The MIDI conversion runs in the browser (`esp8266_player/web/`), so MIMIC only stores and plays
finished songs. The **demo songs** are public-domain classical pieces from the
[Mutopia Project](https://www.mutopiaproject.org) (sources in
[songs/demos/README.md](songs/demos/README.md)).

## License

The code is released under the [MIT License](LICENSE). The demo songs in `songs/demos/` are
public domain (see their README). The diagrams in `docs/images/` were drawn for this project.

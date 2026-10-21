# MIMIC: a Wi-Fi Stepper Music Player

MIMIC plays music on **5 stepper motors** mounted on a guitar. Each motor spins at the pitch of
its note, and the guitar body makes them loud. You control it from a phone or a PC in a web
browser: add MIDI songs, play songs and playlists, pick a sound style and switch the light.
It works on any Wi-Fi network and needs no app, account or internet service.

| Page | What's in it |
|---|---|
| **This page** | Setting it up and using it |
| [docs/WIRING.md](docs/WIRING.md) | The parts, the wiring between the boards, pins and power |
| [docs/BUILD.md](docs/BUILD.md) | Building the firmware, uploading it, and updating a finished player |
| [docs/PLAN.md](docs/PLAN.md) | The project plan: protocol, design decisions, progress, lessons |
| [tools/README.md](tools/README.md) | The PowerShell helper and test scripts |

![MIMIC wiring overview](docs/images/wiring-overview.svg)

## First-time setup

1. **Switch it on.** After 10–20 seconds the little screen shows the setup screen: MIMIC opens
   its own Wi-Fi hotspot called **`MIMIC`**. The screen shows the hotspot password.
2. **Join the `MIMIC` hotspot** with your phone. The setup page opens by itself. If it doesn't,
   open **http://192.168.4.1** in the browser.
3. **Choose your home Wi-Fi** and type its password. The screen shows the result and MIMIC's new
   address (an IP address like `192.168.1.177`).
4. **Open MIMIC's page:** reconnect the phone to your home Wi-Fi and open that address, or
   **http://mimic.local**. Bookmark it.

MIMIC remembers up to 5 Wi-Fi networks (Settings card) and joins the strongest one in range.
If none of them can be reached for a while, the `MIMIC` setup hotspot opens again, so you can
always get back in.

**If `http://mimic.local` doesn't open:**
- Type the whole address, including `http://`. Some browsers search the web otherwise, or try
  `https://`, which MIMIC doesn't use.
- Some Android phones and Windows PCs on a "Public" network don't support `.local` names. Use the
  IP address instead: it is on the screen (bottom line) and on the Settings card.
- The IP address comes from your router and can change. To keep it fixed, reserve it for the
  device named `mimic` in your router's settings ("DHCP reservation" or "address reservation").
  Many routers then also open **http://mimic**.

## Using MIMIC

At the top right, a **dot** shows that the page is live: it blinks green with every update
from MIMIC and turns red ("no answer for 8 s") when MIMIC can't be reached. No need to reload:
it turns green again by itself. With a temperature sensor fitted, the temperature is shown next
to it ("● live · 31 °C").

The web page has a few cards, from top to bottom:

| Card | What you can do |
|---|---|
| **Now playing** | Pause, Stop, previous and next song; **Play all** and **Shuffle all**; Repeat (off, all, one) and a pause between songs |
| **Sound style** | How the motors play: Smooth, Soft, Balanced, faster or deeper styles. *Fine-tune* changes single settings. Changes apply from the next note, also during a song |
| **Songs** | Search, play, rename (✎) and delete (✕) songs; add new ones (see below); "Restore demo songs" |
| **Playlists** | Make playlists from your songs and play them |
| **Light** | Switch the light inside the guitar on (green button) or off (red button). MIMIC remembers it, also after a power cut |
| **Motor test** | Plays a short tone on one motor or all five, to check them |
| **Settings** | Wi-Fi status and saved networks, *About this player* (versions, storage), **firmware update** (install a new version over Wi-Fi, see [docs/BUILD.md](docs/BUILD.md#updating-over-wi-fi-no-usb)), restart and factory reset |

**The screen** shows what MIMIC is doing: "Ready" with the number of songs, the song and time
while playing, the connection to the motor board ("GT2560 OK"), and the Wi-Fi address.

### Adding songs

On the **Songs** card, choose a **MIDI file (`.mid`)**. The page converts it in the browser and
shows the **Convert MIDI** card before saving:

- **Instruments:** tick the parts to play (drums are off by default).
- **Profile:** how the notes are shared between the 5 motors. The **Rotate** profiles give each
  new note to the next free motor in turn, so all motors share the work and the heat evenly.
  They differ only when all 5 motors are busy: skip the new note (*Rotate*, the default), stop
  the longest playing note, stop the one ending soonest, or the piano-like *Natural*. The
  *Plucked*, *Detached* and *Fading* profiles make notes shorter, with small gaps, like a
  plucked instrument. **Compare all profiles** saves one copy per profile, so you can listen and
  keep the one you like.
- **Keep notes in range**, **Transpose** and **Speed** adjust the song; the piano roll shows the
  result, and **Listen** plays a preview in the browser.

Then **Add to player**. MIMIC holds roughly 50–100 songs. Ready-made `.stepper` files can be
added directly too.

## Resetting

![The NodeMCU's RST and FLASH buttons](docs/images/nodemcu-buttons.svg)

The two small buttons next to the USB socket of the **NodeMCU** (the small Wi-Fi board) do
this. With the USB socket towards you, **FLASH is the right button** and RST the left one.

| Button | What it does | What is kept |
|---|---|---|
| **RST**, press once | Restarts MIMIC | everything |
| **FLASH**, hold **10 seconds** | **Forgets all Wi-Fi networks** and opens the `MIMIC` setup hotspot. The screen counts down; let go early to cancel | songs, playlists, sound style, light |
| **FLASH**, press once *while the screen says FIRMWARE UPDATE* | **Installs an uploaded update** (see [Updating MIMIC](#updating-mimic)). The Wi-Fi reset is off meanwhile | everything |
| **Factory reset** (web page: Settings → Restart / factory reset) | Erases everything: your songs, playlists, Wi-Fi networks and settings. The built-in songs come back and the setup hotspot opens, as when MIMIC was new | only the built-in songs |

Use **FLASH** after moving house or changing the Wi-Fi password, then do the
[first-time setup](#first-time-setup) again. A factory reset is only needed to start completely
fresh.

## Updating MIMIC

MIMIC has two boards, and they are updated in different ways. Songs, playlists, Wi-Fi networks
and settings are kept in both cases.

| What changed | How to update | Cable? |
|---|---|---|
| **Wi-Fi board and web page** (`esp8266_player/`) | Make the update file on a PC with `tools\build_update.ps1`, then on MIMIC's page: **Settings → Firmware update** → choose the `.bin` → **Install update**, and **press the FLASH button** on MIMIC within 60 s to confirm. MIMIC restarts and the page reloads itself | **No**, over Wi-Fi |
| **Motor board** (`gt2560_engine/`: motors, light, temperature) | Upload with arduino-cli over the GT2560's USB port | **Yes**, USB |

Step-by-step instructions, the one-time PC setup and what to do when an upload fails are in
**[docs/BUILD.md](docs/BUILD.md)**:
[updating over Wi-Fi](docs/BUILD.md#updating-over-wi-fi-no-usb),
[uploading over USB](docs/BUILD.md#uploading-the-firmware) and
[updating both boards](docs/BUILD.md#updating-a-finished-player).

A firmware update over Wi-Fi is safe to try: the new version is only switched to when it arrived
complete, checked out and the FLASH button was pressed. A broken upload, a wrong file or no
button press changes nothing. How MIMIC is protected on the network:
[docs/BUILD.md → Security](docs/BUILD.md#security).

## Good to know

- **Weak Wi-Fi** makes the page slow or briefly "not responding". The Wi-Fi antenna is the gold
  zig-zag at the end of the NodeMCU's metal module: keep it away from the motors and wires,
  near the guitar's soundhole or edge. The music itself never stutters: the songs play from
  MIMIC's own memory.
- **Motors get warm** during long sessions. They are switched off between notes and songs, and
  a pause between songs (Now playing card) gives them a rest.
- **Built-in songs:** a factory reset brings back the built-in songs. The original MIMIC has more
  built-in songs than the public-domain demos in this repo; they are not part of the repo, and
  firmware built from it comes with the demos only. For those songs, contact the creator,
  [Ovidijus Sobutas on GitHub](https://github.com/Ovidijus-Sobutas).

## Under the hood

Two boards share the work:

- **GT2560 Rev A** (a 3D-printer board, ATmega2560): times the notes and makes the step pulses
  for the 5 motors. It also switches the light. Firmware: [`gt2560_engine/`](gt2560_engine).
- **NodeMCU ESP8266**: Wi-Fi, the web page, the song storage, the screen and the playlists. It
  streams the notes to the GT2560 over a serial link. Firmware: [`esp8266_player/`](esp8266_player).

The MIDI conversion runs in the browser (`esp8266_player/web/`), so MIMIC only stores and plays
finished songs. The **demo songs** are public-domain classical pieces from the
[Mutopia Project](https://www.mutopiaproject.org) (sources and licenses in
[songs/demos/README.md](songs/demos/README.md)).

## License

The code is released under the [MIT License](LICENSE) © 2026 Ovidijus Sobutas. The demo songs
in `songs/demos/` are public domain (see their README). The diagrams in `docs/images/` were drawn
for this project.

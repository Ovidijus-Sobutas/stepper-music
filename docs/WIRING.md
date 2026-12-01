# MIMIC: parts and wiring

[← back to the main page](../README.md)

![MIMIC wiring overview](images/wiring-overview.svg)

MIMIC has two boards: the **motor board** (GT2560) drives the motors and the light, the
**Wi-Fi board** (NodeMCU ESP8266) runs the web page, the songs and the screen. They talk over a
serial link through a level shifter, and one 12 V supply powers everything.

## Parts

| Part | Notes |
|---|---|
| Geeetech **GT2560 Rev A** (ATmega2560): the motor board | Stepper drivers (A4988 / HR4988) on board. **STEP_SIZE jumpers set to 1/16** (all three fitted; the page's *Driver microstepping* setting must match) |
| **NodeMCU ESP8266** 0.9 (ESP-12, 4 MB flash, CP2102 USB): the Wi-Fi board | |
| **5 stepper motors** (NEMA 17) | In the X, Y, Z, E0 and E1 driver sockets. They are identical |
| **BSS138 bidirectional level shifter**, 4 channels | 5 V (GT2560) ⇄ 3.3 V (ESP); 2 channels used |
| **0.96" SSD1306 128×64 OLED**, 7-pin SPI | The screen |
| **12 V power supply**, about 5 A | Into the GT2560's DC input |
| **220 µF electrolytic capacitor**, 16 V (10 V or more) | Across VIN and GND at the NodeMCU |
| **12 V LED** or LED strip (the light inside the guitar) + **1 kΩ resistor** | On the PWM FAN header |
| *Optional:* **100 kΩ NTC thermistor** (a 3D-printer temperature sensor) | In the T0 socket, for the temperature shown on the page |

The printer board's heater outputs are never used: the firmware keeps them off.

## Before you connect anything

- The GT2560's **LCD ENCODER header is physically reversed** compared with many diagrams on the
  internet: TX1/RX1 are at the end that those diagrams label GND/5V. **Measure 5 V and GND with
  a multimeter** before connecting anything to it.
- Keep the boards switched off while wiring.

## Serial link: GT2560 ⇄ NodeMCU

The boards talk over a serial link (57600 baud, framed text with a checksum; see
[PLAN.md](PLAN.md#link-protocol)). The GT2560 uses Serial1 on its LCD ENCODER header; the ESP
uses a software serial port on D5/D6. The level shifter is needed because the GT2560 works with
5 V signals and the ESP with 3.3 V.

| GT2560 (LCD ENCODER header) | Level shifter | NodeMCU | Role |
|---|---|---|---|
| D18 (TX1) | HV1 ⇄ LV1 | D5 | GT2560 sends, ESP receives |
| D19 (RX1) | HV2 ⇄ LV2 | D6 | ESP sends, GT2560 receives |
| 5V | HV | — | 5 V side of the shifter |
| — | LV | 3V3 | 3.3 V side of the shifter |
| GND | GND | GND | shared ground |

If the link stops working ("GT2560 NOT CONNECTED" on the screen), check in this order:

1. The shifter's power: HV = 5 V (from the GT2560), LV = 3.3 V (from the NodeMCU), GND shared.
   Without HV, signals pass weakly in one direction only.
2. The two signal wires: swapped wires are the most common fault. Check continuity with a
   multimeter, power off.
3. With both firmwares running, type `ping 100` in the ESP's USB console
   (`tools\console.ps1 -Steps "ping 100|10"`): it must answer 100 of 100. `stat` shows bad frames
   and timeouts on both sides.

## Power

- One **12 V supply** into the GT2560's **DC IN**. It powers the motors, the light and, through
  the GT2560's 5 V regulator, everything else.
- **NodeMCU:** a wire from the **5V pin of the LCD ENCODER header** to the NodeMCU's **VIN**, and
  a **GND wire** from the same header to the NodeMCU's GND, twisted together.
- **220 µF capacitor** across **VIN (+, long leg)** and **GND (−, striped side)**, right at the
  NodeMCU. Without it, the ESP sometimes doesn't join the Wi-Fi after switching on.
- The level shifter's HV side and the OLED also take their 5 V from there (see below).

**USB and VIN together:** the NodeMCU has a diode between its USB 5 V and VIN, so a USB cable can
be plugged in while the 12 V supply is **on**. With the 12 V supply **off**, unplug the VIN wire
first, or the PC's USB port tries to power the GT2560.

## OLED screen

![OLED wiring](images/oled-wiring.svg)

| OLED pin | NodeMCU pin | What it is |
|---|---|---|
| GND | GND | ground |
| VCC | **VIN (5 V)** | power: the module has its own 3.3 V regulator (on 3V3 it gets too little and is dim) |
| D0 | D1 | clock |
| D1 | D2 | data |
| RES | D7 | reset |
| DC | D0 | data / command |
| CS | GND | chip select, always on |

The screen is driven by software SPI; the pins are set in `esp8266_player/src/config.h`.

## Motors

The 5 motors plug into the X, Y, Z, E0 and E1 driver sockets. The direction doesn't matter. The
driver current is set with the small trimmers on the drivers (about 0.65 V Vref here); for music
a moderate setting is enough, and the drivers and motors run cooler. Every driver is switched
off 0.4 s after its last note.

During a reset of the GT2560 (and for about 2 s at power-on) the driver ENABLE lines float, so
all five motors briefly lock. This is harmless. Don't solder pull-up resistors onto the plug-in
driver modules: it was tried and cost a driver.

## Light

The light is a **12 V LED** (or LED strip) on the GT2560's **PWM FAN** header: the 3-pin header
on the right edge, between Z MOTOR and FAN 2. The pin at the **board edge is +12 V**, the
**middle pin is the switched −** (pin D7). FAN 1, FAN 2 and FAN 3 are always on and can't be
switched.

Solder a **1 kΩ resistor across the LED** (one leg on +, one on −). The header leaks about 1 mA
when it is off, which would make the LED glow; the resistor takes that current. The light is
on/off only: with the resistor, this header can't dim it.

## Temperature sensor (optional)

A **100 kΩ NTC thermistor** (the usual 3D-printer temperature sensor) in one of the GT2560's
thermistor sockets (**T0**, T1 or the bed socket) measures the temperature where you put it:
taped to a driver heatsink, a motor, or just inside the guitar. The web page shows it at the top
next to "live" (for example "● live · 31 °C") and on the Settings card. Only the sensor inputs
are used: the heater outputs stay off.

## Pin summary

| Board | Pin | Used for |
|---|---|---|
| GT2560 | D18 (TX1) / D19 (RX1), LCD ENCODER header | link to the ESP (Serial1, 57600 baud) |
| GT2560 | X, Y, Z, E0, E1 driver sockets | the 5 motors, STEP / DIR / ENABLE: X 25/23/27, Y 31/33/29, Z 37/39/35, E0 43/45/41, E1 49/47/48 (ENABLE is active LOW) |
| GT2560 | D7 (PWM FAN header) | the light |
| GT2560 | A8, A9, A10 (T0, T1, bed thermistor sockets) | temperature sensors (optional) |
| GT2560 | D2, D3, D4 (heaters) | not used: held LOW |
| GT2560 | USB (Serial0, 115200 baud) | uploads and the debug log |
| NodeMCU | D5 (receive) / D6 (send) | link to the GT2560 (software serial) |
| NodeMCU | D1, D2, D7, D0 | OLED clock, data, reset, data/command |
| NodeMCU | D3 / GPIO0 (FLASH button) | hold 10 s: forget all Wi-Fi networks |
| NodeMCU | VIN / GND | 5 V power from the GT2560 |
| NodeMCU | USB (115200 baud) | uploads, debug log and test console |

The firmware settings for all of these are in `gt2560_engine/src/config.h` and
`esp8266_player/src/config.h`.

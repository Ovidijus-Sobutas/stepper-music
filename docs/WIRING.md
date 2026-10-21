# MIMIC: parts and wiring

[← back to the main page](../README.md)

![MIMIC wiring overview](images/wiring-overview.svg)

## Parts

| Part | Notes |
|---|---|
| Geeetech **GT2560 Rev A** (ATmega2560) | Stepper drivers on board. **STEP_SIZE jumpers set to 1/16** (the web page's *Driver microstepping* setting must match) |
| **NodeMCU ESP8266** 0.9 (ESP-12, 4 MB flash, CP2102 USB) | |
| **5 stepper motors** (NEMA 17) | On the X, Y, Z, E0 and E1 driver sockets. They are identical; the music is shared between them evenly |
| **BSS138 bidirectional level shifter**, 4 channels | 5 V (GT2560) ⇄ 3.3 V (ESP); 2 channels used |
| **0.96" SSD1306 128×64 OLED**, 7-pin SPI | |
| **12 V power supply**, about 5 A | Into the GT2560's DC input |
| **220 µF electrolytic capacitor**, 10 V or more | Across VIN and GND at the NodeMCU |
| **12 V LED** (light inside the guitar) + **1 kΩ resistor** | On the PWM FAN header |

The heaters and thermistors of the printer board are **not connected**, and the firmware keeps
the heater outputs off.

## Before you connect anything

- The GT2560's **LCD ENCODER header is physically reversed** compared with many diagrams on the
  internet. **Measure 5 V and GND with a multimeter** before connecting anything to it.
- Keep the boards switched off while wiring.

## Serial link: GT2560 ⇄ NodeMCU

The boards talk over a serial link (57600 baud, framed text with a checksum). The GT2560 uses
Serial1 on its LCD ENCODER header; the ESP uses pins D5/D6. The level shifter is needed because
the GT2560 works with 5 V signals and the ESP with 3.3 V.

| GT2560 (LCD ENCODER header) | Level shifter | NodeMCU | Role |
|---|---|---|---|
| D18 (TX1) | HV1 ⇄ LV1 | D5 | ESP receives |
| D19 (RX1) | HV2 ⇄ LV2 | D6 | ESP sends |
| 5V | HV | — | 5 V side of the shifter |
| — | LV | 3V3 | 3.3 V side of the shifter |
| GND | GND | GND | shared ground |

If the link stops working, check in this order: the shifter's power (HV = 5 V, LV = 3.3 V),
then the two signal wires (swapped wires are the most common fault), then the link test in the
ESP console (`ping 100` must answer 100 of 100). More in [PLAN.md](PLAN.md) ("Lessons from the
link work").

## Power

- One **12 V supply** into the GT2560's **DC IN**. It powers the motors, the light and, through
  the GT2560's 5 V regulator, everything else.
- **NodeMCU:** a wire from the **5V pin of the LCD ENCODER header** to the NodeMCU's **VIN**, and
  a **GND wire** from the same header to the NodeMCU's GND, twisted together.
- **220 µF capacitor** across **VIN (+, long leg)** and **GND (−, striped side)**, right at the
  NodeMCU. Without it, the ESP sometimes doesn't join the Wi-Fi after switching on.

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

The pins are set in `esp8266_player/src/config.h`.

## Motors

The 5 motors plug into the X, Y, Z, E0 and E1 sockets. The direction doesn't matter. The
driver current is set with the small trimmers on the drivers; for music a moderate setting is
enough (they run cooler).

## Light

The light is a **12 V LED** on the GT2560's **PWM FAN** header: the 3-pin header on the right
edge, between Z MOTOR and FAN 2. The pin at the **board edge is +12 V**, the **middle pin is the
switched −**. (FAN 1, FAN 2 and FAN 3 are always on and can't be switched.)

Solder a **1 kΩ resistor across the LED** (one leg on +, one on −). The header leaks a little
current when it is off, which would make the LED glow; the resistor takes that current. The
light is on/off only: this header can't dim it.

## Temperature sensor (optional)

A **100 kΩ NTC thermistor** (the usual 3D-printer temperature sensor) in one of the GT2560's
thermistor sockets (**T0**, T1 or the bed socket) measures the temperature where you put it:
taped to a driver heatsink, a motor, or just inside the guitar. The web page shows it at the top
next to "live" (for example "● live · 31 °C"). Only the sensor inputs are used: the heater
outputs stay off.

## Pin summary

| Board | Pin | Used for |
|---|---|---|
| GT2560 | D18 / D19 (Serial1) | link to the ESP |
| GT2560 | X, Y, Z, E0, E1 drivers | the 5 motors (STEP / DIR / ENABLE: 25/23/27, 31/33/29, 37/39/35, 43/45/41, 49/47/48) |
| GT2560 | D7 (PWM FAN header) | the light |
| GT2560 | A8, A9, A10 (T0, T1, bed thermistor sockets) | temperature sensors (optional) |
| NodeMCU | D5 / D6 | link to the GT2560 (software serial) |
| NodeMCU | D1, D2, D7, D0 | OLED clock, data, reset, data/command |
| NodeMCU | D3 (FLASH button) | hold 10 s: forget Wi-Fi |
| NodeMCU | VIN / GND | 5 V power from the GT2560 |

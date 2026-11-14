# Supported hardware

MEKNOVIA has no list of "supported boards". What it can do for a given chip depends on three separate things, each with its own coverage.

| Capability | How far it reaches |
|---|---|
| **Build** (compile firmware) | Any chip that an Arduino core, a PlatformIO platform, or the installed native tools can target. Anything else: you write the steps by hand |
| **Upload from the browser** | The chips below |
| **Run in the emulator** | The chips below |

## Upload from the browser

| Board family | Chip | Protocol | Reads back? |
|---|---|---|---|
| Arduino Uno, Nano, Pro Mini | ATmega328P, 328, 168, 88 (and P variants) | STK500 v1 | yes |
| Arduino Mega 2560 | ATmega2560 | STK500 v2 | yes |
| Arduino Leonardo, Micro, Pro Micro | ATmega32U4 | AVR109 (Caterina) | yes |
| ESP32 family | ESP32, -S2, -S3, -C3, -C6, -H2 and others | Espressif ROM bootloader (esptool-js) | the chip's MD5 of what it stored |
| Raspberry Pi Pico | RP2040 | UF2 drive | **no**: copied, not verified |
| STM32 (F0, F1, F3, F4, F7, G0, G4, L0, L1, L4, H7) | by series | ST serial bootloader (needs a USB-serial adapter and BOOT0) | yes |

Every method identifies the chip first and refuses on a mismatch. The STM32 check is by **series**, so it catches the wrong family, not the wrong part within a family.

**Not covered:** boards that need a debug probe (ST-Link, J-Link, SWD, JTAG), STM32 over USB DFU, ESP8266, RP2350, nRF, ATtiny, retro hardware. Follow the written steps for these.

{% hint style="warning" %}
These uploaders are tested against simulated bootloaders, not yet broadly on real boards. If one fails, nothing is claimed and the message says what was seen.
{% endhint %}

## Emulators

| Chip | Engine | Good for |
|---|---|---|
| ATmega328P family | avr8js | GPIO, timers, Serial: LED blink, button logic, serial output |
| RP2040 | rp2040js | GPIO, timers, UART, **USB serial**. Real arduino-pico programs run |
| 8051 / 8052 | MEKNOVIA's 8051 core | the full instruction set, ports, timers 0–2, UART, interrupts. Tested on SDCC output |
| 6502 | MEKNOVIA's 6502 core, Ben Eater-style computer | documented NMOS opcodes, decimal mode, VIA ports and ACIA serial out. Tested on ca65/ld65 output |
| Z80 | MEKNOVIA's Z80 core, RC2014-style computer | documented instructions incl. IX/IY, interrupts, ACIA serial out and digital outputs. Tested on SDCC output (printf, recursion, 32-bit maths) |

Nothing else is emulated yet: ESP32, STM32, the Mega 2560 and Leonardo, ATtiny, Z80, 6502, PIC. For those the **Flow** view still works, and you test on the real board.

## Build toolchains

- **Arduino CLI:** every board-manager core: AVR, SAMD, ESP32, ESP8266, RP2040, STM32duino, and more.
- **PlatformIO:** any registry platform.
- **Native:** `sdcc` (8051, Z80, and others), `cc65` (6502), `z80asm`, `gputils` (PIC), `avr-gcc`, `arm-none-eabi-gcc`. The exact tool list is shown by **Settings → System**.
- **Proprietary-only toolchains** (Keil, XC8, MPLAB) can't be built here. Such projects use `toolchain: none` with real manual steps.

## Chips in the 3D part library

Arduino Uno and Nano, ESP32 DevKit, Raspberry Pi Pico, breadboards, LEDs, resistors, capacitors, push buttons, SG90 servo, DC motor, battery holders, 9 V battery, LiPo cell, SSD1306-style OLED, 16×2 LCD, HC-SR04, relay module, generic sensor module, prototype PCB, jumper wire. Anything else can be built from primitives.

## Asking for more

Chips, boards and protocols are added in `src/shared/flash-targets.ts`, `emulatorFor` and the uploaders, and will become plugins. See [Firmware toolchains, flashing and emulators](../developers/firmware.md) and [Plugins (planned)](../developers/plugins.md).

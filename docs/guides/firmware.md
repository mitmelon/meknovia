# Firmware, builds and uploading

MEKNOVIA has **no list of supported boards**. For each project it works out what the real hardware is, then builds with a real toolchain. That is how it can handle a modern ESP32 and a 1990s 8052 trainer board the same way.

![The firmware section](../assets/screens/24-firmware.webp)

## 1. Identify the hardware

**Identify hardware** (needs an AI provider) reads your brief, research, circuit, parts list and any photos (board markings, chip part numbers, crystals) and datasheets. It writes `firmware/build.json` with:

- the **hardware** (what you have and the exact chip), and how sure it is, in `identification`;
- the **toolchain** and exact settings for it;
- **how to get the code onto it**, written for that hardware;
- starting source code, if none exists.

It then **checks its own answer** against the real registries and toolchains and fixes problems before saving. If you know something ("it's an 8052 trainer from 1995, the chip says AT89S52, 11.0592 MHz crystal"), type it in the box that opens first. If the identification is uncertain it says so in the file.

Without an AI provider, write `build.json` yourself. See [build.json](../reference/build-json.md). **Check toolchain** validates it (and installs what it needs) without using AI.

## 2. The toolchains

| Toolchain | For | Examples |
|---|---|---|
| **Arduino CLI** | Anything with an Arduino core, from any board-manager URL | Uno, Nano, Mega, Leonardo, ESP32, ESP8266, Raspberry Pi Pico (arduino-pico), STM32duino, SAMD, bare AVR chips |
| **PlatformIO** | Any PlatformIO registry platform | 8051 (`intel_mcs51`), STM8, MSP430, nRF, NXP LPC and many more |
| **Native** | Retro and old hardware, with explicit commands | 6502 (cc65), Z80 (sdcc, z80asm), 8051 (sdcc), PIC (gputils, sdcc), raw `avr-gcc` or `arm-none-eabi-gcc` |
| **None** | Hardware you can't build for here | relay logic, proprietary-only toolchains (Keil, XC8, MPLAB), mask-ROM parts, anything without a programmable part. It explains why and gives real manual steps |

Cores and libraries are downloaded on first use and cached. **The toolchain runs in Docker with no network access and limited resources.** You need the images built (see [Install](../getting-started/install.md)).

{% hint style="info" %}
If the toolchain or Docker isn't available on the machine running MEKNOVIA, the build says **unavailable** and why. It never pretends to have compiled.
{% endhint %}

## 3. Build

**Build** compiles the files in your source folder at their current revisions. You see the toolchain log, the flash and RAM used, and the time. A failed build keeps its log open. **Identify hardware** can read a failed log and fix the code.

*Succeeded* means **it compiles**. It does not mean it works on your hardware. Compiled files get the **compiled** label; if you edit them, they go back to *draft*.

Limits: three builds at a time per person, and eight builds per minute.

## 4. Get it onto the hardware

Every project shows the **steps written for your hardware** under *Getting the code onto …*. Check them against your programmer's documentation.

### Upload from the browser

If your board has a bootloader MEKNOVIA can talk to, an **Upload from the browser** panel appears. It is switched on by `flashing.protocol` in `build.json`, which the agent sets only when it's sure, and it is checked against the chip named there.

| Board | Protocol | What you do first |
|---|---|---|
| Arduino Uno, Nano, Pro Mini (ATmega328P, 328, 168, 88) | `stk500v1` | plug it in |
| Arduino Mega 2560 | `stk500v2` | plug it in |
| Arduino Leonardo, Micro, Pro Micro (ATmega32U4) | `avr109` | plug it in; the board restarts into its bootloader and shows up as a **new USB device**, so you press **Upload** twice and choose the new port the second time |
| ESP32 family | `esptool` | plug it in; hold **BOOT** if it can't connect |
| Raspberry Pi Pico (RP2040) | `uf2-drive` | hold **BOOTSEL** while plugging it in, then choose the **RPI-RP2** drive |
| STM32 with the ST serial bootloader | `stm32-uart` | set **BOOT0** high, wire a USB-serial adapter to the boot UART, reset |

Every method:

- identifies the chip **before** writing and refuses if it isn't the one in `build.json`;
- refuses a program that wouldn't fit, or that would overwrite the bootloader (AVR);
- needs you to tick *This replaces the program on the board*;
- warns you if your files changed since the build.

All but the Pico also **read the flash back and compare it**. The Pico drive can't be read back, so that upload is reported as *copied*, not *verified*. For the ESP32 the chip checks the MD5 of what it stored.

{% hint style="warning" %}
These uploaders have been tested against simulated bootloaders and, for the emulators, real compiled programs. They haven't been tried on many real boards yet. If an upload fails, nothing is claimed; the message says what it saw. Always keep the manual steps as a fallback.
{% endhint %}

Not covered (you follow the written steps): boards that need a debug probe (ST-Link, J-Link, SWD or JTAG), STM32 over USB DFU, ESP8266, RP2350, nRF and retro hardware. More detail is in [Supported hardware](../reference/hardware-support.md).

## 5. Run it without hardware

**Simulation** runs the build in an emulator for the chips that have one. See [Simulation and emulators](simulation.md).

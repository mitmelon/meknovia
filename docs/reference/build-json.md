# build.json

`firmware/build.json` tells MEKNOVIA **what your hardware is, how to build for it and how to get the result onto it**. The agent writes it from your project (Firmware → Identify hardware), or you can write it by hand. It is validated every time it is saved.

## Shape

```json
{
  "format": "meknovia.firmware/2",
  "hardware": {
    "name": "Arduino Uno R3",
    "mcu": "ATmega328P",
    "architecture": "AVR 8-bit",
    "clockHz": 16000000,
    "identification": "Named in the project brief."
  },
  "sourceDir": "firmware/main",
  "toolchain": { "kind": "arduino-cli", "platform": "arduino:avr", "fqbn": "arduino:avr:uno" },
  "flashing": {
    "method": "USB bootloader (stock Uno)",
    "steps": ["Connect the Uno with a USB cable.", "Upload with arduino-cli."],
    "protocol": "stk500v1",
    "baudRate": 115200
  }
}
```

## `hardware`

| Field | Meaning |
|---|---|
| `name` | what the user has, in plain words ("8052 trainer board") |
| `mcu` | the **exact chip**: `ATmega328P`, `AT89S52`, `ESP32-S3`, `RP2040`, `STM32F103C8`. Browser upload and the emulators decide from this, so be precise |
| `architecture` | free text |
| `clockHz` | the crystal or core clock; the 8051 emulator uses it |
| `identification` | how it was identified and how sure that is. If it is a guess, say so |

## `sourceDir`

Where the source files are, for example `firmware/main`. For the Arduino CLI the sketch must be `<dir>/<dirname>.ino` (so `firmware/main/main.ino`).

## `toolchain`

One of four:

```json
{ "kind": "arduino-cli", "platform": "esp32:esp32", "fqbn": "esp32:esp32:esp32",
  "boardManagerUrls": ["https://espressif.github.io/arduino-esp32/package_esp32_index.json"],
  "libraries": ["Adafruit NeoPixel"], "platformVersion": null }
```

```json
{ "kind": "platformio", "platform": "intel_mcs51", "board": "AT89C51", "framework": null,
  "libDeps": [], "buildFlags": [] }
```

```json
{ "kind": "native", "commands": [["sdcc", "-mmcs51", "main.c"], ["packihx", "main.ihx"]], "artifacts": ["main.ihx"] }
```

```json
{ "kind": "none", "reason": "Discrete relay logic. Nothing to program." }
```

- **Official** Arduino cores need no URL (`arduino:avr`, `arduino:samd`…). Third-party cores need their board-manager index URL (https).
- **PlatformIO** platform and board ids must be exact registry ids; board ids are case-sensitive.
- **Native** commands run in a copy of `sourceDir`, **without a shell**: no pipes, globs, redirects or `&&`. List the files to keep in `artifacts`.
- **`none`** says why nothing can be built here. `flashing.steps` then holds the real manual steps.

## `flashing`

| Field | Meaning |
|---|---|
| `method` | one line: how code gets onto **this** hardware |
| `steps` | concrete steps, in order |
| `protocol` | `null`, or one of `stk500v1`, `stk500v2`, `avr109`, `esptool`, `uf2-drive`, `stm32-uart`. Set it **only** when the board really works that way. It switches on **Upload from the browser** and is checked against `hardware.mcu` |
| `baudRate` | serial speed for the serial protocols (Uno 115200, classic Nano 57600, Leonardo 57600, ESP32 460800, STM32 115200) |

## Examples by board

| Board | `mcu` | `toolchain` | `protocol` |
|---|---|---|---|
| Arduino Uno / Nano | `ATmega328P` | arduino-cli, `arduino:avr:uno` or `arduino:avr:nano` | `stk500v1` |
| Arduino Mega 2560 | `ATmega2560` | arduino-cli, `arduino:avr:mega` | `stk500v2` |
| Arduino Leonardo / Micro | `ATmega32U4` | arduino-cli, `arduino:avr:leonardo` | `avr109` |
| ESP32 DevKit | `ESP32` | arduino-cli, `esp32:esp32:esp32` + the ESP32 board-manager URL | `esptool` |
| Raspberry Pi Pico | `RP2040` | arduino-cli, `rp2040:rp2040:rpipico` + the arduino-pico URL | `uf2-drive` |
| STM32 "Blue Pill" over a serial adapter | `STM32F103C8` | arduino-cli with STM32duino, or PlatformIO `ststm32` | `stm32-uart` |
| 8051 trainer board | `AT89S52` | native, `sdcc -mmcs51` | `null` (use your programmer) |

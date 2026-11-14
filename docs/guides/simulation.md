# Simulation and emulators

**Simulation** has two modes. They are deliberately different.

![The simulation section](../assets/screens/35-simulation.webp)

## Flow (illustrative)

Animates how the parts connect. It is a picture of your design, **not physics**. It is labelled that way on screen. Use it to explain the circuit, not to prove it.

## Run firmware (an emulator)

Runs your **compiled build** instruction by instruction. You see the real pin states change, the wires and LEDs follow them, and the serial output scroll. You can pause, reset (reload the firmware) and run at ¼×, ½×, 1× or 2× speed.

Which emulator is used is chosen from the chip in `build.json` and the file the build produced.

| Chip | Emulator | Run | What it models |
|---|---|---|---|
| ATmega328P family (Uno, Nano, Pro Mini) | avr8js | `.hex` | CPU, timers (so `delay()` and `millis()` work), GPIO, Serial (USART0) |
| Raspberry Pi Pico (RP2040) | rp2040js, with the Pico's boot ROM | `.uf2` | Cortex-M0+ CPU, timers, GPIO, UART0/1, and **USB serial** (what `Serial.print` uses on a Pico) |
| 8051 / 8052 family (AT89S52, AT89C51, P89V51…) | MEKNOVIA's own 8051 core | `.hex` or `.ihx` | every instruction, ports P0–P3, timers 0–2, the UART, interrupts |
| 6502 (MOS 6502, W65C02 running NMOS code) | MEKNOVIA's own 6502 core in a Ben Eater-style computer | ROM image `.bin`/`.rom` (ends at $FFFF) or `.hex`/`.ihx` | all documented opcodes and decimal mode; RAM $0000–$3FFF, 6551 ACIA serial out at $5000, 6522 VIA ports A/B at $6000, ROM $8000–$FFFF |
| Z80 (Z84C00 and compatibles) | MEKNOVIA's own Z80 core in an RC2014-style computer | ROM image `.bin`/`.rom` (at $0000) or `.hex`/`.ihx` | all documented instructions incl. IX/IY and block moves, interrupt modes 0–2; ROM $0000–$7FFF, RAM $8000–$FFFF, 68B50 ACIA serial out at ports $80/$81, 8 digital outputs at port $00 |

Pin names are the chip's own: `D13`, `A0` on an Uno; `GP25` on a Pico; `P1.0` on an 8051; `PA0`–`PA7` and `PB0`–`PB7` (the VIA ports) on the 6502; `OUT0`–`OUT7` (the digital I/O module) on the Z80. The circuit's `mcuPin` names must match them for LEDs and wires to react.

### What is not simulated

- Anything connected to the pins: sensors, displays on I²C or SPI, motors, analogue inputs, buttons. Pins are digital outputs only.
- For the Pico: the second core, PIO programs, I²C/SPI devices, ADC input, PWM going to real parts.
- For the 8051: counter inputs, external interrupts, serial **receive**, Timer 2 capture and baud-rate modes, chip-specific extras (ADC, SPI, watchdog), external memory beyond 64 KB. LED pins show the **output latch**: *high* means the program wrote a 1 (a weak pull-up on a real chip).
- For the 6502: the VIA's timers, shift register and interrupts, serial receive, undocumented opcodes (the CPU stops and says so), 65C02-only instructions, and the hardware of other 6502 machines (C64, Apple II, NES, BBC Micro).
- For the Z80: the undocumented flag bits 3 and 5, serial receive, inputs on the digital I/O module, and the hardware of other Z80 machines (ZX Spectrum, MSX, TRS-80, CP/M systems).
- Timing is cycle-based, not electrical. Timer accuracy around register writes is within a couple of machine cycles on the 8051.
- Other chips, including ESP32, STM32, the Mega 2560 and Leonardo, Z80 and 6502, have no emulator yet. The panel says so and **Flow** still works.

{% hint style="warning" %}
A program that runs correctly in an emulator can still fail on the real board: power, timing, noise, wiring. An emulator run is *simulated* evidence, not *tested* evidence.
{% endhint %}

## Record the result

**Record result** saves what the emulator showed (which pins toggled, how many serial lines, the last one) as a test in [Testing](testing.md), labelled **simulation** with the outcome **inconclusive**. A simulation run supports the evidence level *Simulated*. See [Verify and share](share.md).

## If "Run firmware" isn't available

The panel tells you which of these it is:

- the hardware isn't identified yet (**Firmware → Identify hardware**),
- the firmware hasn't been built (**Firmware → Build**),
- there is no emulator for that chip, or the build produced a file the emulator can't run.

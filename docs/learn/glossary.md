# Glossary

**AVR.** A family of 8-bit microcontrollers from Microchip (formerly Atmel). The ATmega328P on an Arduino Uno is one.

**Baud rate.** How fast a serial link sends bits, in bits per second. Both ends must use the same one (commonly 9600 or 115200).

**BOM (bill of materials).** The list of parts. In MEKNOVIA it's the *parts list*, `bom/price-list.json`.

**Bootloader.** A small program on a chip that can receive new firmware over a simple connection (like USB serial) so you don't need a special programmer. Different chips use different bootloader protocols.

**Breadboard.** A plastic board with holes for building circuits without soldering.

**Buildability.** In MEKNOVIA, a score for how close a project is to something you can build (priced parts, valid circuit, compiled firmware, a plan). It does not mean the design is correct.

**Compile.** Turn source code into the machine code a chip runs. Compiling successfully doesn't mean the program works.

**DTR/RTS.** Control lines on a serial port. Many boards use one to reset the chip so it enters its bootloader.

**Emulator.** Software that behaves like a specific chip, instruction by instruction, so you can run real firmware without the hardware.

**Evidence level.** *Proposed, Simulated, Built, Tested, Reproduced*: how much of a project is backed by records. See [Verify and share](../guides/share.md).

**Firmware.** The program stored on a microcontroller.

**Flash (memory).** Where a microcontroller keeps its program. *Flashing* means writing a new program to it.

**Fork.** Your own copy of someone else's published project, with attribution kept.

**GPIO.** General-purpose input/output: a pin your program can set high or low, or read.

**Hex file / Intel HEX.** A text format for firmware images. Many toolchains produce `.hex` files. SDCC (the 8051 compiler) writes `.ihx`, the same format.

**I²C, SPI, UART.** Three common ways chips talk to each other.

**MCU (microcontroller unit).** A chip containing a processor, memory and pins.

**Net.** In a circuit, a set of connection points that are wired together.

**Ohm's law.** Voltage = current × resistance.

**Pin.** One of the metal legs or pads of a chip or board. In a circuit file, a pin has an id such as `D13` or `P1.0`.

**Provenance.** Where a piece of data came from: a supplier listing, something you typed, a model's guess. MEKNOVIA keeps it next to the data.

**Publication.** A frozen copy of a project that you chose to share. Your working project stays private.

**Reproduced.** The top evidence level: someone other than the author built the project from the published version and reported that it worked.

**Revision.** One saved version of a file. Every save makes a new one.

**Serial monitor.** A window that shows the text a board sends over its USB serial link, and lets you send text back.

**Snapshot.** See *Publication*.

**Toolchain.** The set of programs that turn source code into firmware for a particular chip: compiler, linker, libraries.

**UF2.** A firmware file format for boards that show up as a USB drive when in bootloader mode (Raspberry Pi Pico). You copy the file onto the drive.

**Web Serial.** A browser feature that lets a web page talk to a USB serial device, with your permission. Works in Chrome, Edge and Brave.

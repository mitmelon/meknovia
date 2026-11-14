# Firmware toolchains, flashing and emulators

Nothing here is a hard-coded board list. The agent identifies the real hardware and writes `firmware/build.json`; the code below acts on that description.

## Build sandbox

`src/server/modules/firmware/compiler.ts` compiles in a Docker container:

- **No network at compile time.** Cores, platforms and libraries are installed in a separate *setup* phase into cached volumes, then mounted for the build.
- Resource limits and a timeout (`FIRMWARE_COMPILE_TIMEOUT_MS`). Setup has its own, larger one.
- Scratch directories per build; the toolchain cache is shared read-only (copied or symlinked), arguments reach the tool as `"$@"`, never interpolated into a shell.
- The **native** toolchain runs explicit argument lists with no shell, and validates artifact names.

Images are built from `infrastructure/docker/{arduino-cli,platformio,native}`.

### Toolchain kinds

| `toolchain.kind` | Settings |
|---|---|
| `arduino-cli` | `platform` (vendor:arch), `fqbn`, `boardManagerUrls`, `libraries`, `platformVersion` |
| `platformio` | `platform`, `board`, `framework`, `libDeps`, `buildFlags` |
| `native` | `commands` (argv lists), `artifacts` (files to keep) |
| `none` | `reason` |

### Which output is "the firmware"

`pickArtifact` in `compiler.ts` chooses by preference: `.uf2`, then a merged ESP image (`.merged.bin`), then `.ino.hex`, `.hex`, `.ihx`, then a `.bin` (never a bootloader, partition table or `boot_app0`), then others. Builds with `with_bootloader` in the name are skipped.

## The planner

`firmware.planner.ts` runs the agent loop: identify, propose a config, **verify it against the real registries and toolchain**, feed concrete problems back, repeat. It also rejects a `flashing.protocol` that doesn't fit the chip it names (`flashTargetFor`). Prompts are in `firmware.prompt.ts`.

## Flash targets and protocols

`src/shared/flash-targets.ts` is the one place that says what the browser can upload to.

- `FLASH_PROTOCOLS`: `stk500v1`, `stk500v2`, `avr109`, `stm32-uart`, `uf2-drive`, `esptool`.
- `flashTargetFor(mcu)` returns a target: family, the protocols that fit, and the facts used to **refuse a wrong chip before writing** (AVR signature, page size, bootloader size; STM32 product ids per series; the UF2 family id and board id for RP2040; the Espressif chip name).

Uploaders live in `src/client/features/firmware/flash/`:

| File | Protocol |
|---|---|
| `stk500.ts` | STK500 v1 (Uno, Nano, Pro Mini) |
| `stk500v2.ts` | STK500 v2 (Mega 2560) |
| `avr109.ts` | AVR109 / Caterina (Leonardo, Micro) |
| `stm32.ts` | ST system bootloader (AN3155) |
| `uf2.ts` | UF2 file validation and writing to a drive |
| `esp.ts` | Espressif ROM bootloader through `esptool-js` (loaded on demand) |
| `intel-hex.ts`, `md5.ts` | parsing and checksums |
| `web-serial-transport.ts` | the real Web Serial transport |
| `runners.ts` | glue: picks the uploader, opens the port, reports the outcome |
| `common.ts` | shared types (`Transport`, `FlashError`, progress) |

Each serial uploader is written against a small `Transport` interface (`write`, `read`, `flush`, `resetIntoBootloader`) so it can be tested against a simulated bootloader.

### Adding a flashing protocol

1. Add the id to `FLASH_PROTOCOLS` and an entry in `FLASH_PROTOCOL_INFO` (label, what file it needs, what the user does first).
2. Add the chips it fits to `flashTargetFor`, with the facts that identify them.
3. Write the uploader against `Transport`. **Identify the chip first and refuse a mismatch; refuse images that don't fit; read back and compare** where the protocol allows.
4. Wire it into `runners.ts` and `artifactProblem`.
5. Tell the planner prompt (`firmware.prompt.ts`) exactly when to set it.
6. Test it against a **simulated device** written from the protocol's spec, covering: success, retries, no answer, wrong chip, too big, and a write that didn't stick. See `tests/unit/flashers.test.ts`.
7. Cross-check message layouts against a mature implementation (avrdude, stm32flash, esptool).

## Emulators

`emulatorFor(mcu, artifactName)` in `src/shared/schemas/project-files.ts` chooses an engine from the chip and the built file. The client side is `src/client/features/simulation/`:

- `engine.ts`: the `Engine` interface (pin names, serial label, speed, toggles, seconds, `start`/`stop`), `LineBuffer` and the frame loop.
- `create-engine.ts`: instantiates one, loading heavy ones on demand.
- `avr-runner.ts`: avr8js (ATmega328P family).
- `rp2040-runner.ts`: rp2040js with the vendored boot ROM (`public/emulators/`), including USB serial.
- `mcs51-core.ts`, `mcs51-runner.ts`: an 8051/8052 core written in-house.
- `mos6502-core.ts`, `mos6502-runner.ts`: an NMOS 6502 core in a Ben Eater-style computer (RAM, 6551 ACIA, 6522 VIA, ROM).
- `z80-core.ts`, `z80-runner.ts`: a Z80 core in an RC2014-style computer (ROM, RAM, 68B50 ACIA, digital I/O).

### Adding an emulator

1. Implement `Engine`. Report pin names the way the chip's documentation spells them: the circuit's `mcuPin` must match.
2. Add the case to `emulatorFor` (with an honest note of what is *not* modelled) and to `create-engine.ts`.
3. **Test it on real compiler output.** The 8051 core is tested against code built by SDCC in the sandbox, the 6502 against a ca65/ld65 ROM, the Z80 against an SDCC -mz80 C program; the RP2040 runner against a real arduino-pico sketch. Hand-assembled snippets alone aren't enough.
4. Document what isn't simulated in [Simulation and emulators](../guides/simulation.md).

## Verified, and not yet

Browser upload and the emulators are covered by automated tests against simulated bootloaders and real compiled programs. They have **not** been broadly verified on real boards. Treat reports from real hardware as valuable bug reports.

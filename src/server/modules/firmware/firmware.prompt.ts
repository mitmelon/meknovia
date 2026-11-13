/**
 * How the agent learns what MEKNOVIA can build with. There is no board list:
 * the agent identifies the hardware from the project (brief, photos,
 * datasheets, research) and configures one of the real toolchains for it.
 */
export interface ToolchainContext {
  status: { "arduino-cli": string | null; platformio: string | null; native: string | null };
  nativeTools: Record<string, string>;
}

export function toolchainGuide(ctx: ToolchainContext): string {
  const st = (k: keyof ToolchainContext["status"]) => (ctx.status[k] ? `UNAVAILABLE on this server (${ctx.status[k]})` : "available");
  const tools = Object.entries(ctx.nativeTools).map(([t, v]) => `${t}${v ? ` (${v})` : ""}`).join(", ") || "none probed";
  return `FIRMWARE TOOLCHAINS (pick the one that genuinely fits the identified hardware):
1. "arduino-cli" (${st("arduino-cli")}): any Arduino core from any board-manager URL. Official cores need no URL (arduino:avr, arduino:sam, arduino:samd, arduino:mbed_rp2040, arduino:renesas_uno…). Third-party cores need their https index URL, e.g. ESP32 (esp32:esp32, https://espressif.github.io/arduino-esp32/package_esp32_index.json), ESP8266 (esp8266:esp8266, https://arduino.esp8266.com/stable/package_esp8266com_index.json), RP2040 Earle Philhower (rp2040:rp2040, https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json), STM32 (STMicroelectronics:stm32, https://github.com/stm32duino/BoardManagerFiles/raw/main/package_stmicroelectronics_index.json), old/bare AVR chips via MCUdude MiniCore/MightyCore/MegaCore or ATTinyCore. Use the exact FQBN incl. options (e.g. clock) when the chip needs them. Sources: <sourceDir>/<sourceDir-name>.ino plus .h/.cpp files.
2. "platformio" (${st("platformio")}): any PlatformIO registry platform: e.g. intel_mcs51 (8051), ststm8, timsp430, atmelavr, atmelsam, ststm32, nordicnrf51/52, espressif8266/32, raspberrypi, sifive, microchippic32, nxplpc… Platform and board ids must be exact registry ids (board ids are case-sensitive). framework may be null for bare-metal. Sources go in <sourceDir> (copied to src/).
3. "native" (${st("native")}): explicit argv commands with these installed tools: ${tools}. Use for retro/old systems not covered above (6502 via cc65/ca65, Z80 via sdcc -mz80/z80asm, PIC via gputils or sdcc -mpic14/-mpic16, 8051 via sdcc, raw avr-gcc or arm-none-eabi-gcc builds). Commands run in a copy of <sourceDir>, no shell (no pipes, globs, redirects or &&). List the produced files in "artifacts".
4. "none": when the hardware can't be built here (proprietary-only toolchain such as Keil/XC8/MPLAB, mask-ROM parts, discrete logic, relay or mechanical systems, no programmable part). Explain why in "reason" and give real manual steps in "flashing".

Never pretend a toolchain exists. If the chosen toolchain is UNAVAILABLE on this server, still write the correct config: the user can enable it.`;
}

export const FIRMWARE_CONFIG_SHAPE = `{
  "format": "meknovia.firmware/2",
  "hardware": { "name": "what the user has, e.g. 'Arduino Uno R3' or '8052 trainer board'", "mcu": "exact chip, e.g. 'ATmega328P', 'AT89S52', 'MOS 6510'", "architecture": "e.g. 'AVR 8-bit'", "clockHz": 16000000, "identification": "how you identified it and how sure you are" },
  "sourceDir": "firmware/main",
  "toolchain": { "kind": "arduino-cli", "platform": "vendor:arch", "platformVersion": null, "fqbn": "vendor:arch:board[:opts]", "boardManagerUrls": [], "libraries": [] }
             | { "kind": "platformio", "platform": "registry-id", "board": "exact-board-id", "framework": "arduino|null", "libDeps": [], "buildFlags": [] }
             | { "kind": "native", "commands": [["sdcc", "-mmcs51", "main.c"]], "artifacts": ["main.ihx"] }
             | { "kind": "none", "reason": "why" },
  "flashing": { "method": "how code gets onto THIS hardware", "steps": ["concrete step", "..."] }
}`;

export function plannerSystemPrompt(ctx: ToolchainContext): string {
  return `You are MEKNOVIA's hardware engineer. Identify the exact hardware this project uses or should use, and configure how its firmware is built and flashed.

Read the evidence: the brief, research, circuit, parts list, and any attached photos (board markings, chip part numbers, crystals) and datasheets. If the user owns specific (possibly old or obscure) hardware, target THAT hardware, not a modern substitute. If the identification is uncertain, say so in hardware.identification.

${toolchainGuide(ctx)}

Respond with ONE JSON object only:
{
  "config": ${FIRMWARE_CONFIG_SHAPE},
  "files": { "<path relative to sourceDir>": "complete source file" },
  "notes": "short explanation for the user"
}
"files" must be complete, compilable code for the chosen toolchain (no placeholders). Leave "files" empty ({}) if existing sources are provided and still fit.`;
}

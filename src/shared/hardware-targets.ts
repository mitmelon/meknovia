/**
 * Hardware target registry. Says honestly what MEKNOVIA can do for each
 * board today: compile (real toolchain in a sandbox), simulate (real CPU
 * emulation), and how code gets onto the board.
 */
export interface HardwareTarget {
  id: string;
  name: string;
  mcu: string;
  architecture: string;
  /** arduino-cli fully qualified board name. */
  fqbn: string | null;
  compile: { supported: boolean; toolchain: string | null; note?: string };
  simulate: { supported: boolean; engine: string | null; note?: string };
  upload: { method: string; inBrowser: boolean; note: string };
  /** Digital pin labels the simulator can map to circuit nets. */
  pins?: string[];
  limitations: string[];
}

const UNO_PINS = [...Array.from({ length: 14 }, (_, i) => `D${i}`), "A0", "A1", "A2", "A3", "A4", "A5"];

export const HARDWARE_TARGETS: HardwareTarget[] = [
  {
    id: "arduino-uno",
    name: "Arduino Uno R3",
    mcu: "ATmega328P",
    architecture: "AVR 8-bit",
    fqbn: "arduino:avr:uno",
    compile: { supported: true, toolchain: "arduino-cli 1.6.0 + arduino:avr core (Docker sandbox)" },
    simulate: { supported: true, engine: "avr8js (ATmega328P emulation)", note: "Digital GPIO and Serial. Analog sensors, I2C and SPI peripherals are not emulated." },
    upload: { method: "arduino-cli upload / Arduino IDE over USB", inBrowser: false, note: "Download the .hex and upload with Arduino IDE or `arduino-cli upload`. In-browser upload is not implemented yet." },
    pins: UNO_PINS,
    limitations: [],
  },
  {
    id: "arduino-nano",
    name: "Arduino Nano (ATmega328P)",
    mcu: "ATmega328P",
    architecture: "AVR 8-bit",
    fqbn: "arduino:avr:nano",
    compile: { supported: true, toolchain: "arduino-cli 1.6.0 + arduino:avr core (Docker sandbox)" },
    simulate: { supported: true, engine: "avr8js (ATmega328P emulation)", note: "Same limits as the Uno." },
    upload: { method: "arduino-cli upload / Arduino IDE over USB", inBrowser: false, note: "Clones may need the 'old bootloader' option." },
    pins: UNO_PINS,
    limitations: [],
  },
  {
    id: "arduino-mega",
    name: "Arduino Mega 2560",
    mcu: "ATmega2560",
    architecture: "AVR 8-bit",
    fqbn: "arduino:avr:mega",
    compile: { supported: true, toolchain: "arduino-cli 1.6.0 + arduino:avr core (Docker sandbox)" },
    simulate: { supported: false, engine: null, note: "ATmega2560 emulation not wired up yet." },
    upload: { method: "arduino-cli upload / Arduino IDE over USB", inBrowser: false, note: "" },
    limitations: ["No simulation yet"],
  },
  {
    id: "esp32",
    name: "ESP32 DevKit",
    mcu: "ESP32",
    architecture: "Xtensa LX6",
    fqbn: "esp32:esp32:esp32",
    compile: { supported: false, toolchain: null, note: "The ESP32 core (~1 GB) is not installed in the compiler image yet." },
    simulate: { supported: false, engine: null },
    upload: { method: "esptool over USB", inBrowser: false, note: "Use Arduino IDE / PlatformIO for now." },
    limitations: ["Compile and simulation not available yet"],
  },
  {
    id: "esp8266",
    name: "ESP8266 (NodeMCU / Wemos D1 mini)",
    mcu: "ESP8266",
    architecture: "Xtensa L106",
    fqbn: "esp8266:esp8266:nodemcuv2",
    compile: { supported: false, toolchain: null, note: "ESP8266 core not installed in the compiler image yet." },
    simulate: { supported: false, engine: null },
    upload: { method: "esptool over USB", inBrowser: false, note: "" },
    limitations: ["Compile and simulation not available yet"],
  },
  {
    id: "rp2040",
    name: "Raspberry Pi Pico (RP2040)",
    mcu: "RP2040",
    architecture: "ARM Cortex-M0+",
    fqbn: "rp2040:rp2040:rpipico",
    compile: { supported: false, toolchain: null, note: "RP2040 core not installed yet." },
    simulate: { supported: false, engine: null },
    upload: { method: "UF2 drag-and-drop (BOOTSEL)", inBrowser: false, note: "" },
    limitations: ["Compile and simulation not available yet"],
  },
  {
    id: "stm32",
    name: "STM32 (Blue Pill / Nucleo)",
    mcu: "STM32F1/F4",
    architecture: "ARM Cortex-M",
    fqbn: null,
    compile: { supported: false, toolchain: null, note: "STM32 toolchain not installed yet." },
    simulate: { supported: false, engine: null },
    upload: { method: "ST-LINK / DFU", inBrowser: false, note: "" },
    limitations: ["Compile and simulation not available yet"],
  },
];

export const TARGET_BY_ID: Record<string, HardwareTarget> = Object.fromEntries(HARDWARE_TARGETS.map((t) => [t.id, t]));

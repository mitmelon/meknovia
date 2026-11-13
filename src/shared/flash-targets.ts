/**
 * What the browser knows how to upload, and how to recognise the chip first.
 * The agent writes `flashing.protocol` in firmware/build.json; this table says
 * whether that protocol really fits the chip named there, and gives the facts
 * used to refuse a wrong or incompatible target before anything is written.
 */
export const FLASH_PROTOCOLS = ["stk500v1", "stk500v2", "avr109", "stm32-uart", "uf2-drive", "esptool"] as const;
export type FlashProtocol = (typeof FLASH_PROTOCOLS)[number];

export interface FlashProtocolInfo {
  label: string;
  /** Which output file the upload needs, as written in the UI. */
  needs: string;
  /** Browser API required. */
  api: "serial" | "directory";
  /** How the board has to be before pressing Upload. */
  prepare: string;
}
export const FLASH_PROTOCOL_INFO: Record<FlashProtocol, FlashProtocolInfo> = {
  stk500v1: { label: "STK500 v1 serial bootloader", needs: ".hex", api: "serial", prepare: "Plug the board in by USB. It resets itself into its bootloader." },
  stk500v2: { label: "STK500 v2 serial bootloader (Arduino Mega 2560)", needs: ".hex", api: "serial", prepare: "Plug the board in by USB. It resets itself into its bootloader." },
  avr109: { label: "AVR109 USB bootloader (Leonardo, Micro, Pro Micro)", needs: ".hex", api: "serial", prepare: "Plug the board in by USB. MEKNOVIA restarts it into the bootloader, then you pick the bootloader's port (it shows up as a different device for a few seconds)." },
  "stm32-uart": { label: "STM32 serial bootloader (USB-to-serial adapter)", needs: ".hex or .bin", api: "serial", prepare: "Set BOOT0 high (jumper or button), wire a USB-to-serial adapter to the chip's bootloader UART (TX/RX/GND), then press reset. Set BOOT0 low and reset again afterwards to run the program." },
  "uf2-drive": { label: "UF2 drive (Raspberry Pi Pico family)", needs: ".uf2", api: "directory", prepare: "Hold BOOTSEL while plugging the board in. A drive named RPI-RP2 appears; you will choose it." },
  esptool: { label: "Espressif ROM bootloader", needs: "a merged .bin image", api: "serial", prepare: "Plug the board in by USB. If the upload can't connect, hold BOOT while it starts." },
};

export type FlashFamily = "avr" | "stm32" | "rp2" | "esp";
export interface FlashTarget {
  name: string;
  family: FlashFamily;
  /** Protocols that fit this chip. The agent's choice must be one of these. */
  protocols: FlashProtocol[];
  /** AVR: expected device signature. */
  signature?: [number, number, number];
  /** Usable program space from the start of flash, in bytes (AVR: whole flash). */
  flashBytes?: number;
  pageBytes?: number;
  /** AVR: space at the top of flash held by the bootloader, never written. */
  bootloaderBytes?: number;
  /** STM32: product IDs the bootloader may report for this series. */
  chipIds?: number[];
  /** STM32 internal flash start. */
  flashBase?: number;
  /** RP2: UF2 family id every block must carry, and the Board-ID in INFO_UF2.TXT. */
  uf2Family?: number;
  boardId?: string;
  /** ESP: loader chip name, e.g. "ESP32-S3". */
  espChip?: string;
}

export interface AvrFlashTarget extends FlashTarget {
  signature: [number, number, number];
  flashBytes: number;
  pageBytes: number;
  bootloaderBytes: number;
}
export const isAvrTarget = (t: FlashTarget): t is AvrFlashTarget => t.family === "avr";

const avr = (name: string, signature: [number, number, number], flashBytes: number, pageBytes: number, bootloaderBytes: number, protocols: FlashProtocol[]): AvrFlashTarget => ({ name, family: "avr", protocols, signature, flashBytes, pageBytes, bootloaderBytes });

const AVR: { match: RegExp; target: AvrFlashTarget }[] = [
  { match: /^atmega328p/, target: avr("ATmega328P", [0x1e, 0x95, 0x0f], 32768, 128, 512, ["stk500v1"]) },
  { match: /^atmega328(?!p)/, target: avr("ATmega328", [0x1e, 0x95, 0x14], 32768, 128, 512, ["stk500v1"]) },
  { match: /^atmega168p/, target: avr("ATmega168P", [0x1e, 0x94, 0x0b], 16384, 128, 512, ["stk500v1"]) },
  { match: /^atmega168(?!p)/, target: avr("ATmega168", [0x1e, 0x94, 0x06], 16384, 128, 512, ["stk500v1"]) },
  { match: /^atmega88p/, target: avr("ATmega88P", [0x1e, 0x93, 0x0f], 8192, 64, 512, ["stk500v1"]) },
  { match: /^atmega88(?!p)/, target: avr("ATmega88", [0x1e, 0x93, 0x0a], 8192, 64, 512, ["stk500v1"]) },
  // Mega 2560: the Wiring bootloader holds the top 8 KB. 256-byte pages.
  { match: /^atmega2560/, target: avr("ATmega2560", [0x1e, 0x98, 0x01], 262144, 256, 8192, ["stk500v2"]) },
  // Leonardo, Micro, Pro Micro: Caterina holds the top 4 KB. 128-byte pages.
  { match: /^atmega32u4/, target: avr("ATmega32U4", [0x1e, 0x95, 0x87], 32768, 128, 4096, ["avr109"]) },
];

/** Product IDs from ST application note AN2606, per series. A series-level check: it catches the wrong family, not the wrong part within one. */
const STM32_SERIES: Record<string, number[]> = {
  f0: [0x440, 0x444, 0x445, 0x442, 0x448],
  f1: [0x410, 0x412, 0x414, 0x418, 0x420, 0x428, 0x430],
  f3: [0x422, 0x432, 0x438, 0x439, 0x446],
  f4: [0x413, 0x419, 0x423, 0x433, 0x431, 0x421, 0x441, 0x458, 0x463],
  f7: [0x449, 0x451, 0x452],
  g0: [0x460, 0x466, 0x456, 0x467],
  g4: [0x468, 0x469, 0x479],
  l0: [0x417, 0x425, 0x447, 0x457],
  l1: [0x416, 0x427, 0x429, 0x436, 0x437],
  l4: [0x415, 0x435, 0x461, 0x462, 0x464, 0x470, 0x471],
  h7: [0x450, 0x480, 0x483],
};

const ESP_RE = /esp32(?:-?(s2|s3|c2|c3|c5|c6|h2|p4))?/;

/** The chip named in build.json, if the browser can upload to it. */
export function flashTargetFor(mcu: string): FlashTarget | null {
  const m = mcu.toLowerCase().replace(/[\s_]/g, "");
  const a = AVR.find((t) => t.match.test(m.replace(/-/g, "")));
  if (a) return a.target;

  const st = /^stm32([a-z]\d)/.exec(m.replace(/-/g, ""));
  if (st && STM32_SERIES[st[1]!]) {
    return { name: mcu.trim().toUpperCase(), family: "stm32", protocols: ["stm32-uart"], chipIds: STM32_SERIES[st[1]!]!, flashBase: 0x08000000 };
  }

  if (/^rp2040/.test(m.replace(/-/g, ""))) {
    return { name: "RP2040", family: "rp2", protocols: ["uf2-drive"], uf2Family: 0xe48bff56, boardId: "RPI-RP2" };
  }

  const es = ESP_RE.exec(m);
  if (es) {
    const variant = es[1] ? `-${es[1].toUpperCase()}` : "";
    return { name: `ESP32${variant}`, family: "esp", protocols: ["esptool"], espChip: `ESP32${variant}` };
  }
  return null;
}

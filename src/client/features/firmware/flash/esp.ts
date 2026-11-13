/**
 * Espressif chips (ESP32 family) through Espressif's own esptool-js, loaded on
 * demand so it isn't part of the main bundle. The image must be a merged one
 * (bootloader + partition table + app), written at address 0.
 */
import type { FlashTarget } from "@meknovia/shared";
import { FlashError, type ProgressFn } from "./common.js";
import { md5 } from "./md5.js";

/** ESP32 images start with 0xE9: at 0 on newer chips, at the bootloader's 0x1000 on the original ESP32. */
export function looksLikeEspImage(data: Uint8Array): boolean {
  return data.length > 0x1000 && (data[0] === 0xe9 || data[0x1000] === 0xe9);
}

export async function flashEsp(port: SerialPort, data: Uint8Array, target: FlashTarget, baudRate: number, onProgress: ProgressFn = () => undefined): Promise<void> {
  if (!looksLikeEspImage(data)) {
    throw new FlashError("BAD_IMAGE", "This file doesn't look like a complete ESP image (no bootloader found). Build with arduino-cli so it produces the merged .bin. Nothing was written.");
  }
  const { ESPLoader, Transport } = await import("esptool-js");
  const transport = new Transport(port);
  const log: string[] = [];
  const loader = new ESPLoader({
    transport,
    baudrate: baudRate,
    romBaudrate: 115200,
    terminal: { clean: () => { log.length = 0; }, write: (s) => void log.push(s), writeLine: (s) => void log.push(s) },
  });
  try {
    onProgress({ phase: "sync", fraction: 0, message: "Connecting (hold BOOT if this takes more than a few seconds)" });
    let description: string;
    try {
      description = await loader.main();
    } catch (err) {
      throw new FlashError("NO_SYNC", `Couldn't connect to the ESP chip: ${(err as Error).message}. Check the port and cable, and try holding BOOT while it connects.`);
    }
    onProgress({ phase: "identify", fraction: 0, message: `Found ${description}` });
    const found = loader.chip.CHIP_NAME;
    if (target.espChip && found !== target.espChip) {
      throw new FlashError("WRONG_CHIP", `The chip on this port is an ${found}, but the project is configured for ${target.espChip}. Nothing was written. Pick the right port, or fix the hardware in firmware/build.json.`);
    }
    await loader.writeFlash({
      fileArray: [{ data, address: 0x0 }],
      flashSize: "keep",
      flashMode: "keep",
      flashFreq: "keep",
      eraseAll: false,
      compress: true,
      // esptool asks the chip for the MD5 of what it wrote and compares it with this.
      calculateMD5Hash: md5,
      reportProgress: (_file, written, total) => onProgress({ phase: "write", fraction: total ? written / total : 0, message: `Writing ${Math.round((written / Math.max(1, total)) * 100)}%` }),
    });
    onProgress({ phase: "verify", fraction: 1, message: "Checked against the chip's own MD5 of what it stored" });
    await loader.after("hard_reset");
    onProgress({ phase: "done", fraction: 1, message: `Uploaded ${data.length.toLocaleString()} bytes to the ${found} and checked them. It restarts by itself.` });
  } finally {
    try {
      await transport.disconnect();
    } catch { /* the port may already be closed */ }
  }
}

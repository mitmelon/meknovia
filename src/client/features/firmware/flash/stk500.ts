/**
 * STK500 v1 uploader (the protocol of optiboot and the classic Arduino
 * Uno/Nano/Pro Mini bootloaders). It talks through a small Transport so it can
 * be tested against a simulated bootloader, and run over Web Serial.
 *
 * Safety: the chip's signature is read and compared with the chip the project
 * says it uses BEFORE anything is written, and the flash is read back and
 * compared after.
 */
import type { HexImage } from "./intel-hex.js";

export interface Transport {
  write(data: Uint8Array): Promise<void>;
  /** Read exactly `n` bytes or throw a timeout error. */
  read(n: number, timeoutMs: number): Promise<Uint8Array>;
  /** Drop anything received but not read. */
  flush(): Promise<void>;
  /** Pulse DTR/RTS so the board restarts into its bootloader. */
  resetIntoBootloader(): Promise<void>;
}

export interface FlashTarget {
  name: string;
  signature: [number, number, number];
  flashBytes: number;
  pageBytes: number;
}
export type FlashPhase = "sync" | "identify" | "write" | "verify" | "done";
export interface FlashProgress {
  phase: FlashPhase;
  /** 0-1 within the phase. */
  fraction: number;
  message: string;
}

export class FlashError extends Error {
  constructor(public code: "NO_SYNC" | "WRONG_CHIP" | "TOO_BIG" | "PROTOCOL" | "VERIFY_FAILED", message: string) {
    super(message);
  }
}

const STK = { OK: 0x10, INSYNC: 0x14, NOSYNC: 0x15, EOP: 0x20, GET_SYNC: 0x30, ENTER: 0x50, LEAVE: 0x51, LOAD_ADDR: 0x55, PROG_PAGE: 0x64, READ_PAGE: 0x74, READ_SIGN: 0x75 };
const hex = (v: number[] | Uint8Array) => [...v].map((x) => x.toString(16).padStart(2, "0")).join(" ");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Room the bootloader needs at the top of flash; nothing built for the board should reach it. */
const BOOTLOADER_RESERVE = 512;

export async function flashStk500(t: Transport, image: HexImage, target: FlashTarget, onProgress: (p: FlashProgress) => void = () => undefined): Promise<void> {
  const limit = target.flashBytes - BOOTLOADER_RESERVE;
  if (image.start + image.data.length > limit) {
    throw new FlashError("TOO_BIG", `This program ends at ${image.start + image.data.length} bytes, past the ${limit} bytes available on the ${target.name} (the bootloader lives above that). Nothing was written.`);
  }
  if (image.start % target.pageBytes !== 0 && image.start !== 0) {
    // Arduino images start at 0; anything else would need partial page merges we don't do.
    throw new FlashError("PROTOCOL", `The program starts at address ${image.start}, not on a ${target.pageBytes}-byte page boundary. Nothing was written.`);
  }

  async function command(cmd: number[], replyBytes = 0, timeoutMs = 400): Promise<Uint8Array> {
    await t.write(Uint8Array.from([...cmd, STK.EOP]));
    const r = await t.read(2 + replyBytes, timeoutMs);
    if (r[0] !== STK.INSYNC || r[r.length - 1] !== STK.OK) {
      throw new FlashError("PROTOCOL", `The bootloader answered unexpectedly (${hex(r)}) to command ${hex(cmd)}.`);
    }
    return r.subarray(1, r.length - 1);
  }

  // 1. Restart into the bootloader and get its attention.
  onProgress({ phase: "sync", fraction: 0, message: "Resetting the board" });
  let synced = false;
  for (let attempt = 0; attempt < 4 && !synced; attempt++) {
    await t.resetIntoBootloader();
    await t.flush();
    for (let i = 0; i < 8 && !synced; i++) {
      try {
        await command([STK.GET_SYNC], 0, 150);
        synced = true;
      } catch {
        await t.flush();
        await sleep(20);
      }
    }
    onProgress({ phase: "sync", fraction: (attempt + 1) / 4, message: synced ? "Bootloader answered" : "Waiting for the bootloader" });
  }
  if (!synced) {
    throw new FlashError("NO_SYNC", "The board didn't answer. Check that this is the right port and the right board, the baud rate in build.json, and that no other program (Serial Monitor, Arduino IDE) is using it.");
  }
  await command([STK.GET_SYNC]);

  // 2. Make sure it's the chip we think it is.
  onProgress({ phase: "identify", fraction: 0, message: "Reading the chip's signature" });
  const sig = await command([STK.READ_SIGN], 3);
  if (sig[0] !== target.signature[0] || sig[1] !== target.signature[1] || sig[2] !== target.signature[2]) {
    throw new FlashError("WRONG_CHIP", `The chip on this port reports signature ${hex(sig)}, but the project is configured for ${target.name} (${hex(target.signature)}). Nothing was written. Pick the right port, or fix the hardware in firmware/build.json.`);
  }
  await command([STK.ENTER]);

  // 3. Write page by page.
  const page = target.pageBytes;
  const padded = new Uint8Array(Math.ceil(image.data.length / page) * page).fill(0xff);
  padded.set(image.data);
  const pages = padded.length / page;
  const addrCmd = (byteAddr: number) => [STK.LOAD_ADDR, (byteAddr >> 1) & 0xff, (byteAddr >> 9) & 0xff];
  for (let p = 0; p < pages; p++) {
    const addr = image.start + p * page;
    await command(addrCmd(addr));
    await command([STK.PROG_PAGE, (page >> 8) & 0xff, page & 0xff, 0x46, ...padded.subarray(p * page, (p + 1) * page)], 0, 1500);
    onProgress({ phase: "write", fraction: (p + 1) / pages, message: `Writing page ${p + 1} of ${pages}` });
  }

  // 4. Read it all back.
  for (let p = 0; p < pages; p++) {
    const addr = image.start + p * page;
    await command(addrCmd(addr));
    const back = await command([STK.READ_PAGE, (page >> 8) & 0xff, page & 0xff, 0x46], page, 1500);
    for (let i = 0; i < page; i++) {
      if (back[i] !== padded[p * page + i]) {
        throw new FlashError("VERIFY_FAILED", `Read-back differs at byte ${addr + i}: wrote 0x${padded[p * page + i]!.toString(16)}, read 0x${back[i]!.toString(16)}. The board may not run correctly. Try again.`);
      }
    }
    onProgress({ phase: "verify", fraction: (p + 1) / pages, message: `Verifying page ${p + 1} of ${pages}` });
  }

  await command([STK.LEAVE]);
  onProgress({ phase: "done", fraction: 1, message: `Uploaded ${image.data.length.toLocaleString()} bytes and verified them` });
}

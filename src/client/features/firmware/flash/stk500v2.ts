/**
 * STK500 v2 uploader, as spoken by the Arduino Mega 2560's (Wiring)
 * bootloader. Message framing and command layouts follow AVR068 and avrdude's
 * stk500v2 driver (commands sent in ISP form, which the bootloader accepts).
 *
 * Like the v1 uploader: signature checked first, flash read back after.
 */
import type { AvrFlashTarget } from "@meknovia/shared";
import type { HexImage } from "./intel-hex.js";
import { FlashError, hex, sleep, type ProgressFn, type Transport } from "./common.js";

const MESSAGE_START = 0x1b;
const TOKEN = 0x0e;
const CMD = { SIGN_ON: 0x01, LOAD_ADDRESS: 0x06, ENTER_PROGMODE_ISP: 0x10, LEAVE_PROGMODE_ISP: 0x11, PROGRAM_FLASH_ISP: 0x13, READ_FLASH_ISP: 0x14, SPI_MULTI: 0x1d };
const STATUS_OK = 0x00;

export async function flashStk500v2(t: Transport, image: HexImage, target: AvrFlashTarget, onProgress: ProgressFn = () => undefined): Promise<void> {
  const limit = target.flashBytes - target.bootloaderBytes;
  if (image.start + image.data.length > limit) {
    throw new FlashError("TOO_BIG", `This program ends at ${image.start + image.data.length} bytes, past the ${limit} bytes available on the ${target.name} (the bootloader lives above that). Nothing was written.`);
  }
  if (image.start % target.pageBytes !== 0) {
    throw new FlashError("PROTOCOL", `The program starts at address ${image.start}, not on a ${target.pageBytes}-byte page boundary. Nothing was written.`);
  }

  let seq = 1;
  async function send(body: number[]): Promise<void> {
    const msg = [MESSAGE_START, seq & 0xff, (body.length >> 8) & 0xff, body.length & 0xff, TOKEN, ...body];
    msg.push(msg.reduce((a, b) => a ^ b, 0));
    await t.write(Uint8Array.from(msg));
  }
  async function recv(timeoutMs: number): Promise<Uint8Array> {
    // Skip anything before the start byte (boot noise).
    let found = false;
    for (let i = 0; i < 64 && !found; i++) found = (await t.read(1, timeoutMs))[0] === MESSAGE_START;
    if (!found) throw new FlashError("PROTOCOL", "No message from the bootloader.");
    const head = await t.read(4, timeoutMs);
    if (head[0] !== (seq & 0xff) || head[3] !== TOKEN) throw new FlashError("PROTOCOL", "The bootloader's reply was out of step.");
    const len = (head[1]! << 8) | head[2]!;
    const rest = await t.read(len + 1, timeoutMs);
    const sum = [MESSAGE_START, ...head, ...rest].reduce((a, b) => a ^ b, 0);
    if (sum !== 0) throw new FlashError("PROTOCOL", "The bootloader's reply had a bad checksum.");
    seq = (seq + 1) & 0xff;
    return rest.subarray(0, len);
  }
  async function command(body: number[], timeoutMs = 500): Promise<Uint8Array> {
    await send(body);
    const r = await recv(timeoutMs);
    if (r[0] !== body[0] || r[1] !== STATUS_OK) {
      throw new FlashError("PROTOCOL", `The bootloader refused command 0x${body[0]!.toString(16)} (answer ${hex(r.subarray(0, 4))}).`);
    }
    return r;
  }

  // 1. Restart into the bootloader and sign on.
  onProgress({ phase: "sync", fraction: 0, message: "Resetting the board" });
  let synced = false;
  for (let attempt = 0; attempt < 4 && !synced; attempt++) {
    await t.resetIntoBootloader();
    await t.flush();
    seq = 1;
    for (let i = 0; i < 6 && !synced; i++) {
      try {
        await command([CMD.SIGN_ON], 250);
        synced = true;
      } catch {
        await t.flush();
        seq = 1;
        await sleep(30);
      }
    }
    onProgress({ phase: "sync", fraction: (attempt + 1) / 4, message: synced ? "Bootloader answered" : "Waiting for the bootloader" });
  }
  if (!synced) {
    throw new FlashError("NO_SYNC", "The board didn't answer. Check the port, that this is a Mega 2560 with its stock bootloader, the baud rate in build.json (115200), and that no other program is using the port.");
  }

  // 2. Make sure it's the chip we think it is.
  onProgress({ phase: "identify", fraction: 0, message: "Reading the chip's signature" });
  await command([CMD.ENTER_PROGMODE_ISP, 200, 100, 25, 32, 0, 0x53, 3, 0xac, 0x53, 0x00, 0x00]);
  const sig: number[] = [];
  for (let i = 0; i < 3; i++) {
    const r = await command([CMD.SPI_MULTI, 4, 4, 0, 0x30, 0x00, i, 0x00]);
    sig.push(r[5] ?? 0);
  }
  if (sig.some((b, i) => b !== target.signature[i])) {
    throw new FlashError("WRONG_CHIP", `The chip on this port reports signature ${hex(sig)}, but the project is configured for ${target.name} (${hex(target.signature)}). Nothing was written. Pick the right port, or fix the hardware in firmware/build.json.`);
  }

  // 3. Write page by page. Addresses are in words; bit 31 asks for extended (above 64 KB) addressing.
  const page = target.pageBytes;
  const padded = new Uint8Array(Math.ceil(image.data.length / page) * page).fill(0xff);
  padded.set(image.data);
  const pages = padded.length / page;
  const loadAddress = async (byteAddr: number) => {
    const w = ((byteAddr >>> 1) | 0x80000000) >>> 0;
    await command([CMD.LOAD_ADDRESS, (w >>> 24) & 0xff, (w >>> 16) & 0xff, (w >>> 8) & 0xff, w & 0xff]);
  };
  for (let p = 0; p < pages; p++) {
    await loadAddress(image.start + p * page);
    // mode 0xC1 = paged flash write; 0x40 load-page, 0x4C write-page, 0x20 read-low opcodes; poll bytes 0xFF.
    await command([CMD.PROGRAM_FLASH_ISP, (page >> 8) & 0xff, page & 0xff, 0xc1, 10, 0x40, 0x4c, 0x20, 0xff, 0xff, ...padded.subarray(p * page, (p + 1) * page)], 3000);
    onProgress({ phase: "write", fraction: (p + 1) / pages, message: `Writing page ${p + 1} of ${pages}` });
  }

  // 4. Read it all back.
  for (let p = 0; p < pages; p++) {
    const addr = image.start + p * page;
    await loadAddress(addr);
    const r = await command([CMD.READ_FLASH_ISP, (page >> 8) & 0xff, page & 0xff, 0x20], 3000);
    const back = r.subarray(2, 2 + page);
    for (let i = 0; i < page; i++) {
      if (back[i] !== padded[p * page + i]) {
        throw new FlashError("VERIFY_FAILED", `Read-back differs at byte ${addr + i}: wrote 0x${padded[p * page + i]!.toString(16)}, read 0x${(back[i] ?? 0).toString(16)}. The board may not run correctly. Try again.`);
      }
    }
    onProgress({ phase: "verify", fraction: (p + 1) / pages, message: `Verifying page ${p + 1} of ${pages}` });
  }

  await command([CMD.LEAVE_PROGMODE_ISP, 1, 1]);
  onProgress({ phase: "done", fraction: 1, message: `Uploaded ${image.data.length.toLocaleString()} bytes and verified them` });
}

/**
 * STM32 system-bootloader uploader over a UART (ST application note AN3155).
 * Needs the chip started with BOOT0 high and a USB-to-serial adapter on the
 * bootloader pins, serial 8 data bits, EVEN parity, 1 stop bit.
 */
import type { FlashTarget } from "@meknovia/shared";
import type { HexImage } from "./intel-hex.js";
import { FlashError, hex, sleep, type ProgressFn, type SerialIO } from "./common.js";

const ACK = 0x79;
const NACK = 0x1f;
const CHUNK = 256;
const xor = (b: number[]) => b.reduce((a, v) => a ^ v, 0);
const addr4 = (a: number) => [(a >>> 24) & 0xff, (a >>> 16) & 0xff, (a >>> 8) & 0xff, a & 0xff];

export async function flashStm32(io: SerialIO, image: HexImage, target: FlashTarget, onProgress: ProgressFn = () => undefined): Promise<void> {
  const base = target.flashBase ?? 0x08000000;
  if (image.start < base) throw new FlashError("BAD_IMAGE", `The program starts at 0x${image.start.toString(16)}, below this chip's flash (0x${base.toString(16)}). Nothing was written.`);

  async function ack(what: string, timeoutMs = 1000) {
    let r: Uint8Array;
    try {
      r = await io.read(1, timeoutMs);
    } catch {
      throw new FlashError("NO_SYNC", `The bootloader didn't answer (${what}).`);
    }
    if (r[0] === NACK) throw new FlashError("PROTOCOL", `The bootloader refused ${what}. If the chip is read-protected it won't allow this until protection is removed.`);
    if (r[0] !== ACK) throw new FlashError("PROTOCOL", `Unexpected answer to ${what}: ${hex(r)}.`);
  }
  async function cmd(code: number, what: string, timeoutMs = 1000) {
    await io.write(Uint8Array.from([code, code ^ 0xff]));
    await ack(what, timeoutMs);
  }
  async function address(a: number, what: string) {
    const b = addr4(a);
    await io.write(Uint8Array.from([...b, xor(b)]));
    await ack(what);
  }

  // 1. Wake the bootloader (it autodetects the baud rate from 0x7F).
  onProgress({ phase: "sync", fraction: 0, message: "Waking the bootloader" });
  let up = false;
  for (let i = 0; i < 5 && !up; i++) {
    await io.flush();
    await io.write(Uint8Array.from([0x7f]));
    try {
      const r = await io.read(1, 500);
      up = r[0] === ACK || r[0] === NACK; // NACK: it was already awake
    } catch {
      await sleep(100);
    }
  }
  if (!up) {
    throw new FlashError("NO_SYNC", "The chip didn't answer. Check BOOT0 is high and the chip was reset, TX/RX aren't swapped, the adapter's ground is connected, and the serial speed in build.json.");
  }

  // 2. What does it support, and which chip is it?
  onProgress({ phase: "identify", fraction: 0, message: "Asking which chip this is" });
  await cmd(0x00, "the Get command");
  const n = (await io.read(1, 500))[0]!;
  const info = await io.read(n + 1, 500);
  const supported = [...info.subarray(1)];
  await ack("the Get command (end)");
  await cmd(0x02, "Get ID");
  const idLen = (await io.read(1, 500))[0]!;
  const pid = await io.read(idLen + 1, 500);
  await ack("Get ID (end)");
  const productId = (pid[0]! << 8) | pid[1]!;
  if (target.chipIds && !target.chipIds.includes(productId)) {
    throw new FlashError("WRONG_CHIP", `The chip reports product ID 0x${productId.toString(16)}, which isn't in the ${target.name} series list (${target.chipIds.map((x) => `0x${x.toString(16)}`).join(", ")}). Nothing was written. Check the port, or fix the hardware in firmware/build.json.`);
  }
  const extErase = [0x44, 0x45].find((c) => supported.includes(c));
  if (!supported.includes(0x31) || !(extErase || supported.includes(0x43))) {
    throw new FlashError("UNSUPPORTED", "This bootloader doesn't offer write and erase commands.");
  }

  // 3. Erase everything. (Slow on large chips.)
  onProgress({ phase: "erase", fraction: 0, message: "Erasing the flash" });
  if (extErase) {
    await cmd(extErase, "Extended Erase", 3000);
    await io.write(Uint8Array.from([0xff, 0xff, 0x00]));
  } else {
    await cmd(0x43, "Erase", 3000);
    await io.write(Uint8Array.from([0xff, 0x00]));
  }
  await ack("the mass erase", 60_000);

  // 4. Write in 256-byte chunks (a multiple of 4, as required).
  const padded = new Uint8Array(Math.ceil(image.data.length / 4) * 4).fill(0xff);
  padded.set(image.data);
  const chunks = Math.ceil(padded.length / CHUNK);
  for (let c = 0; c < chunks; c++) {
    const part = padded.subarray(c * CHUNK, (c + 1) * CHUNK);
    await cmd(0x31, "Write Memory");
    await address(image.start + c * CHUNK, "the write address");
    const body = [part.length - 1, ...part];
    await io.write(Uint8Array.from([...body, xor(body)]));
    await ack("a data block", 5000);
    onProgress({ phase: "write", fraction: (c + 1) / chunks, message: `Writing ${Math.min((c + 1) * CHUNK, padded.length).toLocaleString()} of ${padded.length.toLocaleString()} bytes` });
  }

  // 5. Read it back.
  for (let c = 0; c < chunks; c++) {
    const want = padded.subarray(c * CHUNK, (c + 1) * CHUNK);
    await cmd(0x11, "Read Memory");
    await address(image.start + c * CHUNK, "the read address");
    await io.write(Uint8Array.from([want.length - 1, (want.length - 1) ^ 0xff]));
    await ack("the read length");
    const got = await io.read(want.length, 3000);
    for (let i = 0; i < want.length; i++) {
      if (got[i] !== want[i]) {
        throw new FlashError("VERIFY_FAILED", `Read-back differs at 0x${(image.start + c * CHUNK + i).toString(16)}: wrote 0x${want[i]!.toString(16)}, read 0x${got[i]!.toString(16)}. Try again.`);
      }
    }
    onProgress({ phase: "verify", fraction: (c + 1) / chunks, message: `Verifying ${Math.min((c + 1) * CHUNK, padded.length).toLocaleString()} of ${padded.length.toLocaleString()} bytes` });
  }

  // 6. Start the program (best effort: some bootloaders stay put until the next reset).
  try {
    await cmd(0x21, "Go");
    await address(image.start, "the start address");
  } catch { /* the data is on the chip either way */ }
  onProgress({ phase: "done", fraction: 1, message: `Uploaded ${image.data.length.toLocaleString()} bytes and verified them` });
}

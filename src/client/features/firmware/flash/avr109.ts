/**
 * AVR109 ("butterfly") uploader, spoken by the Caterina bootloader on
 * Arduino Leonardo, Micro and Pro Micro boards (ATmega32U4). Getting INTO the
 * bootloader (a 1200 baud touch, then a new USB device) is the caller's job.
 */
import type { AvrFlashTarget } from "@meknovia/shared";
import type { HexImage } from "./intel-hex.js";
import { FlashError, hex, type ProgressFn, type SerialIO } from "./common.js";

const CR = 0x0d;
const ascii = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));

/** Is this port talking to an AVR109 bootloader? Returns its identifier, or null for anything else (e.g. a running sketch). */
export async function probeAvr109(io: SerialIO): Promise<string | null> {
  try {
    await io.flush();
    await io.write(ascii("S"));
    const id = await io.read(7, 400);
    await io.flush(); // Caterina's id is one character longer than the 7 that identify it.
    const text = String.fromCharCode(...id);
    return /^(CATERIN|AVRBOOT)/.test(text) ? text : null;
  } catch {
    return null;
  }
}

export async function flashAvr109(io: SerialIO, image: HexImage, target: AvrFlashTarget, onProgress: ProgressFn = () => undefined): Promise<void> {
  const limit = target.flashBytes - target.bootloaderBytes;
  if (image.start + image.data.length > limit) {
    throw new FlashError("TOO_BIG", `This program ends at ${image.start + image.data.length} bytes, past the ${limit} bytes available on the ${target.name} (the bootloader lives above that). Nothing was written.`);
  }
  if (image.start % target.pageBytes !== 0) {
    throw new FlashError("PROTOCOL", `The program starts at address ${image.start}, not on a ${target.pageBytes}-byte page boundary. Nothing was written.`);
  }

  async function expectCr(what: string) {
    const r = await io.read(1, 2000);
    if (r[0] !== CR) throw new FlashError("PROTOCOL", `The bootloader didn't acknowledge ${what} (got ${hex(r)}).`);
  }

  onProgress({ phase: "sync", fraction: 0, message: "Talking to the bootloader" });
  const id = await probeAvr109(io);
  if (!id) throw new FlashError("NO_SYNC", "That port isn't a Leonardo-style bootloader. The board must be in its bootloader (it restarts into it for a few seconds).");

  onProgress({ phase: "identify", fraction: 0, message: "Reading the chip's signature" });
  await io.write(ascii("s"));
  const rev = await io.read(3, 500); // sent last byte first
  const sig = [rev[2]!, rev[1]!, rev[0]!];
  if (sig.some((b, i) => b !== target.signature[i])) {
    throw new FlashError("WRONG_CHIP", `The chip on this port reports signature ${hex(sig)}, but the project is configured for ${target.name} (${hex(target.signature)}). Nothing was written. Pick the right port, or fix the hardware in firmware/build.json.`);
  }
  await io.write(ascii("b"));
  const bs = await io.read(3, 500);
  const block = bs[0] === 0x59 ? Math.min((bs[1]! << 8) | bs[2]!, target.pageBytes) : 0;
  if (!block || target.pageBytes % block !== 0) throw new FlashError("PROTOCOL", "The bootloader doesn't support block writes the way this uploader needs.");
  await io.write(ascii("P"));
  await expectCr("entering programming mode");

  const padded = new Uint8Array(Math.ceil(image.data.length / block) * block).fill(0xff);
  padded.set(image.data);
  const blocks = padded.length / block;
  const setAddress = async (byteAddr: number) => {
    const w = byteAddr >>> 1;
    await io.write(Uint8Array.from([0x41, (w >> 8) & 0xff, w & 0xff]));
    await expectCr("the address");
  };
  for (let b = 0; b < blocks; b++) {
    await setAddress(image.start + b * block);
    await io.write(Uint8Array.from([0x42, (block >> 8) & 0xff, block & 0xff, 0x46, ...padded.subarray(b * block, (b + 1) * block)]));
    await expectCr(`block ${b + 1}`);
    onProgress({ phase: "write", fraction: (b + 1) / blocks, message: `Writing block ${b + 1} of ${blocks}` });
  }
  for (let b = 0; b < blocks; b++) {
    const addr = image.start + b * block;
    await setAddress(addr);
    await io.write(Uint8Array.from([0x67, (block >> 8) & 0xff, block & 0xff, 0x46]));
    const back = await io.read(block, 2000);
    for (let i = 0; i < block; i++) {
      if (back[i] !== padded[b * block + i]) {
        throw new FlashError("VERIFY_FAILED", `Read-back differs at byte ${addr + i}: wrote 0x${padded[b * block + i]!.toString(16)}, read 0x${back[i]!.toString(16)}. The board may not run correctly. Try again.`);
      }
    }
    onProgress({ phase: "verify", fraction: (b + 1) / blocks, message: `Verifying block ${b + 1} of ${blocks}` });
  }
  await io.write(ascii("L"));
  await expectCr("leaving programming mode");
  await io.write(ascii("E")); // start the program
  try {
    await expectCr("starting the program");
  } catch { /* the board may drop off USB before it answers */ }
  onProgress({ phase: "done", fraction: 1, message: `Uploaded ${image.data.length.toLocaleString()} bytes and verified them` });
}

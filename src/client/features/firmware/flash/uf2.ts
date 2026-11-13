/**
 * UF2 uploads: the board shows up as a USB drive in bootloader mode (Raspberry
 * Pi Pico's RPI-RP2), and a .uf2 file copied onto it is flashed. The browser
 * does that copy through the File System Access API.
 */
import type { FlashTarget } from "@meknovia/shared";
import { FlashError, type ProgressFn } from "./common.js";

const MAGIC0 = 0x0a324655;
const MAGIC1 = 0x9e5d5157;
const MAGIC_END = 0x0ab16f30;
const FLAG_FAMILY = 0x2000;

export interface Uf2Info {
  blocks: number;
  /** Payload bytes (not counting block overhead). */
  bytes: number;
  family: number | null;
}

/** Checks every 512-byte block. Throws BAD_IMAGE with the reason when the file isn't a sound UF2. */
export function parseUf2(data: Uint8Array): Uf2Info {
  if (data.length === 0 || data.length % 512 !== 0) throw new FlashError("BAD_IMAGE", "This isn't a UF2 file (its size isn't a multiple of 512 bytes).");
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const total = data.length / 512;
  let bytes = 0;
  let family: number | null = null;
  for (let i = 0; i < total; i++) {
    const o = i * 512;
    if (v.getUint32(o, true) !== MAGIC0 || v.getUint32(o + 4, true) !== MAGIC1 || v.getUint32(o + 508, true) !== MAGIC_END) {
      throw new FlashError("BAD_IMAGE", `Block ${i + 1} of the UF2 file is damaged (bad magic numbers).`);
    }
    const flags = v.getUint32(o + 8, true);
    const size = v.getUint32(o + 16, true);
    if (size > 476) throw new FlashError("BAD_IMAGE", `Block ${i + 1} claims ${size} bytes of data, which can't fit.`);
    if (v.getUint32(o + 20, true) !== i || v.getUint32(o + 24, true) !== total) throw new FlashError("BAD_IMAGE", `The UF2 file's blocks are out of order or incomplete (at block ${i + 1}).`);
    const f = flags & FLAG_FAMILY ? v.getUint32(o + 28, true) : null;
    if (i === 0) family = f;
    else if (f !== family) throw new FlashError("BAD_IMAGE", "The UF2 file mixes blocks for different chip families.");
    bytes += size;
  }
  return { blocks: total, bytes, family };
}

/** The minimum of the File System Access API that this needs, so it can be tested. */
export interface DirLike {
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileLike>;
}
export interface FileLike {
  getFile(): Promise<{ text(): Promise<string> }>;
  createWritable(): Promise<{ write(data: Uint8Array): Promise<void>; close(): Promise<void> }>;
}

/** Copies the UF2 to the drive after checking the drive and the file belong to the chip. */
export async function flashUf2Drive(dir: DirLike, data: Uint8Array, target: FlashTarget, onProgress: ProgressFn = () => undefined): Promise<void> {
  onProgress({ phase: "identify", fraction: 0, message: "Checking the drive and the file" });
  const info = parseUf2(data);
  if (target.uf2Family != null && info.family !== target.uf2Family) {
    throw new FlashError("WRONG_CHIP", `This UF2 file is for chip family 0x${(info.family ?? 0).toString(16)}, not the ${target.name} (0x${target.uf2Family.toString(16)}). Nothing was copied.`);
  }
  let text: string;
  try {
    text = await (await (await dir.getFileHandle("INFO_UF2.TXT")).getFile()).text();
  } catch {
    throw new FlashError("NO_SYNC", "That folder isn't a UF2 bootloader drive (no INFO_UF2.TXT). Hold BOOTSEL while plugging the board in, then choose the RPI-RP2 drive.");
  }
  const boardId = /Board-ID:\s*(\S+)/.exec(text)?.[1] ?? "";
  if (target.boardId && boardId !== target.boardId) {
    throw new FlashError("WRONG_CHIP", `This drive reports board ${boardId || "(unknown)"}, but the project is configured for ${target.name} (${target.boardId}). Nothing was copied.`);
  }

  onProgress({ phase: "write", fraction: 0.1, message: "Copying firmware.uf2 to the drive" });
  const file = await dir.getFileHandle("firmware.uf2", { create: true });
  const w = await file.createWritable();
  try {
    await w.write(data);
    await w.close();
  } catch (err) {
    // The board restarts and unmounts the moment the last block lands, which can surface as an error on close.
    // If the drive is gone, that is the finished upload; if it is still there, the write really failed.
    let gone = false;
    try {
      await dir.getFileHandle("INFO_UF2.TXT");
    } catch {
      gone = true;
    }
    if (!gone) throw new FlashError("PROTOCOL", `Copying to the drive failed: ${(err as Error).message}`);
  }
  onProgress({ phase: "done", fraction: 1, message: `Copied ${info.bytes.toLocaleString()} bytes. The board restarts by itself when the copy completes (UF2 drives can't be read back).` });
}

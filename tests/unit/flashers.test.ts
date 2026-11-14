import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { flashTargetFor, isAvrTarget, FLASH_PROTOCOLS, firmwareBuildConfigSchema, type AvrFlashTarget, type FlashTarget } from "../../src/shared/index.js";
import { parseIntelHex } from "../../src/client/features/firmware/flash/intel-hex.js";
import { FlashError, type Transport } from "../../src/client/features/firmware/flash/common.js";
import { flashStk500v2 } from "../../src/client/features/firmware/flash/stk500v2.js";
import { flashAvr109, probeAvr109 } from "../../src/client/features/firmware/flash/avr109.js";
import { flashStm32 } from "../../src/client/features/firmware/flash/stm32.js";
import { flashUf2Drive, parseUf2, type DirLike } from "../../src/client/features/firmware/flash/uf2.js";
import { md5 } from "../../src/client/features/firmware/flash/md5.js";
import { artifactProblem } from "../../src/client/features/firmware/flash/runners.js";
import { pickArtifact } from "../../src/server/modules/firmware/compiler.js";

const avrTarget = (mcu: string): AvrFlashTarget => {
  const t = flashTargetFor(mcu);
  if (!t || !isAvrTarget(t)) throw new Error(`no AVR target for ${mcu}`);
  return t;
};
const hexOf = (data: number[], start = 0) => {
  const rec = (a: number, t: number, d: number[]) => {
    const b = [d.length, (a >> 8) & 0xff, a & 0xff, t, ...d];
    return `:${[...b, (-b.reduce((x, y) => x + y, 0)) & 0xff].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
  };
  const out: string[] = [];
  for (let i = 0; i < data.length; i += 16) out.push(rec(start + i, 0, data.slice(i, i + 16)));
  return `${out.join("\n")}\n:00000001FF`;
};
const program = (n = 600) => Array.from({ length: n }, (_, i) => (i * 13 + 5) & 0xff);
const noop = () => undefined;
const code = (e: unknown) => (e as FlashError).code;

/** A byte queue with timeouts like a real port. */
function wire() {
  let out: number[] = [];
  return {
    push: (...b: number[]) => void out.push(...b),
    read: async (n: number): Promise<Uint8Array> => {
      if (out.length < n) throw new Error("timeout");
      return Uint8Array.from(out.splice(0, n));
    },
    clear: () => void (out = []),
  };
}

describe("flash targets", () => {
  it("recognises each supported family and nothing it can't check", () => {
    expect(flashTargetFor("ATmega2560")).toMatchObject({ family: "avr", protocols: ["stk500v2"], signature: [0x1e, 0x98, 0x01], pageBytes: 256 });
    expect(flashTargetFor("ATmega32U4")).toMatchObject({ protocols: ["avr109"], signature: [0x1e, 0x95, 0x87] });
    expect(flashTargetFor("ESP32")).toMatchObject({ family: "esp", espChip: "ESP32" });
    expect(flashTargetFor("ESP32-S3 (dual core)")?.espChip).toBe("ESP32-S3");
    expect(flashTargetFor("ESP32-WROOM-32")?.espChip).toBe("ESP32");
    expect(flashTargetFor("esp32-c3")?.espChip).toBe("ESP32-C3");
    expect(flashTargetFor("RP2040")).toMatchObject({ family: "rp2", protocols: ["uf2-drive"], uf2Family: 0xe48bff56, boardId: "RPI-RP2" });
    expect(flashTargetFor("STM32F103C8")).toMatchObject({ family: "stm32", protocols: ["stm32-uart"] });
    expect(flashTargetFor("STM32F103C8")?.chipIds).toContain(0x410);
    expect(flashTargetFor("STM32F407VG")?.chipIds).toContain(0x413);
    expect(flashTargetFor("ESP8266")).toBeNull();
    expect(flashTargetFor("RP2350")).toBeNull();
    expect(flashTargetFor("MOS 6502")).toBeNull();
    expect(flashTargetFor("STM32")).toBeNull();
  });
  it("accepts every protocol in the schema and rejects others", () => {
    const base = { format: "meknovia.firmware/2", hardware: { name: "x", mcu: "ESP32" }, sourceDir: "firmware/main", toolchain: { kind: "none", reason: "x" } };
    for (const p of FLASH_PROTOCOLS) expect(firmwareBuildConfigSchema.safeParse({ ...base, flashing: { protocol: p } }).success).toBe(true);
    expect(firmwareBuildConfigSchema.safeParse({ ...base, flashing: { protocol: "dfu" } }).success).toBe(false);
  });
});

describe("build output choice", () => {
  it("keeps the merged ESP image, the UF2, or the hex; never a bootloader or partition table", () => {
    expect(pickArtifact(["main.ino.bin", "main.ino.bootloader.bin", "main.ino.partitions.bin", "main.ino.merged.bin", "main.ino.elf"])).toBe("main.ino.merged.bin");
    expect(pickArtifact(["main.ino.bootloader.bin", "boot_app0.bin", "main.ino.bin"])).toBe("main.ino.bin");
    expect(pickArtifact(["main.ino.bin", "main.ino.elf", "main.ino.uf2", "main.ino.map"])).toBe("main.ino.uf2");
    expect(pickArtifact(["main.ino.elf", "main.ino.hex"])).toBe("main.ino.hex");
  });
  it("says what each upload needs", () => {
    expect(artifactProblem("esptool", "main.ino.bin")).toMatch(/merged/);
    expect(artifactProblem("esptool", "main.ino.merged.bin")).toBeNull();
    expect(artifactProblem("uf2-drive", "main.hex")).toMatch(/\.uf2/);
    expect(artifactProblem("stm32-uart", "x.bin")).toBeNull();
    expect(artifactProblem("stk500v2", "x.bin")).toMatch(/\.hex/);
    expect(artifactProblem("avr109", null)).toMatch(/Build/);
  });
});

describe("md5", () => {
  it("matches the reference for awkward lengths", () => {
    for (const n of [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 1000, 4097]) {
      const d = randomBytes(n);
      expect(md5(new Uint8Array(d)), `length ${n}`).toBe(createHash("md5").update(d).digest("hex"));
    }
  });
});

// ---------------------------------------------------------------------------
// STK500 v2: Arduino Mega 2560
// ---------------------------------------------------------------------------
function fakeMega(opts: { signature?: number[]; resetsBeforeAnswering?: number; corruptAt?: number } = {}) {
  const w = wire();
  const flash = new Uint8Array(262144).fill(0xff);
  const sig = opts.signature ?? [0x1e, 0x98, 0x01];
  let inbuf: number[] = [];
  let addr = 0;
  let resets = 0;
  let programmed = false;
  const frame = (seq: number, body: number[]) => {
    const m = [0x1b, seq, body.length >> 8, body.length & 0xff, 0x0e, ...body];
    m.push(m.reduce((a, b) => a ^ b, 0));
    w.push(...m);
  };
  const handle = () => {
    for (;;) {
      if (inbuf.length < 5) return;
      if (inbuf[0] !== 0x1b) { inbuf.shift(); continue; }
      const len = (inbuf[2]! << 8) | inbuf[3]!;
      if (inbuf.length < 6 + len) return;
      const msg = inbuf.splice(0, 6 + len);
      if (msg.reduce((a, b) => a ^ b, 0) !== 0) continue;
      const seq = msg[1]!;
      const body = msg.slice(5, 5 + len);
      const c = body[0]!;
      if (c === 0x01 && resets <= (opts.resetsBeforeAnswering ?? 0) - 1) continue;
      if (c === 0x01) frame(seq, [0x01, 0, 8, ...Buffer.from("AVRISP_2")]);
      else if (c === 0x10 || c === 0x11) frame(seq, [c, 0]);
      else if (c === 0x1d) frame(seq, [0x1d, 0, 0, 0, 0, sig[body[6]!]!, 0]);
      else if (c === 0x06) { addr = (((body[1]! & 0x7f) << 24) | (body[2]! << 16) | (body[3]! << 8) | body[4]!) * 2; frame(seq, [0x06, 0]); }
      else if (c === 0x13) {
        const size = (body[1]! << 8) | body[2]!;
        if (body[3] !== 0xc1) { frame(seq, [c, 0xc0]); continue; }
        const data = body.slice(10, 10 + size);
        if (opts.corruptAt === addr) data[5] = (data[5]! ^ 0xff) & 0xff;
        flash.set(data, addr);
        programmed = true;
        frame(seq, [0x13, 0]);
      } else if (c === 0x14) {
        const size = (body[1]! << 8) | body[2]!;
        frame(seq, [0x14, 0, ...flash.subarray(addr, addr + size), 0]);
      } else frame(seq, [c, 0xc0]);
    }
  };
  const t: Transport = {
    async write(d) { inbuf.push(...d); handle(); },
    read: w.read,
    async flush() { w.clear(); },
    async resetIntoBootloader() { resets++; },
  };
  return { t, flash, get programmed() { return programmed; }, get resets() { return resets; } };
}

describe("STK500v2 (Mega 2560)", () => {
  const target = avrTarget("ATmega2560");
  it("writes above 64 KB too, and reads everything back", async () => {
    const data = program(70000); // crosses the 64 KB byte boundary into extended addressing
    const big = new Uint8Array(data);
    // Build the HEX in extended-linear form for the part above 64 KB.
    const lines: string[] = [];
    for (let seg = 0; seg * 65536 < big.length; seg++) {
      lines.push(`:02000004${seg.toString(16).padStart(4, "0")}00`.replace(/..$/, ((-(0x02 + 0x04 + seg) & 0xff)).toString(16).padStart(2, "0").toUpperCase()));
      const part = [...big.subarray(seg * 65536, (seg + 1) * 65536)];
      for (let i = 0; i < part.length; i += 16) lines.push(hexOf(part.slice(i, i + 16), i).split("\n")[0]!);
    }
    lines.push(":00000001FF");
    const board = fakeMega();
    await flashStk500v2(board.t, parseIntelHex(lines.join("\n")), target, noop);
    expect([...board.flash.subarray(0, data.length)]).toEqual(data);
    expect(board.flash[data.length + 300]).toBe(0xff);
  }, 30_000);

  it("retries the reset when the bootloader isn't ready", async () => {
    const b = fakeMega({ resetsBeforeAnswering: 2 });
    await flashStk500v2(b.t, parseIntelHex(hexOf(program())), target);
    expect(b.resets).toBeGreaterThanOrEqual(2);
    expect([...b.flash.subarray(0, 600)]).toEqual(program());
  });
  it("refuses a different chip before writing", async () => {
    const b = fakeMega({ signature: [0x1e, 0x98, 0x02] });
    expect(code(await flashStk500v2(b.t, parseIntelHex(hexOf(program())), target).then(() => null, (e) => e))).toBe("WRONG_CHIP");
    expect(b.programmed).toBe(false);
  });
  it("refuses to reach the bootloader area", async () => {
    const b = fakeMega();
    const img = parseIntelHex(hexOf(new Array(8).fill(1), 0).replace(":00000001FF", `:020000040003F7\n${hexOf([1, 2, 3, 4], 0xe000).split("\n")[0]}\n:00000001FF`));
    expect(code(await flashStk500v2(b.t, img, target).then(() => null, (e) => e))).toBe("TOO_BIG");
    expect(b.programmed).toBe(false);
  });
  it("detects a bad write", async () => {
    const b = fakeMega({ corruptAt: 256 });
    expect(code(await flashStk500v2(b.t, parseIntelHex(hexOf(program())), target).then(() => null, (e) => e))).toBe("VERIFY_FAILED");
  });
  it("gives up cleanly when nothing answers", async () => {
    const b = fakeMega({ resetsBeforeAnswering: 99 });
    expect(code(await flashStk500v2(b.t, parseIntelHex(hexOf(program())), target).then(() => null, (e) => e))).toBe("NO_SYNC");
    expect(b.programmed).toBe(false);
  }, 30_000);
});

// ---------------------------------------------------------------------------
// AVR109: Leonardo / Caterina
// ---------------------------------------------------------------------------
function fakeCaterina(opts: { sketchRunning?: boolean; signature?: number[]; corruptAt?: number } = {}) {
  const w = wire();
  const flash = new Uint8Array(32768).fill(0xff);
  const sig = opts.signature ?? [0x1e, 0x95, 0x87];
  let inbuf: number[] = [];
  let addr = 0;
  let programmed = false;
  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
  const handle = () => {
    if (opts.sketchRunning) { inbuf = []; return; }
    for (;;) {
      const c = inbuf[0];
      if (c === undefined) return;
      const ch = String.fromCharCode(c);
      let need = 1;
      if (ch === "A") need = 3;
      else if (ch === "B") { if (inbuf.length < 4) return; need = 4 + ((inbuf[1]! << 8) | inbuf[2]!); }
      else if (ch === "g") need = 4;
      if (inbuf.length < need) return;
      const m = inbuf.splice(0, need);
      if (ch === "S") w.push(...ascii("CATERINA"));
      else if (ch === "p") w.push(...ascii("S"));
      else if (ch === "s") w.push(sig[2]!, sig[1]!, sig[0]!);
      else if (ch === "b") w.push(...ascii("Y"), 0, 128);
      else if (ch === "P" || ch === "L" || ch === "E") w.push(0x0d);
      else if (ch === "A") { addr = ((m[1]! << 8) | m[2]!) * 2; w.push(0x0d); }
      else if (ch === "B") {
        const size = (m[1]! << 8) | m[2]!;
        const data = m.slice(4);
        if (opts.corruptAt === addr) data[2] = (data[2]! ^ 0xff) & 0xff;
        flash.set(data.slice(0, size), addr);
        programmed = true;
        w.push(0x0d);
      } else if (ch === "g") {
        const size = (m[1]! << 8) | m[2]!;
        w.push(...flash.subarray(addr, addr + size));
      }
    }
  };
  const io = {
    async write(d: Uint8Array) { inbuf.push(...d); handle(); },
    read: w.read,
    async flush() { w.clear(); },
  };
  return { io, flash, get programmed() { return programmed; } };
}

describe("AVR109 (Leonardo)", () => {
  const target = avrTarget("ATmega32U4");
  it("recognises its bootloader and not a running sketch", async () => {
    expect(await probeAvr109(fakeCaterina().io)).toMatch(/^CATERIN/);
    expect(await probeAvr109(fakeCaterina({ sketchRunning: true }).io)).toBeNull();
  });
  it("writes, verifies and starts the program", async () => {
    const b = fakeCaterina();
    await flashAvr109(b.io, parseIntelHex(hexOf(program(500))), target);
    expect([...b.flash.subarray(0, 500)]).toEqual(program(500));
  });
  it("refuses a different chip", async () => {
    const b = fakeCaterina({ signature: [0x1e, 0x95, 0x0f] });
    expect(code(await flashAvr109(b.io, parseIntelHex(hexOf(program())), target).then(() => null, (e) => e))).toBe("WRONG_CHIP");
    expect(b.programmed).toBe(false);
  });
  it("refuses when the port isn't the bootloader", async () => {
    const b = fakeCaterina({ sketchRunning: true });
    expect(code(await flashAvr109(b.io, parseIntelHex(hexOf(program())), target).then(() => null, (e) => e))).toBe("NO_SYNC");
  });
  it("refuses a program that would overwrite the bootloader", async () => {
    const b = fakeCaterina();
    const img = parseIntelHex(`${hexOf([1, 2, 3, 4], 0x7800).split("\n")[0]}\n:00000001FF`);
    expect(code(await flashAvr109(b.io, img, target).then(() => null, (e) => e))).toBe("TOO_BIG");
    expect(b.programmed).toBe(false);
  });
  it("detects a bad write", async () => {
    const b = fakeCaterina({ corruptAt: 128 });
    expect(code(await flashAvr109(b.io, parseIntelHex(hexOf(program())), target).then(() => null, (e) => e))).toBe("VERIFY_FAILED");
  });
});

// ---------------------------------------------------------------------------
// STM32 system bootloader
// ---------------------------------------------------------------------------
function fakeStm32(opts: { pid?: number; silent?: boolean; readProtected?: boolean; corruptAt?: number; noExtendedErase?: boolean } = {}) {
  const w = wire();
  const BASE = 0x08000000;
  const flash = new Uint8Array(65536).fill(0xaa); // not blank: proves the erase happened
  let inbuf: number[] = [];
  let state: "idle" | "erase" | "waddr" | "wdata" | "raddr" | "rlen" | "goaddr" | "erase1" = "idle";
  let addr = 0;
  let awake = false;
  let erased = false;
  const ACK = 0x79, NACK = 0x1f;
  const commands = opts.noExtendedErase ? [0x00, 0x02, 0x11, 0x21, 0x31, 0x43] : [0x00, 0x02, 0x11, 0x21, 0x31, 0x44];
  const xor = (a: number[]) => a.reduce((x, y) => x ^ y, 0);
  const handle = () => {
    if (opts.silent) { inbuf = []; return; }
    for (;;) {
      if (inbuf.length === 0) return;
      if (state === "idle") {
        if (inbuf[0] === 0x7f) { inbuf.shift(); w.push(awake ? NACK : ACK); awake = true; continue; }
        if (inbuf.length < 2) return;
        const [c, n] = inbuf.splice(0, 2) as [number, number];
        if ((c ^ 0xff) !== n) { w.push(NACK); continue; }
        if ((c === 0x11) && opts.readProtected) { w.push(NACK); continue; }
        w.push(ACK);
        if (c === 0x00) w.push(commands.length, 0x31, ...commands, ACK);
        else if (c === 0x02) w.push(1, (opts.pid ?? 0x410) >> 8, (opts.pid ?? 0x410) & 0xff, ACK);
        else if (c === 0x44) state = "erase";
        else if (c === 0x43) state = "erase1";
        else if (c === 0x31) state = "waddr";
        else if (c === 0x11) state = "raddr";
        else if (c === 0x21) state = "goaddr";
        continue;
      }
      if (state === "erase") { if (inbuf.length < 3) return; inbuf.splice(0, 3); flash.fill(0xff); erased = true; w.push(ACK); state = "idle"; continue; }
      if (state === "erase1") { if (inbuf.length < 2) return; inbuf.splice(0, 2); flash.fill(0xff); erased = true; w.push(ACK); state = "idle"; continue; }
      if (state === "waddr" || state === "raddr" || state === "goaddr") {
        if (inbuf.length < 5) return;
        const m = inbuf.splice(0, 5);
        if (xor(m.slice(0, 4)) !== m[4]) { w.push(NACK); state = "idle"; continue; }
        addr = (m[0]! * 2 ** 24) + (m[1]! << 16) + (m[2]! << 8) + m[3]! - BASE;
        w.push(ACK);
        state = state === "waddr" ? "wdata" : state === "raddr" ? "rlen" : "idle";
        continue;
      }
      if (state === "wdata") {
        const n = inbuf[0]! + 1;
        if (inbuf.length < n + 2) return;
        const m = inbuf.splice(0, n + 2);
        if (xor(m.slice(0, n + 1)) !== m[n + 1]) { w.push(NACK); state = "idle"; continue; }
        if (!erased) { w.push(NACK); state = "idle"; continue; }
        const data = m.slice(1, n + 1);
        if (opts.corruptAt === addr) data[3] = (data[3]! ^ 0xff) & 0xff;
        flash.set(data, addr);
        w.push(ACK);
        state = "idle";
        continue;
      }
      if (state === "rlen") {
        if (inbuf.length < 2) return;
        const [n, chk] = inbuf.splice(0, 2) as [number, number];
        if ((n ^ 0xff) !== chk) { w.push(NACK); state = "idle"; continue; }
        w.push(ACK, ...flash.subarray(addr, addr + n + 1));
        state = "idle";
        continue;
      }
    }
  };
  const io = { async write(d: Uint8Array) { inbuf.push(...d); handle(); }, read: w.read, async flush() { w.clear(); } };
  return { io, flash, BASE, get erased() { return erased; } };
}

describe("STM32 serial bootloader", () => {
  const target = flashTargetFor("STM32F103C8") as FlashTarget;
  const image = (n = 700) => parseIntelHex(`:020000040800F2\n${hexOf(program(n)).split("\n").slice(0, -1).join("\n")}\n:00000001FF`);
  it("erases, writes at the flash base, reads back", async () => {
    const b = fakeStm32();
    await flashStm32(b.io, image(), target);
    expect(b.erased).toBe(true);
    expect([...b.flash.subarray(0, 700)]).toEqual(program(700));
    expect(b.flash[1000]).toBe(0xff);
  });
  it("works with the older Erase command too", async () => {
    const b = fakeStm32({ noExtendedErase: true });
    await flashStm32(b.io, image(300), target);
    expect([...b.flash.subarray(0, 300)]).toEqual(program(300));
  });
  it("refuses a chip from another series, before erasing", async () => {
    const b = fakeStm32({ pid: 0x413 });
    expect(code(await flashStm32(b.io, image(), target).then(() => null, (e) => e))).toBe("WRONG_CHIP");
    expect(b.erased).toBe(false);
  });
  it("explains a silent chip", async () => {
    const b = fakeStm32({ silent: true });
    const err = await flashStm32(b.io, image(), target).then(() => null, (e) => e as FlashError);
    expect(err?.code).toBe("NO_SYNC");
    expect(err?.message).toMatch(/BOOT0/);
  }, 20_000);
  it("explains a read-protected chip", async () => {
    const b = fakeStm32({ readProtected: true });
    const err = await flashStm32(b.io, image(), target).then(() => null, (e) => e as FlashError);
    expect(err?.code).toBe("PROTOCOL");
    expect(err?.message).toMatch(/protect/i);
  });
  it("detects a bad write and an image below flash", async () => {
    const bad = fakeStm32({ corruptAt: 256 });
    expect(code(await flashStm32(bad.io, image(), target).then(() => null, (e) => e))).toBe("VERIFY_FAILED");
    const b = fakeStm32();
    expect(code(await flashStm32(b.io, parseIntelHex(hexOf(program(10))), target).then(() => null, (e) => e))).toBe("BAD_IMAGE");
    expect(b.erased).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// UF2 drive (RP2040)
// ---------------------------------------------------------------------------
function uf2(blocks: number, family: number | null = 0xe48bff56): Uint8Array {
  const out = new Uint8Array(blocks * 512);
  const v = new DataView(out.buffer);
  for (let i = 0; i < blocks; i++) {
    const o = i * 512;
    v.setUint32(o, 0x0a324655, true); v.setUint32(o + 4, 0x9e5d5157, true);
    v.setUint32(o + 8, family == null ? 0 : 0x2000, true);
    v.setUint32(o + 12, 0x10000000 + i * 256, true); v.setUint32(o + 16, 256, true);
    v.setUint32(o + 20, i, true); v.setUint32(o + 24, blocks, true); v.setUint32(o + 28, family ?? 0, true);
    v.setUint32(o + 508, 0x0ab16f30, true);
  }
  return out;
}
function fakeDrive(opts: { info?: string | null; closeFails?: boolean; vanishesOnWrite?: boolean } = {}) {
  const files = new Map<string, Uint8Array | string>();
  if (opts.info !== null) files.set("INFO_UF2.TXT", opts.info ?? "UF2 Bootloader v3.0\nModel: Raspberry Pi RP2\nBoard-ID: RPI-RP2\n");
  const dir: DirLike = {
    async getFileHandle(name, o) {
      if (!files.has(name) && !o?.create) throw Object.assign(new Error("not found"), { name: "NotFoundError" });
      return {
        async getFile() { return { text: async () => String(files.get(name)) }; },
        async createWritable() {
          return {
            async write(d: Uint8Array) { files.set(name, d); },
            async close() {
              if (opts.vanishesOnWrite) files.delete("INFO_UF2.TXT");
              if (opts.closeFails) throw new Error("The device was removed");
            },
          };
        },
      };
    },
  };
  return { dir, files };
}

describe("UF2 drive", () => {
  const target = flashTargetFor("RP2040") as FlashTarget;
  it("validates the file", () => {
    expect(parseUf2(uf2(4))).toEqual({ blocks: 4, bytes: 1024, family: 0xe48bff56 });
    expect(code((() => { try { parseUf2(new Uint8Array(100)); } catch (e) { return e; } })())).toBe("BAD_IMAGE");
    const damaged = uf2(3); damaged[512 + 3] = 0;
    expect(() => parseUf2(damaged)).toThrow(/damaged/);
    const gap = uf2(3); new DataView(gap.buffer).setUint32(512 * 2 + 20, 7, true);
    expect(() => parseUf2(gap)).toThrow(/order/);
  });
  it("copies to the drive", async () => {
    const d = fakeDrive();
    await flashUf2Drive(d.dir, uf2(8), target);
    expect(d.files.get("firmware.uf2")).toBeInstanceOf(Uint8Array);
  });
  it("refuses a file for another chip family, and a folder that isn't a UF2 drive", async () => {
    const d = fakeDrive();
    expect(code(await flashUf2Drive(d.dir, uf2(2, 0xada52840), target).then(() => null, (e) => e))).toBe("WRONG_CHIP");
    expect(d.files.has("firmware.uf2")).toBe(false);
    expect(code(await flashUf2Drive(fakeDrive({ info: null }).dir, uf2(2), target).then(() => null, (e) => e))).toBe("NO_SYNC");
    expect(code(await flashUf2Drive(fakeDrive({ info: "Board-ID: SAMD21\n" }).dir, uf2(2), target).then(() => null, (e) => e))).toBe("WRONG_CHIP");
  });
  it("treats the drive vanishing during the copy as the board restarting, but a failed copy as a failure", async () => {
    await expect(flashUf2Drive(fakeDrive({ closeFails: true, vanishesOnWrite: true }).dir, uf2(2), target)).resolves.toBeUndefined();
    expect(code(await flashUf2Drive(fakeDrive({ closeFails: true }).dir, uf2(2), target).then(() => null, (e) => e))).toBe("PROTOCOL");
  });
});

// ---------------------------------------------------------------------------
// ESP32 through esptool-js (mocked: the real one needs a chip)
// ---------------------------------------------------------------------------
const espCalls: { written?: { address: number; length: number }[]; md5?: string; after?: string; disconnected: boolean } = { disconnected: false };
let espChipName = "ESP32";
vi.mock("esptool-js", () => ({
  Transport: class { async disconnect() { espCalls.disconnected = true; } },
  ESPLoader: class {
    chip = { get CHIP_NAME() { return espChipName; } };
    async main() { return `${espChipName} (revision v1.0)`; }
    async writeFlash(o: { fileArray: { data: Uint8Array; address: number }[]; calculateMD5Hash: (d: Uint8Array) => string; reportProgress: (i: number, w: number, t: number) => void }) {
      espCalls.written = o.fileArray.map((f) => ({ address: f.address, length: f.data.length }));
      espCalls.md5 = o.calculateMD5Hash(o.fileArray[0]!.data);
      o.reportProgress(0, 50, 100);
    }
    async after(m: string) { espCalls.after = m; }
  },
}));

describe("ESP32 (esptool-js)", () => {
  const image = () => { const d = new Uint8Array(0x3000).fill(0xff); d[0x1000] = 0xe9; return d; };
  it("flashes a merged image at 0, with an MD5 check, then restarts the chip", async () => {
    const { flashEsp } = await import("../../src/client/features/firmware/flash/esp.js");
    espChipName = "ESP32";
    const img = image();
    await flashEsp({} as SerialPort, img, flashTargetFor("ESP32-WROOM-32") as FlashTarget, 460800);
    expect(espCalls.written).toEqual([{ address: 0, length: 0x3000 }]);
    expect(espCalls.md5).toBe(createHash("md5").update(img).digest("hex"));
    expect(espCalls.after).toBe("hard_reset");
    expect(espCalls.disconnected).toBe(true);
  });
  it("refuses a different Espressif chip, and a file that isn't a complete image", async () => {
    const { flashEsp } = await import("../../src/client/features/firmware/flash/esp.js");
    espChipName = "ESP32-C3";
    espCalls.written = undefined;
    expect(code(await flashEsp({} as SerialPort, image(), flashTargetFor("ESP32") as FlashTarget, 115200).then(() => null, (e) => e))).toBe("WRONG_CHIP");
    expect(espCalls.written).toBeUndefined();
    espChipName = "ESP32";
    expect(code(await flashEsp({} as SerialPort, new Uint8Array(0x3000), flashTargetFor("ESP32") as FlashTarget, 115200).then(() => null, (e) => e))).toBe("BAD_IMAGE");
  });
});

// ---------------------------------------------------------------------------
// Properties: what must hold for ANY program, not just the ones we thought of
// ---------------------------------------------------------------------------
import fc from "fast-check";
import { extractPrices, singlePrice } from "../../src/server/modules/search/prices.js";

/** A byte array that isn't all 0xFF (all-0xFF is indistinguishable from erased flash). */
const programBytes = (max: number) => fc.uint8Array({ minLength: 1, maxLength: max }).filter((a) => a.some((b) => b !== 0xff));

describe("properties", () => {
  it("Intel HEX: encoding any bytes and parsing them back returns the same bytes at the same address", () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 1, maxLength: 600 }), fc.integer({ min: 0, max: 0x3ff }), (data, page) => {
        const start = page * 16;
        const img = parseIntelHex(hexOf([...data], start));
        expect(img.start).toBe(start);
        expect([...img.data]).toEqual([...data]);
      }),
      { numRuns: 150 },
    );
  });

  it("MD5 matches the reference for any input", () => {
    fc.assert(fc.property(fc.uint8Array({ maxLength: 3000 }), (d) => md5(d) === createHash("md5").update(d).digest("hex")), { numRuns: 300 });
  });

  it("STK500v2 (Mega): whatever fits is written and verified exactly, and the rest of flash stays erased", async () => {
    const t = avrTarget("ATmega2560");
    await fc.assert(
      fc.asyncProperty(programBytes(1500), async (data) => {
        const b = fakeMega();
        await flashStk500v2(b.t, parseIntelHex(hexOf([...data])), t);
        expect([...b.flash.subarray(0, data.length)]).toEqual([...data]);
        const pageEnd = Math.ceil(data.length / 256) * 256;
        expect(b.flash.subarray(data.length, pageEnd).every((x) => x === 0xff)).toBe(true);
        expect(b.flash[pageEnd]).toBe(0xff);
      }),
      { numRuns: 40 },
    );
  });

  it("AVR109 (Leonardo): same for any program", async () => {
    const t = avrTarget("ATmega32U4");
    await fc.assert(
      fc.asyncProperty(programBytes(1200), async (data) => {
        const b = fakeCaterina();
        await flashAvr109(b.io, parseIntelHex(hexOf([...data])), t);
        expect([...b.flash.subarray(0, data.length)]).toEqual([...data]);
      }),
      { numRuns: 40 },
    );
  });

  it("STM32 serial bootloader: any program is erased-then-written and reads back identical", async () => {
    const t = flashTargetFor("STM32F103C8") as FlashTarget;
    await fc.assert(
      fc.asyncProperty(programBytes(1100), async (data) => {
        const b = fakeStm32();
        const img = parseIntelHex(`:020000040800F2\n${hexOf([...data]).split("\n").slice(0, -1).join("\n")}\n:00000001FF`);
        await flashStm32(b.io, img, t);
        expect([...b.flash.subarray(0, data.length)]).toEqual([...data]);
      }),
      { numRuns: 30 },
    );
  });

  it("a program that doesn't fit is always refused before anything is written", async () => {
    const t = avrTarget("ATmega32U4");
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 32768 - 4096 + 1, max: 32768 }), async (end) => {
        const b = fakeCaterina();
        const err = await flashAvr109(b.io, parseIntelHex(hexOf([1], end - 1 - ((end - 1) % 16)).replace(/^/, "")), t).then(() => null, (e: unknown) => e);
        // Anything ending in the bootloader's 4 KB is refused and nothing is written.
        expect(err).toBeInstanceOf(FlashError);
        expect(b.programmed).toBe(false);
      }),
      { numRuns: 25 },
    );
  });

  it("prices: whatever text a page contains, an amount is positive, bounded, in a known currency, and a page with several amounts yields none", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 400 }), (text) => {
        const all = extractPrices(text);
        for (const p of all) {
          expect(p.amount).toBeGreaterThan(0);
          expect(p.amount).toBeLessThanOrEqual(100_000);
          expect(["USD", "EUR", "GBP", "NGN", "INR", "AUD", "CAD"]).toContain(p.currency);
        }
        const one = singlePrice(text);
        expect(one.price === null || all.length === 1).toBe(true);
      }),
      { numRuns: 300 },
    );
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 9999 }), fc.integer({ min: 1, max: 9999 }), (a, b) => {
        fc.pre(a !== b);
        expect(singlePrice(`Item $${a}.00 and another $${b}.00`).price).toBeNull();
        expect(singlePrice(`Item $${a}.00, only this, $${a}.00`).price?.amount).toBe(a);
      }),
      { numRuns: 100 },
    );
  });
});

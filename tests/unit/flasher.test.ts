import { describe, expect, it } from "vitest";
import { parseIntelHex } from "../../src/client/features/firmware/flash/intel-hex.js";
import { FlashError, flashStk500, type FlashProgress, type Transport } from "../../src/client/features/firmware/flash/stk500.js";
import { flashTargetFor, firmwareBuildConfigSchema, isAvrTarget } from "../../src/shared/index.js";

/** Intel HEX encoder for test fixtures. */
function toHex(data: number[], start = 0): string {
  const rec = (addr: number, type: number, d: number[]) => {
    const body = [d.length, (addr >> 8) & 0xff, addr & 0xff, type, ...d];
    const sum = (-body.reduce((a, v) => a + v, 0)) & 0xff;
    return `:${[...body, sum].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
  };
  const lines: string[] = [];
  for (let i = 0; i < data.length; i += 16) lines.push(rec(start + i, 0, data.slice(i, i + 16)));
  lines.push(":00000001FF");
  return lines.join("\n");
}

describe("Intel HEX", () => {
  it("parses data, fills gaps with erased bytes and verifies checksums", () => {
    const text = `${toHex([1, 2, 3]).split("\n")[0]}\n${toHex([9], 5)}`;
    const img = parseIntelHex(text);
    expect(img.start).toBe(0);
    expect([...img.data]).toEqual([1, 2, 3, 0xff, 0xff, 9]);
  });
  it("rejects a bad checksum, a missing end record and junk", () => {
    expect(() => parseIntelHex(toHex([1, 2, 3]).replace(/..\n/, "00\n"))).toThrow(/Checksum/);
    expect(() => parseIntelHex(toHex([1, 2, 3]).replace(":00000001FF", ""))).toThrow(/end-of-file/);
    expect(() => parseIntelHex("hello")).toThrow(/valid Intel HEX/);
    expect(() => parseIntelHex(":00000001FF")).toThrow(/no program data/);
  });
  it("honours extended linear addresses", () => {
    const text = `:020000040001F9\n${toHex([7], 0x10).split("\n")[0]}\n:00000001FF`;
    expect(parseIntelHex(text).start).toBe(0x10010);
  });
});

/** A simulated STK500v1 bootloader on a chip with a signature and flash memory. */
function fakeBoard(opts: { signature?: number[]; resetsBeforeAnswering?: number; corruptWriteAt?: number; flashBytes?: number } = {}) {
  const flash = new Uint8Array(opts.flashBytes ?? 32768).fill(0xff);
  const signature = opts.signature ?? [0x1e, 0x95, 0x0f];
  let inbuf: number[] = [];
  let out: number[] = [];
  let addr = 0;
  let resets = 0;
  let programmed = false;
  const log: string[] = [];
  const reply = (...b: number[]) => out.push(0x14, ...b, 0x10);
  const handle = () => {
    for (;;) {
      const c = inbuf[0];
      if (c === undefined) return;
      let len: number;
      if (c === 0x30 || c === 0x50 || c === 0x51 || c === 0x75) len = 2;
      else if (c === 0x55) len = 4;
      else if (c === 0x74) len = 5;
      else if (c === 0x64) {
        if (inbuf.length < 4) return;
        len = 4 + ((inbuf[1]! << 8) | inbuf[2]!) + 1;
      } else {
        inbuf.shift(); // noise
        continue;
      }
      if (inbuf.length < len) return;
      const cmd = inbuf.splice(0, len);
      if (cmd[cmd.length - 1] !== 0x20) { out.push(0x15); continue; }
      if (resets <= (opts.resetsBeforeAnswering ?? 0) - 1 && c === 0x30) continue; // not in the bootloader yet
      log.push(c.toString(16));
      if (c === 0x30 || c === 0x50 || c === 0x51) reply();
      else if (c === 0x75) reply(...signature);
      else if (c === 0x55) { addr = ((cmd[1]! | (cmd[2]! << 8)) * 2); reply(); }
      else if (c === 0x64) {
        const size = (cmd[1]! << 8) | cmd[2]!;
        const data = cmd.slice(4, 4 + size);
        if (opts.corruptWriteAt != null && addr === opts.corruptWriteAt) data[3] = (data[3]! ^ 0xff) & 0xff;
        flash.set(data, addr);
        programmed = true;
        reply();
      } else if (c === 0x74) {
        const size = (cmd[1]! << 8) | cmd[2]!;
        reply(...flash.subarray(addr, addr + size));
      }
    }
  };
  const transport: Transport = {
    async write(d) { inbuf.push(...d); handle(); },
    async read(n) {
      if (out.length < n) throw new Error("timeout");
      return Uint8Array.from(out.splice(0, n));
    },
    async flush() { out = []; },
    async resetIntoBootloader() { resets++; },
  };
  return { transport, flash, log, get programmed() { return programmed; }, get resets() { return resets; } };
}

const target = (() => { const t = flashTargetFor("ATmega328P"); if (!t || !isAvrTarget(t)) throw new Error("no target"); return t; })();
const program = Array.from({ length: 300 }, (_, i) => (i * 7 + 3) & 0xff);

describe("flash targets", () => {
  it("knows common bootloader chips by name and nothing else", () => {
    expect(flashTargetFor("ATmega328P")?.signature).toEqual([0x1e, 0x95, 0x0f]);
    expect(flashTargetFor("atmega168 ")?.name).toBe("ATmega168");
    expect(flashTargetFor("ATmega1284P")).toBeNull();
    expect(flashTargetFor("ESP8266")).toBeNull();
  });
  it("lets build.json name a protocol and defaults to none", () => {
    const base = { format: "meknovia.firmware/2", hardware: { name: "Uno", mcu: "ATmega328P" }, sourceDir: "firmware/main", toolchain: { kind: "none", reason: "x" } };
    expect(firmwareBuildConfigSchema.parse(base).flashing.protocol).toBeNull();
    expect(firmwareBuildConfigSchema.parse({ ...base, flashing: { method: "USB", steps: [], protocol: "stk500v1", baudRate: 115200 } }).flashing).toMatchObject({ protocol: "stk500v1", baudRate: 115200 });
    expect(firmwareBuildConfigSchema.safeParse({ ...base, flashing: { protocol: "made-up" } }).success).toBe(false);
  });
});

describe("STK500v1 upload", () => {
  it("writes the program, reads it back and reports progress", async () => {
    const board = fakeBoard();
    const seen: FlashProgress[] = [];
    await flashStk500(board.transport, parseIntelHex(toHex(program)), target, (p) => seen.push(p));
    expect([...board.flash.subarray(0, program.length)]).toEqual(program);
    expect(board.flash[program.length]).toBe(0xff);
    expect(seen.at(-1)).toMatchObject({ phase: "done", fraction: 1 });
    expect(seen.map((p) => p.phase)).toEqual(expect.arrayContaining(["sync", "identify", "write", "verify", "done"]));
  });

  it("resets again when the bootloader isn't listening yet", async () => {
    const board = fakeBoard({ resetsBeforeAnswering: 2 });
    await flashStk500(board.transport, parseIntelHex(toHex(program)), target);
    expect(board.resets).toBeGreaterThanOrEqual(2);
    expect([...board.flash.subarray(0, program.length)]).toEqual(program);
  });

  it("gives up with a useful message when nothing answers, and writes nothing", async () => {
    const board = fakeBoard({ resetsBeforeAnswering: 99 });
    await expect(flashStk500(board.transport, parseIntelHex(toHex(program)), target)).rejects.toMatchObject({ code: "NO_SYNC" });
    expect(board.programmed).toBe(false);
  }, 30_000);

  it("refuses to write to a different chip", async () => {
    const board = fakeBoard({ signature: [0x1e, 0x94, 0x06] });
    const err = await flashStk500(board.transport, parseIntelHex(toHex(program)), target).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(FlashError);
    expect((err as FlashError).code).toBe("WRONG_CHIP");
    expect(board.programmed).toBe(false);
  });

  it("refuses a program that would reach the bootloader, before touching the board", async () => {
    const board = fakeBoard();
    const big = Array.from({ length: 32768 - 400 }, () => 1);
    await expect(flashStk500(board.transport, parseIntelHex(toHex(big)), target)).rejects.toMatchObject({ code: "TOO_BIG" });
    expect(board.log).toEqual([]);
  });

  it("detects a write that didn't stick", async () => {
    const board = fakeBoard({ corruptWriteAt: 128 });
    await expect(flashStk500(board.transport, parseIntelHex(toHex(program)), target)).rejects.toMatchObject({ code: "VERIFY_FAILED" });
  });
});

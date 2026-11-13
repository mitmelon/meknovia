import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Rp2040Runner, loadUf2IntoFlash } from "../../src/client/features/simulation/rp2040-runner.js";
import { emulatorFor } from "../../src/shared/index.js";
// The assembler ships inside rp2040js but isn't a public export, so tests reach it by path.
import * as t from "../../node_modules/rp2040js/dist/esm/utils/assembler.js";

const bootrom = () => {
  const b = readFileSync("public/emulators/rp2040-bootrom-b1.bin");
  return new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};

/** Thumb machine code: print "Hi\n" on UART0, then toggle GPIO25 forever. */
function blinkProgram(): Uint8Array {
  const ops: number[] = [
    t.opcodeMOVS(0, 0xd0), t.opcodeLSLSimm(0, 0, 24), // r0 = SIO base 0xd0000000
    t.opcodeMOVS(1, 0x40), t.opcodeLSLSimm(1, 1, 24), t.opcodeMOVS(2, 0x14), t.opcodeLSLSimm(2, 2, 12), t.opcodeADDSreg(1, 1, 2), // r1 = IO_BANK0 0x40014000
    t.opcodeMOVS(2, 5), t.opcodeMOVS(3, 0xcc), t.opcodeSTRreg(2, 1, 3), // GPIO25_CTRL.FUNCSEL = SIO
    t.opcodeMOVS(4, 1), t.opcodeLSLSimm(4, 4, 25), // r4 = 1 << 25
    t.opcodeSTR(4, 0, 0x24), // GPIO_OE_SET
    // UART0 at 0x40034000: enable (UARTEN | TXE), then send 'H', 'i', '\n'
    t.opcodeMOVS(5, 0x40), t.opcodeLSLSimm(5, 5, 24), t.opcodeMOVS(6, 0x34), t.opcodeLSLSimm(6, 6, 12), t.opcodeADDSreg(5, 5, 6),
    t.opcodeMOVS(6, 0x30), t.opcodeMOVS(7, 1), t.opcodeLSLSimm(7, 7, 8), t.opcodeADDS2(7, 1), t.opcodeSTRreg(7, 5, 6),
    t.opcodeMOVS(7, 0x48), t.opcodeSTR(7, 5, 0),
    t.opcodeMOVS(7, 0x69), t.opcodeSTR(7, 5, 0),
    t.opcodeMOVS(7, 0x0a), t.opcodeSTR(7, 5, 0),
    t.opcodeSTR(4, 0, 0x1c), // loop: GPIO_OUT_XOR
    t.opcodeBT2(-6), // back to the STR (offset is in bytes from PC+4)
  ];
  const code = new Uint8Array(ops.length * 2);
  ops.forEach((o, i) => new DataView(code.buffer).setUint16(i * 2, o, true));
  return code;
}
function uf2Of(code: Uint8Array, family = 0xe48bff56): Uint8Array {
  const out = new Uint8Array(512);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x0a324655, true); v.setUint32(4, 0x9e5d5157, true); v.setUint32(8, 0x2000, true);
  v.setUint32(12, 0x10000000, true); v.setUint32(16, code.length, true); v.setUint32(20, 0, true); v.setUint32(24, 1, true); v.setUint32(28, family, true);
  out.set(code, 32);
  v.setUint32(508, 0x0ab16f30, true);
  return out;
}

describe("RP2040 emulator", () => {
  it("runs real Thumb code: UART text out and GPIO25 toggling", () => {
    const lines: string[] = [];
    let last: Record<string, string> = {};
    const r = new Rp2040Runner(uf2Of(blinkProgram()), bootrom(), { onPins: (p) => (last = p), onSerial: (l) => lines.push(l) });
    r.advance(0.0005);
    expect(lines).toEqual(["Hi"]);
    expect(r.toggles.GP25).toBeGreaterThan(100);
    expect(["high", "low"]).toContain(last.GP25);
    expect(r.seconds).toBeCloseTo(0.0005, 4);
    expect(r.pinNames).toContain("GP25");
  });
  it("rejects a damaged UF2 and one that writes outside the flash", () => {
    const flash = new Uint8Array(2 * 1024 * 1024);
    expect(() => loadUf2IntoFlash(new Uint8Array(100), flash)).toThrow();
    const wild = uf2Of(new Uint8Array(4));
    new DataView(wild.buffer).setUint32(12, 0x20000000, true);
    expect(() => loadUf2IntoFlash(wild, flash)).toThrow(/outside/);
  });
  it("is chosen for an RP2040 UF2 and not for other files or chips", () => {
    expect(emulatorFor("RP2040", "main.ino.uf2")?.engine).toBe("rp2040js");
    expect(emulatorFor("RP2040", "main.ino.hex")).toBeNull();
    expect(emulatorFor("ATmega328P", "main.ino.hex")?.engine).toBe("avr8js");
  });
});

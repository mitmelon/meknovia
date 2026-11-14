import { describe, expect, it } from "vitest";
import { Z80 } from "../../src/client/features/simulation/z80-core.js";
import { Z80Runner } from "../../src/client/features/simulation/z80-runner.js";
import { compileFirmware, toolchainUnavailable } from "../../src/server/modules/firmware/compiler.js";
import { emulatorFor } from "../../src/shared/index.js";

const FC = 1, FN = 2, FPV = 4, FH = 0x10, FZ = 0x40, FS = 0x80;
function machine(code: number[]) {
  const mem = new Uint8Array(0x10000);
  mem.set(code, 0);
  const out: [number, number][] = [];
  const cpu = new Z80({ read: (a) => mem[a]!, write: (a, v) => { mem[a] = v; }, input: () => 0x5a, output: (p, v) => out.push([p & 0xff, v]) });
  cpu.reset();
  cpu.sp = 0xfff0;
  return { cpu, mem, out, run: (n: number) => { for (let i = 0; i < n; i++) cpu.step(); return cpu; } };
}

describe("Z80 core", () => {
  it("ADD/ADC/SUB/SBC/CP flags match plain arithmetic for every input (exhaustive)", () => {
    const m = machine([]);
    const bad: string[] = [];
    for (let a = 0; a < 256; a++) for (let b = 0; b < 256; b++) for (const c of [0, 1]) {
      for (const [op, sub, useC] of [[0x88, false, true], [0x98, true, true], [0x80, false, false], [0x90, true, false]] as const) {
        m.mem.set([0x3e, a, 0x06, b, c ? 0x37 : 0xb7, op], 0); // LD A,a; LD B,b; SCF/OR A; op B
        m.cpu.pc = 0; m.run(4);
        const cin = useC ? c : 0;
        const r = sub ? a - b - cin : a + b + cin;
        const f = m.cpu.f;
        const exp8 = r & 0xff;
        const ov = sub ? ((a ^ b) & (a ^ r) & 0x80) !== 0 : (~(a ^ b) & (a ^ r) & 0x80) !== 0;
        const half = sub ? (a & 0x0f) - (b & 0x0f) - cin < 0 : (a & 0x0f) + (b & 0x0f) + cin > 0x0f;
        if (m.cpu.a !== exp8 || !!(f & FC) !== (sub ? r < 0 : r > 0xff) || !!(f & FZ) !== (exp8 === 0) || !!(f & FS) !== !!(exp8 & 0x80) || !!(f & FPV) !== ov || !!(f & FH) !== half || !!(f & FN) !== sub)
          bad.push(`${op.toString(16)} ${a},${b},${c}`);
      }
    }
    expect(bad.slice(0, 5)).toEqual([]);
  });
  it("DAA turns binary sums of BCD digits into BCD", () => {
    for (const [a, b, want] of [[0x15, 0x27, 0x42], [0x99, 0x01, 0x00], [0x09, 0x09, 0x18], [0x50, 0x50, 0x00]] as const) {
      const m = machine([0x3e, a, 0xc6, b, 0x27]).run(3); // LD A,a; ADD A,b; DAA
      expect(m.a, `${a.toString(16)}+${b.toString(16)}`).toBe(want);
    }
    const s = machine([0x3e, 0x42, 0xd6, 0x15, 0x27]).run(3); // 42 - 15 = 27 in BCD
    expect(s.a).toBe(0x27);
  });
  it("IX/IY with displacement, IXH/IXL, LDIR, DJNZ, CALL/RET, PUSH/POP", () => {
    const m = machine([
      0xdd, 0x21, 0x00, 0x90, // LD IX,$9000
      0xdd, 0x36, 0x05, 0x77, // LD (IX+5),$77
      0xdd, 0x7e, 0x05,       // LD A,(IX+5)
      0xdd, 0x26, 0x12,       // LD IXH,$12
      0x21, 0x00, 0x91, 0x11, 0x00, 0x92, 0x01, 0x03, 0x00, 0xed, 0xb0, // LDIR 3 bytes $9100 -> $9200
      0x06, 0x05, 0x10, 0xfe, // LD B,5; DJNZ $
      0xcd, 0x00, 0x05,       // CALL $0500
      0xc5, 0xd1,             // PUSH BC; POP DE
    ]);
    m.mem.set([0x0e, 0x99, 0xc9], 0x0500); // LD C,$99; RET
    m.mem.set([1, 2, 3], 0x9100);
    m.run(21); // 7 loads, LDIR x3, LD B, DJNZ x5, CALL, LD C, RET, PUSH, POP
    expect(m.mem[0x9005]).toBe(0x77);
    expect(m.cpu.a).toBe(0x77);
    expect(m.cpu.ix).toBe(0x1200);
    expect([...m.mem.subarray(0x9200, 0x9203)]).toEqual([1, 2, 3]);
    expect(m.cpu.b).toBe(0);
    expect(m.cpu.de).toBe(0x0099);
    expect(m.cpu.sp).toBe(0xfff0);
  });
  it("CB bit operations, including (IX+d)", () => {
    const m = machine([0x3e, 0x81, 0xcb, 0x07, 0xcb, 0x47, 0xcb, 0xff, 0xdd, 0x21, 0x00, 0x90, 0xdd, 0xcb, 0x02, 0xc6]);
    m.run(1); m.run(1);
    expect([m.cpu.a, m.cpu.f & FC]).toEqual([0x03, 1]); // RLC A
    m.run(1);
    expect(m.cpu.f & FZ).toBe(0); // BIT 0,A: bit is 1
    m.run(1);
    expect(m.cpu.a).toBe(0x83); // SET 7,A
    m.run(2);
    expect(m.mem[0x9002]).toBe(0x01); // SET 0,(IX+2)
  });
  it("I/O ports and an IM 1 interrupt", () => {
    const m = machine([0xed, 0x56, 0xfb, 0x3e, 0x41, 0xd3, 0x81, 0xdb, 0x80, 0x76]); // IM 1; EI; LD A,'A'; OUT ($81),A; IN A,($80); HALT
    m.mem.set([0x3e, 0x01, 0xc9], 0x38); // ISR: LD A,1; RET
    m.run(6);
    expect(m.out).toEqual([[0x81, 0x41]]);
    expect(m.cpu.a).toBe(0x5a);
    expect(m.cpu.halted).toBe(true);
    m.cpu.irq();
    m.run(2);
    expect(m.cpu.a).toBe(1);
    expect(m.cpu.halted).toBe(false);
  });
  it("is chosen for Z80 builds, and says what it models", () => {
    expect(emulatorFor("Z80", "rom.ihx")?.engine).toBe("z80");
    expect(emulatorFor("Z84C0020", "rom.bin")?.engine).toBe("z80");
    expect(emulatorFor("Z80", "rom.ihx")?.note).toMatch(/RC2014/);
  });
});

const SOURCE = `#include <stdio.h>
__sfr __at 0x80 acia_status;
__sfr __at 0x81 acia_data;
__sfr __at 0x00 leds;
int putchar(int c) { while (!(acia_status & 0x02)); acia_data = c; return c; }
unsigned long fact(unsigned char n) { return n < 2 ? 1 : n * fact(n - 1); }
int counter = 1234;
void main(void) {
  unsigned char i;
  long sum = 0;
  for (i = 1; i <= 100; i++) sum += i;
  printf("sum=%ld\\n", sum);
  printf("fact10=%lu\\n", fact(10));
  printf("counter=%d\\n", counter);
  printf("div=%d,%d\\n", 1000 / 7, -1000 % 7);
  for (;;) { leds = 0x01; leds = 0x00; }
}
`;

describe("Z80 runner on real compiler output", () => {
  it("runs a C program compiled by SDCC: printf over the ACIA, globals, recursion, port output", async () => {
    if (await toolchainUnavailable("native")) return; // no Docker image on this machine
    const r = await compileFirmware({
      toolchain: { kind: "native", commands: [["sdcc", "-mz80", "--code-loc", "0x0200", "--data-loc", "0x8000", "main.c"]], artifacts: ["main.ihx"] },
      files: { "main.c": SOURCE },
      sourceName: "main",
    });
    expect(r.ok, r.log).toBe(true);
    const lines: string[] = [];
    const runner = new Z80Runner(new Uint8Array(r.artifact!.data), "hex", null, { onPins: () => undefined, onSerial: (l) => lines.push(l) });
    runner.advance(0.5);
    expect(runner.cpu.stuck).toBeNull();
    expect(lines.slice(0, 4)).toEqual(["sum=5050", "fact10=3628800", "counter=1234", "div=142,-6"]);
    expect(runner.toggles["OUT0"]).toBeGreaterThan(100);
  }, 180_000);
});

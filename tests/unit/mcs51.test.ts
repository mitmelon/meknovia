import { describe, expect, it } from "vitest";
import { Mcs51 } from "../../src/client/features/simulation/mcs51-core.js";
import { Mcs51Runner } from "../../src/client/features/simulation/mcs51-runner.js";
import { compileFirmware, toolchainUnavailable } from "../../src/server/modules/firmware/compiler.js";
import { emulatorFor } from "../../src/shared/index.js";

/** Load raw machine code at `at` and run `steps` instructions. */
function run(code: number[], steps: number, at = 0, hooks = {}) {
  const cpu = new Mcs51(hooks);
  cpu.code.set(code, at);
  for (let i = 0; i < steps; i++) cpu.step();
  return cpu;
}
const PSW = 0x50; // index into sfr[]
const flags = (cpu: Mcs51) => ({ cy: cpu.sfr[PSW]! >> 7 & 1, ac: cpu.sfr[PSW]! >> 6 & 1, ov: cpu.sfr[PSW]! >> 2 & 1 });

describe("8051 core: arithmetic and flags", () => {
  it("ADD sets carry, auxiliary carry and overflow the way the manual says", () => {
    const c = run([0x74, 0x7f, 0x24, 0x01], 2); // 0x7F + 1
    expect(c.accumulator).toBe(0x80);
    expect(flags(c)).toEqual({ cy: 0, ac: 1, ov: 1 });
    const d = run([0x74, 0xff, 0x24, 0x01], 2); // 0xFF + 1
    expect(d.accumulator).toBe(0);
    expect(flags(d)).toEqual({ cy: 1, ac: 1, ov: 0 });
  });
  it("ADDC adds the carry in, SUBB borrows", () => {
    expect(run([0xd3, 0x74, 0x10, 0x34, 0x01], 3).accumulator).toBe(0x12); // SETB C; ADDC A,#1 with A=0x10
    const s = run([0xc3, 0x74, 0x80, 0x94, 0x01], 3); // 0x80 - 1
    expect(s.accumulator).toBe(0x7f);
    expect(flags(s)).toMatchObject({ cy: 0, ov: 1 });
    const b = run([0xc3, 0x74, 0x00, 0x94, 0x01], 3); // 0 - 1 borrows
    expect(b.accumulator).toBe(0xff);
    expect(flags(b).cy).toBe(1);
  });
  it("MUL AB, DIV AB and DA A", () => {
    const m = run([0x74, 0x50, 0x75, 0xf0, 0x10, 0xa4], 3);
    expect([m.accumulator, m.sfr[0x70]]).toEqual([0x00, 0x05]);
    expect(flags(m).ov).toBe(1);
    const d = run([0x74, 251, 0x75, 0xf0, 18, 0x84], 3);
    expect([d.accumulator, d.sfr[0x70]]).toEqual([13, 17]);
    const z = run([0x74, 5, 0x75, 0xf0, 0, 0x84], 3);
    expect(flags(z).ov).toBe(1); // divide by zero
    expect(run([0x74, 0x38, 0x24, 0x45, 0xd4], 3).accumulator).toBe(0x83); // BCD 38 + 45
    const carry = run([0x74, 0x99, 0x24, 0x01, 0xd4], 3); // BCD 99 + 01 = 100
    expect([carry.accumulator, flags(carry).cy]).toEqual([0x00, 1]);
  });
  it("the parity flag follows the accumulator", () => {
    expect(run([0x74, 0x07, 0x85, 0xd0, 0x30], 2).iram[0x30]! & 1).toBe(1); // 3 ones: odd
    expect(run([0x74, 0x03, 0x85, 0xd0, 0x30], 2).iram[0x30]! & 1).toBe(0);
  });
});

describe("8051 core: control flow and memory", () => {
  it("DJNZ loops, CJNE sets carry, LCALL/RET balance the stack", () => {
    expect(run([0x78, 5, 0x74, 0, 0x04, 0xd8, 0xfd], 13).accumulator).toBe(5);
    expect(flags(run([0x74, 5, 0xb4, 9, 0], 2)).cy).toBe(1);
    expect(flags(run([0x74, 9, 0xb4, 5, 0], 2)).cy).toBe(0);
    const c = run([0x12, 0x00, 0x06, 0x80, 0xfe, 0x00, 0x74, 0x42, 0x22], 3);
    expect([c.accumulator, c.pc, c.sfr[0x01]]).toEqual([0x42, 3, 7]);
  });
  it("AJMP, MOVC, register banks, indirect RAM, XCH/XCHD", () => {
    expect(run([0x01, 0x10], 1).pc).toBe(0x10);
    const bank = run([0xd2, 0xd3, 0x78, 0x55], 2); // SETB PSW.3 then MOV R0,#55h writes bank 1
    expect(bank.iram[8]).toBe(0x55);
    const ind = run([0x78, 0x40, 0x76, 0x99, 0xe6], 3); // MOV R0,#40h; MOV @R0,#99h; MOV A,@R0
    expect(ind.accumulator).toBe(0x99);
    const x = run([0x78, 0x40, 0x76, 0x3c, 0x74, 0xa5, 0xd6], 4); // XCHD A,@R0: low nibbles swap
    expect([x.accumulator, x.iram[0x40]]).toEqual([0xac, 0x35]);
  });
  it("MOVC reads the table at A + DPTR", () => {
    const c = run([0x90, 0x00, 0x08, 0x74, 0x02, 0x93, 0x00, 0x00, 0xaa, 0xbb, 0xcc], 3);
    expect(c.accumulator).toBe(0xcc);
  });
  it("PUSH/POP and direct-to-direct MOV", () => {
    const c = run([0x75, 0x30, 0x77, 0xc0, 0x30, 0xd0, 0x31, 0x85, 0x31, 0x32], 4);
    expect([c.iram[0x31], c.iram[0x32], c.sfr[0x01]]).toEqual([0x77, 0x77, 7]);
  });
  it("stops on the reserved opcode instead of guessing", () => {
    const c = run([0xa5], 1);
    expect(c.halted).toBe(true);
  });
});

describe("8051 core: ports, timers, serial, interrupts", () => {
  it("reports port writes, including bit operations", () => {
    const seen: [number, number][] = [];
    run([0x75, 0x90, 0x0f, 0xc2, 0x90], 2, 0, { onPort: (p: number, v: number) => seen.push([p, v]) });
    expect(seen).toEqual([[1, 0x0f], [1, 0x0e]]);
  });
  it("Timer 0 (mode 1) sets TF0 exactly when it rolls over", () => {
    const code = [0x75, 0x89, 0x01, 0x75, 0x8c, 0xff, 0x75, 0x8a, 0xf0, 0xd2, 0x8c, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
    const cpu = new Mcs51();
    cpu.code.set(code);
    for (let i = 0; i < 4; i++) cpu.step(); // set up and start
    const started = cpu.cycles;
    while (!(cpu.sfr[0x08]! & 0x20) && cpu.cycles < started + 100) cpu.step();
    expect(cpu.cycles - started).toBeGreaterThanOrEqual(16);
    expect(cpu.cycles - started).toBeLessThanOrEqual(17);
  });
  it("takes a timer interrupt, runs the handler and returns with the stack balanced", () => {
    const cpu = new Mcs51();
    cpu.code.set([0x02, 0x00, 0x30], 0x0000); // reset: LJMP main
    cpu.code.set([0x74, 0x99, 0x32], 0x000b); // Timer 0 vector: MOV A,#99h; RETI
    cpu.code.set([0x75, 0x89, 0x02, 0x75, 0x8c, 0xf0, 0x75, 0x8a, 0xf0, 0x75, 0xa8, 0x82, 0xd2, 0x8c, 0x80, 0xfe], 0x0030);
    for (let i = 0; i < 200 && cpu.accumulator !== 0x99; i++) cpu.step();
    expect(cpu.accumulator).toBe(0x99);
    for (let i = 0; i < 5; i++) cpu.step(); // RETI back into the idle loop
    expect(cpu.sfr[0x01]).toBe(7);
    expect(cpu.sfr[0x08]! & 0x20).toBe(0); // TF0 cleared by the vector
  });
  it("sends SBUF bytes and sets TI after a frame at the Timer 1 baud rate", () => {
    const bytes: number[] = [];
    const cpu = new Mcs51({ onSerialByte: (b: number) => bytes.push(b) });
    cpu.code.set([0x75, 0x89, 0x20, 0x75, 0x8d, 0xfd, 0x75, 0x98, 0x50, 0xd2, 0x8e, 0x75, 0x99, 0x41, 0x30, 0x99, 0xfd, 0xc2, 0x99, 0x75, 0x99, 0x42, 0x30, 0x99, 0xfd, 0x80, 0xfe]);
    const before = () => cpu.cycles;
    let start = 0;
    for (let i = 0; i < 2000 && bytes.length < 2; i++) {
      cpu.step();
      if (bytes.length === 1 && !start) start = before();
    }
    expect(bytes).toEqual([0x41, 0x42]);
    // 9600 baud at 11.0592 MHz: a 10-bit frame is 960 machine cycles.
    expect(cpu.cycles - start).toBeGreaterThanOrEqual(950);
    expect(cpu.cycles - start).toBeLessThanOrEqual(975);
  });
});

describe("8051 runner and emulator choice", () => {
  it("paces by the crystal: 11.0592 MHz is 921,600 machine cycles per second", () => {
    expect(() => new Mcs51Runner("not a hex file", 11_059_200, { onPins: () => undefined, onSerial: () => undefined })).toThrow(/Intel HEX/);
    expect(() => new Mcs51Runner(":0300000075900FFF\n:00000001FF", 11_059_200, { onPins: () => undefined, onSerial: () => undefined })).toThrow(/checksum/);
    const ok = ":0300000075900FE9\n:00000001FF"; // MOV P1,#0F
    const r = new Mcs51Runner(ok, 11_059_200, { onPins: () => undefined, onSerial: () => undefined });
    r.advance(0.001);
    expect(r.seconds).toBeCloseTo(0.001, 3);
    expect(r.toggles["P1.4"]).toBe(1);
  });
  it("is chosen for 8051-family chips with a hex file", () => {
    expect(emulatorFor("AT89S52", "main.ihx")?.engine).toBe("mcs51");
    expect(emulatorFor("AT89C51", "main.hex")?.engine).toBe("mcs51");
    expect(emulatorFor("P89V51RD2", "main.ihx")?.engine).toBe("mcs51");
    expect(emulatorFor("8052", "main.ihx")?.engine).toBe("mcs51");
    expect(emulatorFor("AT89S52", "main.bin")).toBeNull();
  });
});

describe("8051 core against code a real compiler wrote", () => {
  it("runs sdcc output: 8/16/32-bit math, library routines and the UART", async () => {
    if (await toolchainUnavailable("native")) return;
    const source = `#include <8051.h>
static void putc(char c) { SBUF = c; while (!TI) {} TI = 0; }
static void puts(const char *s) { while (*s) putc(*s++); }
static void putn(unsigned long v) { char b[11]; char i = 10; b[10] = 0; if (!v) { putc('0'); return; } while (v) { b[--i] = '0' + (char)(v % 10); v /= 10; } puts(&b[i]); }
void main(void) {
  volatile unsigned char a = 200, b = 100;
  volatile unsigned int x = 1234, y = 7;
  volatile unsigned long big = 100000UL, k = 3;
  volatile signed char s = -5;
  TMOD = 0x20; TH1 = 0xFD; SCON = 0x50; TR1 = 1; TI = 0;
  P1 = 0xA5;
  puts("sum="); putn((unsigned int)a + b); putc('\\n');
  puts("div="); putn(x / y); putc(','); putn(x % y); putc('\\n');
  puts("mul="); putn(big * k); putc('\\n');
  puts("big="); putn(big / 7UL); putc('\\n');
  puts("neg="); putn((unsigned char)(s * 3)); putc('\\n');
  puts("done\\n");
  P1_0 = 0;
  while (1) { P3_7 = !P3_7; }
}
`;
    const r = await compileFirmware({
      toolchain: { kind: "native", commands: [["sdcc", "-mmcs51", "main.c"], ["packihx", "main.ihx"]], artifacts: ["main.ihx"] },
      files: { "main.c": source },
      sourceName: "main",
    });
    expect(r.ok, r.log).toBe(true);
    const lines: string[] = [];
    const runner = new Mcs51Runner(r.artifact!.data.toString("utf8"), 11_059_200, { onPins: () => undefined, onSerial: (l) => lines.push(l) });
    runner.advance(1.5);
    expect(lines.slice(0, 6)).toEqual(["sum=300", "div=176,2", "mul=300000", "big=14285", "neg=241", "done"]);
    expect(runner.cpu.port(1)).toBe(0xa4); // P1 = 0xA5 then P1.0 cleared
    expect(runner.toggles["P3.7"]).toBeGreaterThan(100);
    expect(runner.cpu.halted).toBe(false);
  }, 300_000);
});

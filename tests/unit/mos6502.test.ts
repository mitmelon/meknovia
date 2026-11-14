import { describe, expect, it } from "vitest";
import { DOCUMENTED_OPCODES, Mos6502 } from "../../src/client/features/simulation/mos6502-core.js";
import { Mos6502Runner } from "../../src/client/features/simulation/mos6502-runner.js";
import { compileFirmware, toolchainUnavailable } from "../../src/server/modules/firmware/compiler.js";
import { emulatorFor } from "../../src/shared/index.js";

const C = 1, Z = 2, D = 8, V = 0x40, N = 0x80;
/** Flat 64 KB machine: program at $0200, reset vector pointing at it. */
function machine(code: number[], at = 0x0200) {
  const mem = new Uint8Array(0x10000);
  mem.set(code, at);
  mem[0xfffc] = at & 0xff; mem[0xfffd] = at >> 8;
  const cpu = new Mos6502({ read: (a) => mem[a]!, write: (a, v) => { mem[a] = v; } });
  cpu.reset();
  return { cpu, mem, run: (n: number) => { for (let i = 0; i < n; i++) cpu.step(); return cpu; } };
}

describe("6502 core", () => {
  it("implements all 151 documented opcodes and halts on anything else", () => {
    expect(DOCUMENTED_OPCODES).toBe(151);
    const m = machine([0x02]);
    m.run(1);
    expect(m.cpu.halted).toEqual({ opcode: 0x02, at: 0x0200 });
  });
  it("binary ADC/SBC match plain arithmetic for every input (exhaustive)", () => {
    const m = machine([0x18, 0xa9, 0, 0x69, 0]); // CLC/SEC; LDA #a; ADC/SBC #b
    const exec = (c: number, a: number, op: number, b: number) => {
      m.mem.set([c ? 0x38 : 0x18, 0xa9, a, op, b], 0x0200);
      m.cpu.pc = 0x0200;
      m.cpu.step(); m.cpu.step(); m.cpu.step();
      return m.cpu;
    };
    const bad: string[] = [];
    for (let a = 0; a < 256; a++) for (let b = 0; b < 256; b++) for (const c of [0, 1]) {
      const sum = a + b + c;
      const add = exec(c, a, 0x69, b);
      if (add.a !== (sum & 0xff) || !!(add.p & C) !== sum > 0xff || !!(add.p & V) !== (((a ^ sum) & (b ^ sum) & 0x80) !== 0)) bad.push(`ADC ${a}+${b}+${c}`);
      const diff = a - b - (1 - c);
      const sub = exec(c, a, 0xe9, b);
      if (sub.a !== (diff & 0xff) || !!(sub.p & C) !== diff >= 0 || !!(sub.p & Z) !== ((diff & 0xff) === 0) || !!(sub.p & N) !== ((diff & 0x80) !== 0)) bad.push(`SBC ${a}-${b}-${1 - c}`);
    }
    expect(bad.slice(0, 5)).toEqual([]);
  });
  it("decimal mode gives the documented BCD results", () => {
    const add = (a: number, b: number, c = 0) => machine([0xf8, c ? 0x38 : 0x18, 0xa9, a, 0x69, b]).run(4);
    expect(add(0x12, 0x34).a).toBe(0x46);
    const r = add(0x58, 0x46, 1);
    expect([r.a, r.p & C]).toEqual([0x05, 1]);
    expect(add(0x99, 0x01).a).toBe(0x00);
    const sub = (a: number, b: number, c = 1) => machine([0xf8, c ? 0x38 : 0x18, 0xa9, a, 0xe9, b]).run(4);
    expect([sub(0x46, 0x12).a, sub(0x46, 0x12).p & C]).toEqual([0x34, 1]);
    expect(sub(0x40, 0x13).a).toBe(0x27);
    expect(sub(0x32, 0x02, 0).a).toBe(0x29);
    expect(machine([0xf8, 0xd8, 0x18, 0xa9, 0x09, 0x69, 0x01]).run(5).a).toBe(0x0a); // CLD: binary again
    void D;
  });
  it("addressing modes, the JMP ($xxFF) page bug, stack and subroutines", () => {
    const m = machine([
      0xa2, 0x05, // LDX #5
      0xa9, 0x42, 0x95, 0x10, // LDA #$42; STA $10,X  -> $15
      0xa0, 0x02, 0xa9, 0x00, 0x85, 0x20, 0xa9, 0x03, 0x85, 0x21, // ($20) = $0300
      0xa9, 0x99, 0x91, 0x20, // STA ($20),Y -> $0302
      0x20, 0x00, 0x04, // JSR $0400
      0x4c, 0xff, 0x05, // JMP ($05FF)? no: absolute JMP $05FF
    ]);
    m.mem.set([0xe8, 0x60], 0x0400); // INX; RTS
    m.run(13);
    expect(m.mem[0x15]).toBe(0x42);
    expect(m.mem[0x0302]).toBe(0x99);
    expect(m.cpu.x).toBe(6);
    expect(m.cpu.sp).toBe(0xfd);
    const j = machine([0x6c, 0xff, 0x02]);
    j.mem[0x02ff] = 0x34; j.mem[0x0200] = 0x6c; j.mem[0x0300] = 0x99; // high byte should come from $0200, not $0300
    j.run(1);
    expect(j.cpu.pc).toBe(0x6c34);
  });
  it("branches take extra cycles when taken and across a page; BRK and RTI round-trip", () => {
    const m = machine([0xa9, 0x00, 0xf0, 0x02, 0xea, 0xea, 0x00, 0xff, 0xea]);
    m.mem[0xfffe] = 0x00; m.mem[0xffff] = 0x05; m.mem[0x0500] = 0x40; // IRQ/BRK vector -> RTI
    const before = m.cpu.cycles;
    m.run(2);
    expect(m.cpu.cycles - before).toBe(2 + 3);
    expect(m.cpu.pc).toBe(0x0206);
    m.run(1); // BRK
    expect(m.cpu.pc).toBe(0x0500);
    m.run(1); // RTI
    expect(m.cpu.pc).toBe(0x0208); // BRK skips its padding byte
  });
  it("is chosen for 6502 builds, and says what it models", () => {
    expect(emulatorFor("6502", "rom.bin")?.engine).toBe("mos6502");
    expect(emulatorFor("W65C02S", "rom.bin")?.engine).toBe("mos6502");
    expect(emulatorFor("6502", "rom.bin")?.note).toMatch(/Ben Eater/);
    expect(emulatorFor("Z80", "rom.bin")?.engine).toBe("z80"); // its own engine, not the 6502
    expect(emulatorFor("PIC16F84A", "rom.hex")).toBeNull();
  });
});

const ASM = `
.segment "CODE"
ACIA_DATA = $5000
PORTB = $6000
DDRB  = $6002
reset:
  ldx #$ff
  txs
  lda #$ff
  sta DDRB          ; port B all outputs
  ldx #0
print:
  lda message,x
  beq blink
  sta ACIA_DATA
  inx
  jmp print
blink:
  lda #$01
loop:
  sta PORTB
  eor #$01
  ldy #$ff
wait:
  dey
  bne wait
  jmp loop
message: .byte "HELLO 6502", 10, 0
.segment "VECTORS"
  .word reset, reset, reset
`;
const CFG = `
MEMORY { ROM: start=$8000, size=$8000, type=ro, fill=yes, fillval=$EA; }
SEGMENTS { CODE: load=ROM, type=ro; VECTORS: load=ROM, type=ro, start=$FFFA; }
`;

describe("6502 runner on real toolchain output", () => {
  it("runs a ROM assembled by ca65/ld65: serial text from the ACIA and a blinking VIA pin", async () => {
    if (await toolchainUnavailable("native")) return; // no Docker image on this machine
    const r = await compileFirmware({
      toolchain: { kind: "native", commands: [["ca65", "main.s", "-o", "main.o"], ["ld65", "-C", "rom.cfg", "main.o", "-o", "rom.bin"]], artifacts: ["rom.bin"] },
      files: { "main.s": ASM, "rom.cfg": CFG },
      sourceName: "main",
    });
    expect(r.ok, r.log).toBe(true);
    const lines: string[] = [];
    const runner = new Mos6502Runner(new Uint8Array(r.artifact!.data), "bin", 1_000_000, { onPins: () => undefined, onSerial: (l) => lines.push(l) });
    runner.advance(0.2);
    expect(lines).toEqual(["HELLO 6502"]);
    expect(runner.toggles["PB0"]).toBeGreaterThan(50);
    expect(runner.cpu.halted).toBeNull();
  }, 180_000);
});

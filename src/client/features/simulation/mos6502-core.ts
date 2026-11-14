/**
 * MOS 6502 (NMOS) CPU core: all 151 documented opcodes, decimal mode,
 * cycle counts with page-crossing penalties, IRQ/NMI/BRK/RTI. Undocumented
 * opcodes halt the CPU (reported, not guessed). Memory and I/O come from a bus,
 * so the machine around the CPU is defined by the runner.
 */
export interface Bus6502 {
  read(addr: number): number;
  write(addr: number, value: number): void;
}

type Mode = "imp" | "acc" | "imm" | "zp" | "zpx" | "zpy" | "abs" | "abx" | "aby" | "ind" | "izx" | "izy" | "rel";
const C = 0x01, Z = 0x02, I = 0x04, D = 0x08, B = 0x10, U = 0x20, V = 0x40, N = 0x80;

// [mnemonic, mode, cycles, +1 on page cross]
const OPS: Record<number, [string, Mode, number, boolean?]> = {};
const def = (m: string, list: [number, Mode, number, boolean?][]) => list.forEach(([op, mode, cyc, px]) => (OPS[op] = [m, mode, cyc, px]));
def("ADC", [[0x69, "imm", 2], [0x65, "zp", 3], [0x75, "zpx", 4], [0x6d, "abs", 4], [0x7d, "abx", 4, true], [0x79, "aby", 4, true], [0x61, "izx", 6], [0x71, "izy", 5, true]]);
def("AND", [[0x29, "imm", 2], [0x25, "zp", 3], [0x35, "zpx", 4], [0x2d, "abs", 4], [0x3d, "abx", 4, true], [0x39, "aby", 4, true], [0x21, "izx", 6], [0x31, "izy", 5, true]]);
def("ASL", [[0x0a, "acc", 2], [0x06, "zp", 5], [0x16, "zpx", 6], [0x0e, "abs", 6], [0x1e, "abx", 7]]);
def("BCC", [[0x90, "rel", 2]]); def("BCS", [[0xb0, "rel", 2]]); def("BEQ", [[0xf0, "rel", 2]]); def("BMI", [[0x30, "rel", 2]]);
def("BNE", [[0xd0, "rel", 2]]); def("BPL", [[0x10, "rel", 2]]); def("BVC", [[0x50, "rel", 2]]); def("BVS", [[0x70, "rel", 2]]);
def("BIT", [[0x24, "zp", 3], [0x2c, "abs", 4]]);
def("BRK", [[0x00, "imp", 7]]);
def("CLC", [[0x18, "imp", 2]]); def("CLD", [[0xd8, "imp", 2]]); def("CLI", [[0x58, "imp", 2]]); def("CLV", [[0xb8, "imp", 2]]);
def("CMP", [[0xc9, "imm", 2], [0xc5, "zp", 3], [0xd5, "zpx", 4], [0xcd, "abs", 4], [0xdd, "abx", 4, true], [0xd9, "aby", 4, true], [0xc1, "izx", 6], [0xd1, "izy", 5, true]]);
def("CPX", [[0xe0, "imm", 2], [0xe4, "zp", 3], [0xec, "abs", 4]]);
def("CPY", [[0xc0, "imm", 2], [0xc4, "zp", 3], [0xcc, "abs", 4]]);
def("DEC", [[0xc6, "zp", 5], [0xd6, "zpx", 6], [0xce, "abs", 6], [0xde, "abx", 7]]);
def("DEX", [[0xca, "imp", 2]]); def("DEY", [[0x88, "imp", 2]]);
def("EOR", [[0x49, "imm", 2], [0x45, "zp", 3], [0x55, "zpx", 4], [0x4d, "abs", 4], [0x5d, "abx", 4, true], [0x59, "aby", 4, true], [0x41, "izx", 6], [0x51, "izy", 5, true]]);
def("INC", [[0xe6, "zp", 5], [0xf6, "zpx", 6], [0xee, "abs", 6], [0xfe, "abx", 7]]);
def("INX", [[0xe8, "imp", 2]]); def("INY", [[0xc8, "imp", 2]]);
def("JMP", [[0x4c, "abs", 3], [0x6c, "ind", 5]]);
def("JSR", [[0x20, "abs", 6]]);
def("LDA", [[0xa9, "imm", 2], [0xa5, "zp", 3], [0xb5, "zpx", 4], [0xad, "abs", 4], [0xbd, "abx", 4, true], [0xb9, "aby", 4, true], [0xa1, "izx", 6], [0xb1, "izy", 5, true]]);
def("LDX", [[0xa2, "imm", 2], [0xa6, "zp", 3], [0xb6, "zpy", 4], [0xae, "abs", 4], [0xbe, "aby", 4, true]]);
def("LDY", [[0xa0, "imm", 2], [0xa4, "zp", 3], [0xb4, "zpx", 4], [0xac, "abs", 4], [0xbc, "abx", 4, true]]);
def("LSR", [[0x4a, "acc", 2], [0x46, "zp", 5], [0x56, "zpx", 6], [0x4e, "abs", 6], [0x5e, "abx", 7]]);
def("NOP", [[0xea, "imp", 2]]);
def("ORA", [[0x09, "imm", 2], [0x05, "zp", 3], [0x15, "zpx", 4], [0x0d, "abs", 4], [0x1d, "abx", 4, true], [0x19, "aby", 4, true], [0x01, "izx", 6], [0x11, "izy", 5, true]]);
def("PHA", [[0x48, "imp", 3]]); def("PHP", [[0x08, "imp", 3]]); def("PLA", [[0x68, "imp", 4]]); def("PLP", [[0x28, "imp", 4]]);
def("ROL", [[0x2a, "acc", 2], [0x26, "zp", 5], [0x36, "zpx", 6], [0x2e, "abs", 6], [0x3e, "abx", 7]]);
def("ROR", [[0x6a, "acc", 2], [0x66, "zp", 5], [0x76, "zpx", 6], [0x6e, "abs", 6], [0x7e, "abx", 7]]);
def("RTI", [[0x40, "imp", 6]]); def("RTS", [[0x60, "imp", 6]]);
def("SBC", [[0xe9, "imm", 2], [0xe5, "zp", 3], [0xf5, "zpx", 4], [0xed, "abs", 4], [0xfd, "abx", 4, true], [0xf9, "aby", 4, true], [0xe1, "izx", 6], [0xf1, "izy", 5, true]]);
def("SEC", [[0x38, "imp", 2]]); def("SED", [[0xf8, "imp", 2]]); def("SEI", [[0x78, "imp", 2]]);
def("STA", [[0x85, "zp", 3], [0x95, "zpx", 4], [0x8d, "abs", 4], [0x9d, "abx", 5], [0x99, "aby", 5], [0x81, "izx", 6], [0x91, "izy", 6]]);
def("STX", [[0x86, "zp", 3], [0x96, "zpy", 4], [0x8e, "abs", 4]]);
def("STY", [[0x84, "zp", 3], [0x94, "zpx", 4], [0x8c, "abs", 4]]);
def("TAX", [[0xaa, "imp", 2]]); def("TAY", [[0xa8, "imp", 2]]); def("TSX", [[0xba, "imp", 2]]);
def("TXA", [[0x8a, "imp", 2]]); def("TXS", [[0x9a, "imp", 2]]); def("TYA", [[0x98, "imp", 2]]);

export const DOCUMENTED_OPCODES = Object.keys(OPS).length;

export class Mos6502 {
  a = 0; x = 0; y = 0; sp = 0xfd; p = U | I; pc = 0;
  cycles = 0;
  /** Set when an undocumented opcode is reached; the CPU stops instead of guessing. */
  halted: { opcode: number; at: number } | null = null;
  private nmiPending = false;
  irqLine = false;

  constructor(private bus: Bus6502) {}

  private rd(a: number) { return this.bus.read(a & 0xffff) & 0xff; }
  private wr(a: number, v: number) { this.bus.write(a & 0xffff, v & 0xff); }
  private rd16(a: number) { return this.rd(a) | (this.rd(a + 1) << 8); }
  private push(v: number) { this.wr(0x100 | this.sp, v); this.sp = (this.sp - 1) & 0xff; }
  private pull() { this.sp = (this.sp + 1) & 0xff; return this.rd(0x100 | this.sp); }
  private nz(v: number) { this.p = (this.p & ~(N | Z)) | (v & N) | ((v & 0xff) === 0 ? Z : 0); return v & 0xff; }
  private flag(f: number, on: boolean) { this.p = on ? this.p | f : this.p & ~f; }

  reset() {
    this.sp = 0xfd; this.p = U | I; this.halted = null;
    this.pc = this.rd16(0xfffc);
    this.cycles += 7;
  }
  nmi() { this.nmiPending = true; }

  private interrupt(vector: number, brk: boolean) {
    this.push(this.pc >> 8); this.push(this.pc & 0xff);
    this.push((this.p | U | (brk ? B : 0)) & ~(brk ? 0 : B));
    this.p |= I;
    this.pc = this.rd16(vector);
    this.cycles += 7;
  }

  /** Resolve an operand address; returns [address, page crossed]. */
  private addr(mode: Mode): [number, boolean] {
    const pc = this.pc;
    switch (mode) {
      case "imm": this.pc = (pc + 1) & 0xffff; return [pc, false];
      case "zp": this.pc = (pc + 1) & 0xffff; return [this.rd(pc), false];
      case "zpx": this.pc = (pc + 1) & 0xffff; return [(this.rd(pc) + this.x) & 0xff, false];
      case "zpy": this.pc = (pc + 1) & 0xffff; return [(this.rd(pc) + this.y) & 0xff, false];
      case "abs": this.pc = (pc + 2) & 0xffff; return [this.rd16(pc), false];
      case "abx": { this.pc = (pc + 2) & 0xffff; const b = this.rd16(pc); const a = (b + this.x) & 0xffff; return [a, (a & 0xff00) !== (b & 0xff00)]; }
      case "aby": { this.pc = (pc + 2) & 0xffff; const b = this.rd16(pc); const a = (b + this.y) & 0xffff; return [a, (a & 0xff00) !== (b & 0xff00)]; }
      case "ind": { // the NMOS page-wrap bug: JMP ($xxFF) reads the high byte from $xx00
        this.pc = (pc + 2) & 0xffff; const p = this.rd16(pc);
        return [this.rd(p) | (this.rd((p & 0xff00) | ((p + 1) & 0xff)) << 8), false];
      }
      case "izx": { this.pc = (pc + 1) & 0xffff; const z = (this.rd(pc) + this.x) & 0xff; return [this.rd(z) | (this.rd((z + 1) & 0xff) << 8), false]; }
      case "izy": {
        this.pc = (pc + 1) & 0xffff; const z = this.rd(pc);
        const b = this.rd(z) | (this.rd((z + 1) & 0xff) << 8); const a = (b + this.y) & 0xffff;
        return [a, (a & 0xff00) !== (b & 0xff00)];
      }
      case "rel": { this.pc = (pc + 1) & 0xffff; const o = this.rd(pc); return [(this.pc + (o < 0x80 ? o : o - 0x100)) & 0xffff, false]; }
      default: return [0, false];
    }
  }

  private adc(v: number) {
    const c = this.p & C;
    if (this.p & D) {
      let lo = (this.a & 0x0f) + (v & 0x0f) + c;
      let hi = (this.a >> 4) + (v >> 4);
      if (lo > 9) { lo += 6; hi++; }
      const bin = (this.a + v + c) & 0xff;
      this.flag(Z, bin === 0); // NMOS: Z comes from the binary sum
      this.flag(N, (hi & 0x08) !== 0);
      this.flag(V, (~(this.a ^ v) & (this.a ^ (hi << 4)) & 0x80) !== 0);
      if (hi > 9) hi += 6;
      this.flag(C, hi > 15);
      this.a = ((hi << 4) | (lo & 0x0f)) & 0xff;
    } else {
      const r = this.a + v + c;
      this.flag(C, r > 0xff);
      this.flag(V, (~(this.a ^ v) & (this.a ^ r) & 0x80) !== 0);
      this.a = this.nz(r);
    }
  }
  private sbc(v: number) {
    const borrow = 1 - (this.p & C);
    const r = this.a - v - borrow;
    if (this.p & D) {
      let lo = (this.a & 0x0f) - (v & 0x0f) - borrow;
      let hi = (this.a >> 4) - (v >> 4);
      if (lo < 0) { lo -= 6; hi--; }
      if (hi < 0) hi -= 6;
      this.flag(C, r >= 0);
      this.flag(V, ((this.a ^ v) & (this.a ^ r) & 0x80) !== 0);
      this.nz(r & 0xff); // NMOS: N and Z from the binary result
      this.a = ((hi << 4) | (lo & 0x0f)) & 0xff;
    } else {
      this.flag(C, r >= 0);
      this.flag(V, ((this.a ^ v) & (this.a ^ r) & 0x80) !== 0);
      this.a = this.nz(r);
    }
  }
  private cmp(reg: number, v: number) { const r = reg - v; this.flag(C, r >= 0); this.nz(r); }

  /** Run one instruction (or take a pending interrupt). Returns the cycles used. */
  step(): number {
    if (this.halted) return 0;
    const start = this.cycles;
    if (this.nmiPending) { this.nmiPending = false; this.interrupt(0xfffa, false); return this.cycles - start; }
    if (this.irqLine && !(this.p & I)) { this.interrupt(0xfffe, false); return this.cycles - start; }
    const at = this.pc;
    const op = this.rd(at);
    const info = OPS[op];
    if (!info) { this.halted = { opcode: op, at }; return 0; }
    const [m, mode, cyc, px] = info;
    this.pc = (at + 1) & 0xffff;
    this.cycles += cyc;
    const [ea, crossed] = mode === "imp" || mode === "acc" ? [0, false] : this.addr(mode);
    if (px && crossed) this.cycles++;
    const load = () => this.rd(ea);
    const rmw = (f: (v: number) => number) => { if (mode === "acc") this.a = f(this.a); else this.wr(ea, f(this.rd(ea))); };
    const branch = (cond: boolean) => {
      if (!cond) return;
      this.cycles += (ea & 0xff00) !== (this.pc & 0xff00) ? 2 : 1;
      this.pc = ea;
    };
    switch (m) {
      case "ADC": this.adc(load()); break;
      case "SBC": this.sbc(load()); break;
      case "AND": this.a = this.nz(this.a & load()); break;
      case "ORA": this.a = this.nz(this.a | load()); break;
      case "EOR": this.a = this.nz(this.a ^ load()); break;
      case "ASL": rmw((v) => { this.flag(C, (v & 0x80) !== 0); return this.nz(v << 1); }); break;
      case "LSR": rmw((v) => { this.flag(C, (v & 1) !== 0); return this.nz(v >> 1); }); break;
      case "ROL": rmw((v) => { const c = this.p & C; this.flag(C, (v & 0x80) !== 0); return this.nz((v << 1) | c); }); break;
      case "ROR": rmw((v) => { const c = this.p & C; this.flag(C, (v & 1) !== 0); return this.nz((v >> 1) | (c << 7)); }); break;
      case "BIT": { const v = load(); this.flag(Z, (this.a & v) === 0); this.flag(N, (v & N) !== 0); this.flag(V, (v & V) !== 0); break; }
      case "BCC": branch(!(this.p & C)); break; case "BCS": branch(!!(this.p & C)); break;
      case "BEQ": branch(!!(this.p & Z)); break; case "BNE": branch(!(this.p & Z)); break;
      case "BMI": branch(!!(this.p & N)); break; case "BPL": branch(!(this.p & N)); break;
      case "BVC": branch(!(this.p & V)); break; case "BVS": branch(!!(this.p & V)); break;
      case "BRK": this.pc = (this.pc + 1) & 0xffff; this.cycles -= 7; this.interrupt(0xfffe, true); break;
      case "CLC": this.flag(C, false); break; case "CLD": this.flag(D, false); break;
      case "CLI": this.flag(I, false); break; case "CLV": this.flag(V, false); break;
      case "SEC": this.flag(C, true); break; case "SED": this.flag(D, true); break; case "SEI": this.flag(I, true); break;
      case "CMP": this.cmp(this.a, load()); break; case "CPX": this.cmp(this.x, load()); break; case "CPY": this.cmp(this.y, load()); break;
      case "DEC": this.wr(ea, this.nz(this.rd(ea) - 1)); break;
      case "INC": this.wr(ea, this.nz(this.rd(ea) + 1)); break;
      case "DEX": this.x = this.nz(this.x - 1); break; case "DEY": this.y = this.nz(this.y - 1); break;
      case "INX": this.x = this.nz(this.x + 1); break; case "INY": this.y = this.nz(this.y + 1); break;
      case "JMP": this.pc = ea; break;
      case "JSR": { const ret = (this.pc - 1) & 0xffff; this.push(ret >> 8); this.push(ret & 0xff); this.pc = ea; break; }
      case "RTS": this.pc = ((this.pull() | (this.pull() << 8)) + 1) & 0xffff; break;
      case "RTI": this.p = (this.pull() & ~B) | U; this.pc = this.pull() | (this.pull() << 8); break;
      case "LDA": this.a = this.nz(load()); break; case "LDX": this.x = this.nz(load()); break; case "LDY": this.y = this.nz(load()); break;
      case "STA": this.wr(ea, this.a); break; case "STX": this.wr(ea, this.x); break; case "STY": this.wr(ea, this.y); break;
      case "NOP": break;
      case "PHA": this.push(this.a); break; case "PHP": this.push(this.p | B | U); break;
      case "PLA": this.a = this.nz(this.pull()); break; case "PLP": this.p = (this.pull() & ~B) | U; break;
      case "TAX": this.x = this.nz(this.a); break; case "TAY": this.y = this.nz(this.a); break;
      case "TXA": this.a = this.nz(this.x); break; case "TYA": this.a = this.nz(this.y); break;
      case "TSX": this.x = this.nz(this.sp); break; case "TXS": this.sp = this.x; break;
    }
    return this.cycles - start;
  }
}

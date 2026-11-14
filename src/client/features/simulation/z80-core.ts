/**
 * Zilog Z80 CPU core. Decodes by opcode bit fields (x, y, z, p, q), covering
 * the main, CB, ED, DD/FD (IX/IY) and DDCB/FDCB tables: every documented
 * instruction, plus the IXH/IXL forms compilers emit. Interrupt modes 0/1/2
 * and NMI. The undocumented flag bits 3 and 5 are not modelled. Memory and I/O
 * ports come from a bus, so the machine around the CPU is defined by the runner.
 */
export interface BusZ80 {
  read(addr: number): number;
  write(addr: number, value: number): void;
  input(port: number): number;
  output(port: number, value: number): void;
}

const FC = 0x01, FN = 0x02, FPV = 0x04, FH = 0x10, FZ = 0x40, FS = 0x80;
const PARITY = new Uint8Array(256).map((_, v) => { let b = v, p = 1; while (b) { p ^= b & 1; b >>= 1; } return p ? FPV : 0; });
const szp = (v: number) => (v & FS) | (v === 0 ? FZ : 0) | PARITY[v]!;

export class Z80 {
  a = 0xff; f = 0xff; b = 0; c = 0; d = 0; e = 0; h = 0; l = 0;
  a2 = 0; f2 = 0; b2 = 0; c2 = 0; d2 = 0; e2 = 0; h2 = 0; l2 = 0;
  ix = 0; iy = 0; sp = 0xffff; pc = 0; i = 0; r = 0;
  iff1 = false; iff2 = false; im = 0;
  halted = false;
  cycles = 0;
  /** Set if an opcode can't be decoded (shouldn't happen for valid code). */
  stuck: { opcode: number; at: number } | null = null;
  private irqPending: number | null = null;
  private nmiPending = false;
  private eiDelay = false;

  constructor(private bus: BusZ80) {}

  // --- helpers ---
  private rd(a: number) { return this.bus.read(a & 0xffff) & 0xff; }
  private wr(a: number, v: number) { this.bus.write(a & 0xffff, v & 0xff); }
  private fetch() { const v = this.rd(this.pc); this.pc = (this.pc + 1) & 0xffff; return v; }
  private fetch16() { const lo = this.fetch(); return lo | (this.fetch() << 8); }
  private push(v: number) { this.sp = (this.sp - 1) & 0xffff; this.wr(this.sp, v >> 8); this.sp = (this.sp - 1) & 0xffff; this.wr(this.sp, v & 0xff); }
  private pop() { const lo = this.rd(this.sp); this.sp = (this.sp + 1) & 0xffff; const hi = this.rd(this.sp); this.sp = (this.sp + 1) & 0xffff; return lo | (hi << 8); }
  get bc() { return (this.b << 8) | this.c; } set bc(v) { this.b = (v >> 8) & 0xff; this.c = v & 0xff; }
  get de() { return (this.d << 8) | this.e; } set de(v) { this.d = (v >> 8) & 0xff; this.e = v & 0xff; }
  get hl() { return (this.h << 8) | this.l; } set hl(v) { this.h = (v >> 8) & 0xff; this.l = v & 0xff; }
  get af() { return (this.a << 8) | this.f; } set af(v) { this.a = (v >> 8) & 0xff; this.f = v & 0xff; }

  reset() { this.pc = 0; this.sp = 0xffff; this.iff1 = this.iff2 = false; this.im = 0; this.halted = false; this.i = this.r = 0; this.af = 0xffff; }
  /** Raise a maskable interrupt; `data` is the byte on the bus (for IM 0 / IM 2). */
  irq(data = 0xff) { this.irqPending = data; }
  nmi() { this.nmiPending = true; }

  // index-register context for the current instruction: 0 = HL, 1 = IX, 2 = IY
  private ix_ = 0;
  private getHL() { return this.ix_ === 1 ? this.ix : this.ix_ === 2 ? this.iy : this.hl; }
  private setHL(v: number) { v &= 0xffff; if (this.ix_ === 1) this.ix = v; else if (this.ix_ === 2) this.iy = v; else this.hl = v; }

  /** 8-bit register by index (0..7: B C D E H L (HL) A). With a prefix, H/L mean IXH/IXL unless `mem` is used. */
  private reg(i: number, addr?: number): number {
    switch (i) {
      case 0: return this.b; case 1: return this.c; case 2: return this.d; case 3: return this.e;
      case 4: return this.ix_ === 1 ? this.ix >> 8 : this.ix_ === 2 ? this.iy >> 8 : this.h;
      case 5: return this.ix_ === 1 ? this.ix & 0xff : this.ix_ === 2 ? this.iy & 0xff : this.l;
      case 6: return this.rd(addr!);
      default: return this.a;
    }
  }
  private setReg(i: number, v: number, addr?: number) {
    v &= 0xff;
    switch (i) {
      case 0: this.b = v; break; case 1: this.c = v; break; case 2: this.d = v; break; case 3: this.e = v; break;
      case 4: if (this.ix_ === 1) this.ix = (v << 8) | (this.ix & 0xff); else if (this.ix_ === 2) this.iy = (v << 8) | (this.iy & 0xff); else this.h = v; break;
      case 5: if (this.ix_ === 1) this.ix = (this.ix & 0xff00) | v; else if (this.ix_ === 2) this.iy = (this.iy & 0xff00) | v; else this.l = v; break;
      case 6: this.wr(addr!, v); break;
      default: this.a = v;
    }
  }
  /** Address of (HL) or (IX+d)/(IY+d); reads the displacement. */
  private memAddr(): number {
    if (this.ix_ === 0) return this.hl;
    const d = this.fetch();
    this.cycles += 8;
    return (this.getHL() + (d < 0x80 ? d : d - 256)) & 0xffff;
  }
  private rp(p: number) { return p === 0 ? this.bc : p === 1 ? this.de : p === 2 ? this.getHL() : this.sp; }
  private setRp(p: number, v: number) { v &= 0xffff; if (p === 0) this.bc = v; else if (p === 1) this.de = v; else if (p === 2) this.setHL(v); else this.sp = v; }
  private rp2(p: number) { return p === 3 ? this.af : this.rp(p); }
  private setRp2(p: number, v: number) { if (p === 3) this.af = v & 0xffff; else this.setRp(p, v); }
  private cond(y: number) {
    switch (y) {
      case 0: return !(this.f & FZ); case 1: return !!(this.f & FZ); case 2: return !(this.f & FC); case 3: return !!(this.f & FC);
      case 4: return !(this.f & FPV); case 5: return !!(this.f & FPV); case 6: return !(this.f & FS); default: return !!(this.f & FS);
    }
  }

  // --- ALU ---
  private add8(v: number, carry: number) {
    const r = this.a + v + carry;
    this.f = (r & FS) | ((r & 0xff) === 0 ? FZ : 0) | ((this.a ^ v ^ r) & FH) | ((~(this.a ^ v) & (this.a ^ r) & 0x80) ? FPV : 0) | (r > 0xff ? FC : 0);
    this.a = r & 0xff;
  }
  private sub8(v: number, carry: number, store = true) {
    const r = this.a - v - carry;
    const f = (r & FS) | ((r & 0xff) === 0 ? FZ : 0) | ((this.a ^ v ^ r) & FH) | (((this.a ^ v) & (this.a ^ r) & 0x80) ? FPV : 0) | FN | (r < 0 ? FC : 0);
    this.f = f;
    if (store) this.a = r & 0xff;
  }
  private alu(op: number, v: number) {
    switch (op) {
      case 0: this.add8(v, 0); break;
      case 1: this.add8(v, this.f & FC); break;
      case 2: this.sub8(v, 0); break;
      case 3: this.sub8(v, this.f & FC); break;
      case 4: this.a &= v; this.f = szp(this.a) | FH; break;
      case 5: this.a ^= v; this.f = szp(this.a); break;
      case 6: this.a |= v; this.f = szp(this.a); break;
      default: this.sub8(v, 0, false); break; // CP
    }
  }
  private inc8(v: number) { const r = (v + 1) & 0xff; this.f = (this.f & FC) | (r & FS) | (r === 0 ? FZ : 0) | ((v & 0x0f) === 0x0f ? FH : 0) | (v === 0x7f ? FPV : 0); return r; }
  private dec8(v: number) { const r = (v - 1) & 0xff; this.f = (this.f & FC) | FN | (r & FS) | (r === 0 ? FZ : 0) | ((v & 0x0f) === 0 ? FH : 0) | (v === 0x80 ? FPV : 0); return r; }
  private add16(a: number, b: number) {
    const r = a + b;
    this.f = (this.f & (FS | FZ | FPV)) | (((a ^ b ^ r) >> 8) & FH) | (r > 0xffff ? FC : 0);
    return r & 0xffff;
  }
  private adc16(v: number) {
    const hl = this.hl, r = hl + v + (this.f & FC);
    this.f = ((r >> 8) & FS) | ((r & 0xffff) === 0 ? FZ : 0) | (((hl ^ v ^ r) >> 8) & FH) | ((~(hl ^ v) & (hl ^ r) & 0x8000) ? FPV : 0) | (r > 0xffff ? FC : 0);
    this.hl = r & 0xffff;
  }
  private sbc16(v: number) {
    const hl = this.hl, r = hl - v - (this.f & FC);
    this.f = ((r >> 8) & FS) | ((r & 0xffff) === 0 ? FZ : 0) | (((hl ^ v ^ r) >> 8) & FH) | (((hl ^ v) & (hl ^ r) & 0x8000) ? FPV : 0) | FN | (r < 0 ? FC : 0);
    this.hl = r & 0xffff;
  }
  private rot(y: number, v: number): number {
    let r: number, c: number;
    switch (y) {
      case 0: c = v >> 7; r = ((v << 1) | c) & 0xff; break; // RLC
      case 1: c = v & 1; r = (v >> 1) | (c << 7); break; // RRC
      case 2: c = v >> 7; r = ((v << 1) | (this.f & FC)) & 0xff; break; // RL
      case 3: c = v & 1; r = (v >> 1) | ((this.f & FC) << 7); break; // RR
      case 4: c = v >> 7; r = (v << 1) & 0xff; break; // SLA
      case 5: c = v & 1; r = (v >> 1) | (v & 0x80); break; // SRA
      case 6: c = v >> 7; r = ((v << 1) | 1) & 0xff; break; // SLL (undocumented, used by some code)
      default: c = v & 1; r = v >> 1; break; // SRL
    }
    this.f = szp(r) | c;
    return r;
  }
  private daa() {
    const a = this.a;
    let corr = 0, c = this.f & FC;
    if ((this.f & FH) || (a & 0x0f) > 9) corr |= 0x06;
    if (c || a > 0x99) { corr |= 0x60; c = FC; }
    const n = this.f & FN;
    const r = n ? (a - corr) & 0xff : (a + corr) & 0xff;
    const h = n ? ((this.f & FH) && (a & 0x0f) < 6 ? FH : 0) : ((a & 0x0f) > 9 ? FH : 0);
    this.a = r;
    this.f = szp(r) | n | c | h;
  }

  private interrupt() {
    if (this.nmiPending) {
      this.nmiPending = false; this.halted = false;
      this.iff2 = this.iff1; this.iff1 = false;
      this.push(this.pc); this.pc = 0x66; this.cycles += 11; return true;
    }
    if (this.irqPending !== null && this.iff1 && !this.eiDelay) {
      const data = this.irqPending; this.irqPending = null; this.halted = false;
      this.iff1 = this.iff2 = false;
      this.push(this.pc);
      if (this.im === 2) { this.pc = this.rd(((this.i << 8) | (data & 0xfe)) & 0xffff) | (this.rd(((this.i << 8) | (data & 0xfe)) + 1) << 8); this.cycles += 19; }
      else if (this.im === 1) { this.pc = 0x38; this.cycles += 13; }
      else { this.pc = data & 0x38; this.cycles += 13; } // IM 0 with an RST on the bus
      return true;
    }
    return false;
  }

  /** Run one instruction. Returns the T-states used. */
  step(): number {
    const start = this.cycles;
    if (this.stuck) return 0;
    if (this.interrupt()) return this.cycles - start;
    this.eiDelay = false;
    if (this.halted) { this.cycles += 4; this.r = (this.r & 0x80) | ((this.r + 1) & 0x7f); return 4; }
    this.ix_ = 0;
    let op = this.fetch();
    this.r = (this.r & 0x80) | ((this.r + 1) & 0x7f);
    while (op === 0xdd || op === 0xfd) { this.ix_ = op === 0xdd ? 1 : 2; this.cycles += 4; op = this.fetch(); }
    if (op === 0xcb) { this.execCB(); return this.cycles - start; }
    if (op === 0xed) { this.ix_ = 0; this.execED(); return this.cycles - start; }
    this.execMain(op);
    return this.cycles - start;
  }

  private execMain(op: number) {
    const x = op >> 6, y = (op >> 3) & 7, z = op & 7, p = y >> 1, q = y & 1;
    if (x === 1) {
      if (op === 0x76) { this.halted = true; this.cycles += 4; return; }
      // LD r,r'. With (IX+d), the other operand is the plain H/L register.
      if (y === 6 || z === 6) {
        const addr = this.memAddr(); const save = this.ix_;
        if (y === 6) { this.ix_ = 0; const v = this.reg(z); this.ix_ = save; this.wr(addr, v); }
        else { const v = this.rd(addr); this.ix_ = 0; this.setReg(y, v); this.ix_ = save; }
        this.cycles += 7; return;
      }
      this.setReg(y, this.reg(z)); this.cycles += 4; return;
    }
    if (x === 2) {
      if (z === 6) { this.alu(y, this.rd(this.memAddr())); this.cycles += 7; } else { this.alu(y, this.reg(z)); this.cycles += 4; }
      return;
    }
    if (x === 0) {
      switch (z) {
        case 0:
          if (y === 0) { this.cycles += 4; return; } // NOP
          if (y === 1) { [this.a, this.a2] = [this.a2, this.a]; [this.f, this.f2] = [this.f2, this.f]; this.cycles += 4; return; } // EX AF,AF'
          { const d = this.fetch(); const rel = d < 0x80 ? d : d - 256;
            if (y === 2) { this.b = (this.b - 1) & 0xff; if (this.b) { this.pc = (this.pc + rel) & 0xffff; this.cycles += 13; } else this.cycles += 8; return; } // DJNZ
            if (y === 3 || this.cond(y - 4)) { this.pc = (this.pc + rel) & 0xffff; this.cycles += 12; } else this.cycles += 7; // JR / JR cc
            return; }
        case 1:
          if (q === 0) { this.setRp(p, this.fetch16()); this.cycles += 10; } else { this.setHL(this.add16(this.getHL(), this.rp(p))); this.cycles += 11; }
          return;
        case 2: {
          if (q === 0) {
            if (p === 0) this.wr(this.bc, this.a); else if (p === 1) this.wr(this.de, this.a);
            else { const a = this.fetch16(); const v = p === 2 ? this.getHL() : this.a; this.wr(a, v & 0xff); if (p === 2) this.wr(a + 1, v >> 8); this.cycles += p === 2 ? 9 : 6; }
          } else {
            if (p === 0) this.a = this.rd(this.bc); else if (p === 1) this.a = this.rd(this.de);
            else { const a = this.fetch16(); if (p === 2) this.setHL(this.rd(a) | (this.rd(a + 1) << 8)); else this.a = this.rd(a); this.cycles += p === 2 ? 9 : 6; }
          }
          this.cycles += 7; return;
        }
        case 3: this.setRp(p, this.rp(p) + (q === 0 ? 1 : -1)); this.cycles += 6; return;
        case 4: if (y === 6) { const a = this.memAddr(); this.wr(a, this.inc8(this.rd(a))); this.cycles += 11; } else { this.setReg(y, this.inc8(this.reg(y))); this.cycles += 4; } return;
        case 5: if (y === 6) { const a = this.memAddr(); this.wr(a, this.dec8(this.rd(a))); this.cycles += 11; } else { this.setReg(y, this.dec8(this.reg(y))); this.cycles += 4; } return;
        case 6: if (y === 6) { const a = this.memAddr(); this.wr(a, this.fetch()); this.cycles += 6; } else this.setReg(y, this.fetch()); this.cycles += 7; return;
        default: {
          const c = this.f & FC;
          switch (y) {
            case 0: { const b = this.a >> 7; this.a = ((this.a << 1) | b) & 0xff; this.f = (this.f & (FS | FZ | FPV)) | b; break; } // RLCA
            case 1: { const b = this.a & 1; this.a = (this.a >> 1) | (b << 7); this.f = (this.f & (FS | FZ | FPV)) | b; break; } // RRCA
            case 2: { const b = this.a >> 7; this.a = ((this.a << 1) | c) & 0xff; this.f = (this.f & (FS | FZ | FPV)) | b; break; } // RLA
            case 3: { const b = this.a & 1; this.a = (this.a >> 1) | (c << 7); this.f = (this.f & (FS | FZ | FPV)) | b; break; } // RRA
            case 4: this.daa(); break;
            case 5: this.a ^= 0xff; this.f |= FH | FN; break; // CPL
            case 6: this.f = (this.f & (FS | FZ | FPV)) | FC; break; // SCF
            default: this.f = (this.f & (FS | FZ | FPV)) | (c ? FH : 0) | (c ^ FC); break; // CCF
          }
          this.cycles += 4; return;
        }
      }
    }
    // x === 3
    switch (z) {
      case 0: if (this.cond(y)) { this.pc = this.pop(); this.cycles += 11; } else this.cycles += 5; return;
      case 1:
        if (q === 0) { this.setRp2(p, this.pop()); this.cycles += 10; return; }
        switch (p) {
          case 0: this.pc = this.pop(); this.cycles += 10; return; // RET
          case 1: [this.b, this.b2] = [this.b2, this.b]; [this.c, this.c2] = [this.c2, this.c]; [this.d, this.d2] = [this.d2, this.d]; [this.e, this.e2] = [this.e2, this.e]; [this.h, this.h2] = [this.h2, this.h]; [this.l, this.l2] = [this.l2, this.l]; this.cycles += 4; return; // EXX
          case 2: this.pc = this.getHL(); this.cycles += 4; return; // JP (HL)
          default: this.sp = this.getHL(); this.cycles += 6; return; // LD SP,HL
        }
      case 2: { const a = this.fetch16(); if (this.cond(y)) this.pc = a; this.cycles += 10; return; }
      case 3:
        switch (y) {
          case 0: this.pc = this.fetch16(); this.cycles += 10; return;
          case 2: this.bus.output((this.a << 8) | this.fetch(), this.a); this.cycles += 11; return; // OUT (n),A
          case 3: this.a = this.bus.input((this.a << 8) | this.fetch()) & 0xff; this.cycles += 11; return; // IN A,(n)
          case 4: { const v = this.rd(this.sp) | (this.rd(this.sp + 1) << 8); const hl = this.getHL(); this.wr(this.sp, hl & 0xff); this.wr(this.sp + 1, hl >> 8); this.setHL(v); this.cycles += 19; return; } // EX (SP),HL
          case 5: { const de = this.de; this.de = this.hl; this.hl = de; this.cycles += 4; return; } // EX DE,HL
          case 6: this.iff1 = this.iff2 = false; this.cycles += 4; return; // DI
          case 7: this.iff1 = this.iff2 = true; this.eiDelay = true; this.cycles += 4; return; // EI
          default: break;
        }
        break;
      case 4: { const a = this.fetch16(); if (this.cond(y)) { this.push(this.pc); this.pc = a; this.cycles += 17; } else this.cycles += 10; return; }
      case 5: if (q === 0) { this.push(this.rp2(p)); this.cycles += 11; return; } if (p === 0) { const a = this.fetch16(); this.push(this.pc); this.pc = a; this.cycles += 17; return; } break;
      case 6: this.alu(y, this.fetch()); this.cycles += 7; return;
      default: this.push(this.pc); this.pc = y * 8; this.cycles += 11; return; // RST
    }
    this.stuck = { opcode: op, at: (this.pc - 1) & 0xffff };
  }

  private execCB() {
    let addr = 0;
    let op: number;
    if (this.ix_) {
      const d = this.fetch(); addr = (this.getHL() + (d < 0x80 ? d : d - 256)) & 0xffff; op = this.fetch(); this.cycles += 12;
    } else op = this.fetch();
    this.r = (this.r & 0x80) | ((this.r + 1) & 0x7f);
    const x = op >> 6, y = (op >> 3) & 7, z = op & 7;
    const indexed = this.ix_ !== 0;
    const save = this.ix_;
    this.ix_ = 0; // inside CB, H/L are always the real H/L
    const get = () => (indexed || z === 6 ? this.rd(indexed ? addr : this.hl) : this.reg(z));
    const put = (v: number) => {
      if (indexed || z === 6) this.wr(indexed ? addr : this.hl, v);
      if (!(z === 6) && (!indexed || z !== 6)) this.setReg(z, v); // DDCB forms also copy to a register
    };
    const v = get();
    switch (x) {
      case 0: put(this.rot(y, v)); break;
      case 1: { const bit = v & (1 << y); this.f = (this.f & FC) | FH | (bit ? 0 : FZ | FPV) | (y === 7 && bit ? FS : 0); break; } // BIT
      case 2: put(v & ~(1 << y)); break; // RES
      default: put(v | (1 << y)); break; // SET
    }
    this.cycles += indexed ? 8 : z === 6 ? (x === 1 ? 12 : 15) : 8;
    this.ix_ = save;
  }

  private execED() {
    const op = this.fetch();
    this.r = (this.r & 0x80) | ((this.r + 1) & 0x7f);
    const x = op >> 6, y = (op >> 3) & 7, z = op & 7, p = y >> 1, q = y & 1;
    if (x === 1) {
      switch (z) {
        case 0: { const v = this.bus.input(this.bc) & 0xff; if (y !== 6) this.setReg(y, v); this.f = (this.f & FC) | szp(v); this.cycles += 12; return; }
        case 1: this.bus.output(this.bc, y === 6 ? 0 : this.reg(y)); this.cycles += 12; return;
        case 2: if (q === 0) this.sbc16(this.rp(p)); else this.adc16(this.rp(p)); this.cycles += 15; return;
        case 3: { const a = this.fetch16(); if (q === 0) { const v = this.rp(p); this.wr(a, v & 0xff); this.wr(a + 1, v >> 8); } else this.setRp(p, this.rd(a) | (this.rd(a + 1) << 8)); this.cycles += 20; return; }
        case 4: { const v = this.a; this.a = 0; this.sub8(v, 0); this.cycles += 8; return; } // NEG
        case 5: this.pc = this.pop(); this.iff1 = this.iff2; this.cycles += 14; return; // RETN / RETI
        case 6: this.im = [0, 0, 1, 2, 0, 0, 1, 2][y]!; this.cycles += 8; return;
        default:
          switch (y) {
            case 0: this.i = this.a; break; case 1: this.r = this.a; break;
            case 2: this.a = this.i; this.f = (this.f & FC) | (this.a & FS) | (this.a ? 0 : FZ) | (this.iff2 ? FPV : 0); break;
            case 3: this.a = this.r; this.f = (this.f & FC) | (this.a & FS) | (this.a ? 0 : FZ) | (this.iff2 ? FPV : 0); break;
            case 4: { const m = this.rd(this.hl); this.wr(this.hl, ((m >> 4) | (this.a << 4)) & 0xff); this.a = (this.a & 0xf0) | (m & 0x0f); this.f = (this.f & FC) | szp(this.a); this.cycles += 10; break; } // RRD
            case 5: { const m = this.rd(this.hl); this.wr(this.hl, ((m << 4) | (this.a & 0x0f)) & 0xff); this.a = (this.a & 0xf0) | (m >> 4); this.f = (this.f & FC) | szp(this.a); this.cycles += 10; break; } // RLD
            default: break;
          }
          this.cycles += 9; return;
      }
    }
    if (x === 2 && y >= 4 && z <= 3) { this.block(y, z); return; }
    this.cycles += 8; // other ED opcodes act as NOPs on a real Z80
  }

  /** LDI/LDD/LDIR/LDDR, CPI.., INI.., OUTI.. */
  private block(y: number, z: number) {
    const inc = y === 4 || y === 6 ? 1 : -1;
    const repeat = y >= 6;
    if (z === 0) { // LD
      this.wr(this.de, this.rd(this.hl)); this.hl = (this.hl + inc) & 0xffff; this.de = (this.de + inc) & 0xffff; this.bc = (this.bc - 1) & 0xffff;
      this.f = (this.f & (FS | FZ | FC)) | (this.bc ? FPV : 0);
      if (repeat && this.bc) { this.pc = (this.pc - 2) & 0xffff; this.cycles += 21; } else this.cycles += 16;
    } else if (z === 1) { // CP
      const v = this.rd(this.hl); const r = (this.a - v) & 0xff; this.hl = (this.hl + inc) & 0xffff; this.bc = (this.bc - 1) & 0xffff;
      this.f = (this.f & FC) | FN | (r & FS) | (r === 0 ? FZ : 0) | ((this.a ^ v ^ r) & FH) | (this.bc ? FPV : 0);
      if (repeat && this.bc && r !== 0) { this.pc = (this.pc - 2) & 0xffff; this.cycles += 21; } else this.cycles += 16;
    } else if (z === 2) { // IN
      this.wr(this.hl, this.bus.input(this.bc)); this.hl = (this.hl + inc) & 0xffff; this.b = (this.b - 1) & 0xff;
      this.f = FN | (this.b ? 0 : FZ);
      if (repeat && this.b) { this.pc = (this.pc - 2) & 0xffff; this.cycles += 21; } else this.cycles += 16;
    } else { // OUT
      const v = this.rd(this.hl); this.b = (this.b - 1) & 0xff; this.bus.output(this.bc, v); this.hl = (this.hl + inc) & 0xffff;
      this.f = FN | (this.b ? 0 : FZ);
      if (repeat && this.b) { this.pc = (this.pc - 2) & 0xffff; this.cycles += 21; } else this.cycles += 16;
    }
  }
}

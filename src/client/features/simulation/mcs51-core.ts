/**
 * Intel MCS-51 (8051/8052) core: the full instruction set, the four I/O
 * ports, timers 0/1 (+2 on the 8052), the UART (mode 1 timing) and the
 * interrupt system. Written against the MCS-51 Family User's Manual.
 *
 * What is not modelled: external pin inputs other than what the caller sets
 * with `portIn`, counter-mode clock inputs (T0/T1/T2 pins), external
 * interrupts, serial receive, Timer 2 capture/baud-rate-generator modes,
 * power-down modes and chip-specific extras (ADC, SPI, watchdog, PCA…).
 */
const SFR = {
  P0: 0x80, SP: 0x81, DPL: 0x82, DPH: 0x83, PCON: 0x87, TCON: 0x88, TMOD: 0x89, TL0: 0x8a, TL1: 0x8b, TH0: 0x8c, TH1: 0x8d,
  P1: 0x90, SCON: 0x98, SBUF: 0x99, P2: 0xa0, IE: 0xa8, P3: 0xb0, IP: 0xb8, T2CON: 0xc8, RCAP2L: 0xca, RCAP2H: 0xcb, TL2: 0xcc, TH2: 0xcd,
  PSW: 0xd0, ACC: 0xe0, B: 0xf0,
} as const;
const PORTS: number[] = [SFR.P0, SFR.P1, SFR.P2, SFR.P3];

export interface Mcs51Hooks {
  /** A port latch changed (index 0-3, new latch value). */
  onPort?(port: number, value: number): void;
  /** The program wrote a byte to SBUF. */
  onSerialByte?(byte: number): void;
}

export class Mcs51 {
  readonly code = new Uint8Array(65536).fill(0xff);
  readonly iram = new Uint8Array(256);
  readonly sfr = new Uint8Array(128);
  readonly xram = new Uint8Array(65536);
  /** What the outside world drives onto each port pin (1 = high). Reads of a port return latch AND this. */
  readonly portIn = [0xff, 0xff, 0xff, 0xff];
  pc = 0;
  /** Machine cycles since reset. */
  cycles = 0;
  /** Set when the CPU met the one undefined opcode (0xA5). */
  halted = false;
  private txCountdown = 0;
  /** Interrupt priority levels currently being serviced (bit0 low, bit1 high). */
  private inService: number[] = [];

  constructor(private hooks: Mcs51Hooks = {}) {
    this.reset();
  }

  reset() {
    this.iram.fill(0);
    this.sfr.fill(0);
    this.xram.fill(0);
    for (const p of PORTS) this.sfr[p - 0x80] = 0xff;
    this.sfr[SFR.SP - 0x80] = 7;
    this.pc = 0;
    this.cycles = 0;
    this.halted = false;
    this.txCountdown = 0;
    this.inService = [];
  }

  // --- register helpers ---------------------------------------------------
  private get a() { return this.sfr[0x60]!; }
  private set a(v: number) { this.sfr[0x60] = v & 0xff; }
  private get b() { return this.sfr[0x70]!; }
  private set b(v: number) { this.sfr[0x70] = v & 0xff; }
  private get psw() { return this.sfr[0x50]!; }
  private set psw(v: number) { this.sfr[0x50] = v & 0xff; }
  private get sp() { return this.sfr[0x01]!; }
  private set sp(v: number) { this.sfr[0x01] = v & 0xff; }
  get dptr() { return (this.sfr[0x03]! << 8) | this.sfr[0x02]!; }
  set dptr(v: number) { this.sfr[0x02] = v & 0xff; this.sfr[0x03] = (v >> 8) & 0xff; }
  private get cy() { return (this.psw >> 7) & 1; }
  private set cy(v: number) { this.psw = v ? this.psw | 0x80 : this.psw & 0x7f; }
  private get ac() { return (this.psw >> 6) & 1; }
  private setAc(v: number) { this.psw = v ? this.psw | 0x40 : this.psw & 0xbf; }
  private setOv(v: number) { this.psw = v ? this.psw | 0x04 : this.psw & 0xfb; }
  private reg(n: number) { return ((this.psw >> 3) & 3) * 8 + n; }

  get accumulator() { return this.a; }
  private pswRead() {
    let p = this.a;
    p ^= p >> 4; p ^= p >> 2; p ^= p >> 1;
    return (this.psw & 0xfe) | (p & 1);
  }

  /** Latch value of a port. */
  port(i: number) { return this.sfr[PORTS[i]! - 0x80]!; }

  // --- memory access --------------------------------------------------------
  private fetch() {
    const v = this.code[this.pc]!;
    this.pc = (this.pc + 1) & 0xffff;
    return v;
  }
  private fetch16() {
    const hi = this.fetch();
    return (hi << 8) | this.fetch();
  }
  private rel(off: number) {
    this.pc = (this.pc + (off << 24 >> 24)) & 0xffff;
  }

  /** Direct read. `latch` = read-modify-write instructions see the port latch, not the pins. */
  private rd(addr: number, latch = false): number {
    if (addr < 0x80) return this.iram[addr]!;
    if (addr === SFR.PSW) return this.pswRead();
    const pi = PORTS.indexOf(addr);
    if (pi >= 0) return latch ? this.sfr[addr - 0x80]! : this.sfr[addr - 0x80]! & this.portIn[pi]!;
    if (addr === SFR.SBUF) return 0; // nothing is ever received
    return this.sfr[addr - 0x80]!;
  }
  private wr(addr: number, v: number) {
    v &= 0xff;
    if (addr < 0x80) { this.iram[addr] = v; return; }
    const pi = PORTS.indexOf(addr);
    const old = this.sfr[addr - 0x80]!;
    if (addr === SFR.PSW) { this.psw = v; return; }
    this.sfr[addr - 0x80] = v;
    if (pi >= 0 && old !== v) this.hooks.onPort?.(pi, v);
    else if (addr === SFR.SBUF) {
      this.hooks.onSerialByte?.(v);
      this.txCountdown = this.frameCycles();
    }
  }
  /** Machine cycles one 10-bit UART frame takes (mode 1, Timer 1 as baud generator). */
  private frameCycles() {
    const th1 = this.sfr[SFR.TH1 - 0x80]!;
    const smod = (this.sfr[SFR.PCON - 0x80]! >> 7) & 1;
    return Math.max(10, Math.round(10 * (32 / (1 + smod)) * (256 - th1)));
  }
  /** Indirect (@Ri) access reaches all 256 bytes of internal RAM. */
  private ind(r: number) { return this.iram[this.iram[this.reg(r)]!]!; }
  private setInd(r: number, v: number) { this.iram[this.iram[this.reg(r)]!] = v & 0xff; }

  private bitAddr(bit: number): [number, number] {
    return bit < 0x80 ? [0x20 + (bit >> 3), bit & 7] : [bit & 0xf8, bit & 7];
  }
  private bitRd(bit: number, latch = false) {
    const [a, n] = this.bitAddr(bit);
    return (this.rd(a, latch) >> n) & 1;
  }
  private bitWr(bit: number, v: number) {
    const [a, n] = this.bitAddr(bit);
    const cur = this.rd(a, true);
    this.wr(a, v ? cur | (1 << n) : cur & ~(1 << n));
  }

  private push(v: number) { this.sp = this.sp + 1; this.iram[this.sp] = v & 0xff; }
  private pop() { const v = this.iram[this.sp]!; this.sp = this.sp - 1; return v; }

  // --- ALU -----------------------------------------------------------------
  private add(v: number, c: number) {
    const a = this.a;
    const sum = a + v + c;
    this.setAc(((a & 0xf) + (v & 0xf) + c) > 0xf ? 1 : 0);
    const c6 = ((a & 0x7f) + (v & 0x7f) + c) > 0x7f ? 1 : 0;
    this.cy = sum > 0xff ? 1 : 0;
    this.setOv(this.cy ^ c6);
    this.a = sum;
  }
  private subb(v: number) {
    const a = this.a;
    const c = this.cy;
    const borrow = a < v + c ? 1 : 0;
    this.setAc((a & 0xf) < (v & 0xf) + c ? 1 : 0);
    const b6 = (a & 0x7f) < (v & 0x7f) + c ? 1 : 0;
    this.cy = borrow;
    this.setOv(borrow ^ b6);
    this.a = a - v - c;
  }
  private cjne(left: number, right: number, off: number) {
    this.cy = left < right ? 1 : 0;
    if (left !== right) this.rel(off);
  }

  // --- execution -----------------------------------------------------------
  /** Executes one instruction (or takes one interrupt). Returns the machine cycles used. */
  step(): number {
    if (this.halted) { this.advance(1, [0, 0, 0]); return 1; }
    // Timers see the control registers as they were when the instruction began: starting a timer
    // takes effect from the next instruction.
    const ctl = [this.sfr[SFR.TCON - 0x80]!, this.sfr[SFR.TMOD - 0x80]!, this.sfr[SFR.T2CON - 0x80]!] as const;
    const irq = this.takeInterrupt();
    const n = irq ? 2 : this.exec();
    this.advance(n, ctl);
    return n;
  }

  private exec(): number {
    const op = this.fetch();
    const lo = op & 7;
    const ri = op & 1;
    switch (op) {
      case 0x00: return 1;
      case 0x02: this.pc = this.fetch16(); return 2;
      case 0x03: this.a = (this.a >> 1) | ((this.a & 1) << 7); return 1;
      case 0x04: this.a = this.a + 1; return 1;
      case 0x05: { const d = this.fetch(); this.wr(d, this.rd(d, true) + 1); return 1; }
      case 0x10: { const bit = this.fetch(); const off = this.fetch(); if (this.bitRd(bit, true)) { this.bitWr(bit, 0); this.rel(off); } return 2; }
      case 0x12: { const t = this.fetch16(); this.push(this.pc); this.push(this.pc >> 8); this.pc = t; return 2; }
      case 0x13: { const c = this.cy; this.cy = this.a & 1; this.a = (this.a >> 1) | (c << 7); return 1; }
      case 0x14: this.a = this.a - 1; return 1;
      case 0x15: { const d = this.fetch(); this.wr(d, this.rd(d, true) - 1); return 1; }
      case 0x20: { const bit = this.fetch(); const off = this.fetch(); if (this.bitRd(bit)) this.rel(off); return 2; }
      case 0x22: { const hi = this.pop(); const l = this.pop(); this.pc = (hi << 8) | l; return 2; }
      case 0x23: this.a = (this.a << 1) | (this.a >> 7); return 1;
      case 0x24: this.add(this.fetch(), 0); return 1;
      case 0x25: this.add(this.rd(this.fetch()), 0); return 1;
      case 0x30: { const bit = this.fetch(); const off = this.fetch(); if (!this.bitRd(bit)) this.rel(off); return 2; }
      case 0x32: { const hi = this.pop(); const l = this.pop(); this.pc = (hi << 8) | l; this.inService.pop(); return 2; }
      case 0x33: { const c = this.cy; this.cy = this.a >> 7; this.a = (this.a << 1) | c; return 1; }
      case 0x34: this.add(this.fetch(), this.cy); return 1;
      case 0x35: this.add(this.rd(this.fetch()), this.cy); return 1;
      case 0x40: { const off = this.fetch(); if (this.cy) this.rel(off); return 2; }
      case 0x42: { const d = this.fetch(); this.wr(d, this.rd(d, true) | this.a); return 1; }
      case 0x43: { const d = this.fetch(); const i = this.fetch(); this.wr(d, this.rd(d, true) | i); return 2; }
      case 0x44: this.a = this.a | this.fetch(); return 1;
      case 0x45: this.a = this.a | this.rd(this.fetch()); return 1;
      case 0x50: { const off = this.fetch(); if (!this.cy) this.rel(off); return 2; }
      case 0x52: { const d = this.fetch(); this.wr(d, this.rd(d, true) & this.a); return 1; }
      case 0x53: { const d = this.fetch(); const i = this.fetch(); this.wr(d, this.rd(d, true) & i); return 2; }
      case 0x54: this.a = this.a & this.fetch(); return 1;
      case 0x55: this.a = this.a & this.rd(this.fetch()); return 1;
      case 0x60: { const off = this.fetch(); if (this.a === 0) this.rel(off); return 2; }
      case 0x62: { const d = this.fetch(); this.wr(d, this.rd(d, true) ^ this.a); return 1; }
      case 0x63: { const d = this.fetch(); const i = this.fetch(); this.wr(d, this.rd(d, true) ^ i); return 2; }
      case 0x64: this.a = this.a ^ this.fetch(); return 1;
      case 0x65: this.a = this.a ^ this.rd(this.fetch()); return 1;
      case 0x70: { const off = this.fetch(); if (this.a !== 0) this.rel(off); return 2; }
      case 0x72: this.cy = this.cy | this.bitRd(this.fetch()); return 2;
      case 0x73: this.pc = (this.dptr + this.a) & 0xffff; return 2;
      case 0x74: this.a = this.fetch(); return 1;
      case 0x75: { const d = this.fetch(); this.wr(d, this.fetch()); return 2; }
      case 0x80: this.rel(this.fetch()); return 2;
      case 0x82: this.cy = this.cy & this.bitRd(this.fetch()); return 2;
      case 0x83: { this.a = this.code[(this.pc + this.a) & 0xffff]!; return 2; }
      case 0x84: {
        if (this.b === 0) { this.setOv(1); this.cy = 0; return 4; }
        const q = Math.floor(this.a / this.b); const r = this.a % this.b;
        this.a = q; this.b = r; this.setOv(0); this.cy = 0; return 4;
      }
      case 0x85: { const src = this.fetch(); const dst = this.fetch(); this.wr(dst, this.rd(src)); return 2; }
      case 0x90: this.dptr = this.fetch16(); return 2;
      case 0x92: this.bitWr(this.fetch(), this.cy); return 2;
      case 0x93: this.a = this.code[(this.dptr + this.a) & 0xffff]!; return 2;
      case 0x94: this.subb(this.fetch()); return 1;
      case 0x95: this.subb(this.rd(this.fetch())); return 1;
      case 0xa0: this.cy = this.cy | (this.bitRd(this.fetch()) ^ 1); return 2;
      case 0xa2: this.cy = this.bitRd(this.fetch()); return 1;
      case 0xa3: this.dptr = this.dptr + 1; return 2;
      case 0xa4: { const p = this.a * this.b; this.a = p; this.b = p >> 8; this.cy = 0; this.setOv(p > 0xff ? 1 : 0); return 4; }
      case 0xa5: this.halted = true; return 1; // the one reserved opcode
      case 0xb0: this.cy = this.cy & (this.bitRd(this.fetch()) ^ 1); return 2;
      case 0xb2: { const bit = this.fetch(); this.bitWr(bit, this.bitRd(bit, true) ^ 1); return 1; }
      case 0xb3: this.cy = this.cy ^ 1; return 1;
      case 0xb4: { const imm = this.fetch(); this.cjne(this.a, imm, this.fetch()); return 2; }
      case 0xb5: { const d = this.rd(this.fetch()); this.cjne(this.a, d, this.fetch()); return 2; }
      case 0xc0: { const d = this.fetch(); this.push(this.rd(d)); return 2; }
      case 0xc2: this.bitWr(this.fetch(), 0); return 1;
      case 0xc3: this.cy = 0; return 1;
      case 0xc4: this.a = ((this.a << 4) | (this.a >> 4)); return 1;
      case 0xc5: { const d = this.fetch(); const t = this.rd(d, true); this.wr(d, this.a); this.a = t; return 1; }
      case 0xd0: { const d = this.fetch(); this.wr(d, this.pop()); return 2; }
      case 0xd2: this.bitWr(this.fetch(), 1); return 1;
      case 0xd3: this.cy = 1; return 1;
      case 0xd4: {
        let a = this.a; let c = this.cy;
        if ((a & 0xf) > 9 || this.ac) { a += 6; if (a > 0xff) c = 1; }
        if ((((a & 0xff) >> 4) > 9) || c) { a += 0x60; if (a > 0xff) c = 1; }
        this.a = a; this.cy = c; return 1;
      }
      case 0xd5: { const d = this.fetch(); const off = this.fetch(); const v = (this.rd(d, true) - 1) & 0xff; this.wr(d, v); if (v !== 0) this.rel(off); return 2; }
      case 0xe0: this.a = this.xram[this.dptr]!; return 2;
      case 0xe4: this.a = 0; return 1;
      case 0xe5: this.a = this.rd(this.fetch()); return 1;
      case 0xf0: this.xram[this.dptr] = this.a; return 2;
      case 0xf4: this.a = ~this.a; return 1;
      case 0xf5: this.wr(this.fetch(), this.a); return 1;
    }
    // AJMP / ACALL: aaa0 0001 / aaa1 0001
    if ((op & 0x0f) === 0x01) {
      const lowByte = this.fetch();
      const target = (this.pc & 0xf800) | ((op >> 5) << 8) | lowByte;
      if (op & 0x10) { this.push(this.pc); this.push(this.pc >> 8); }
      this.pc = target;
      return 2;
    }
    // MOVX @Ri: E2/E3 (read), F2/F3 (write), high address from P2
    if ((op & 0xfe) === 0xe2) { this.a = this.xram[(this.sfr[SFR.P2 - 0x80]! << 8) | this.iram[this.reg(ri)]!]!; return 2; }
    if ((op & 0xfe) === 0xf2) { this.xram[(this.sfr[SFR.P2 - 0x80]! << 8) | this.iram[this.reg(ri)]!] = this.a; return 2; }

    // Rn / @Ri families: the low 3 bits pick the register, the high nibble the operation.
    const hi = op >> 4;
    const isInd = (op & 0x0f) === 0x06 || (op & 0x0f) === 0x07;
    const isReg = (op & 0x08) !== 0;
    if (!isInd && !isReg) throw new Error(`mcs51: unhandled opcode 0x${op.toString(16)}`);
    const get = () => (isInd ? this.ind(ri) : this.iram[this.reg(lo)]!);
    const set = (v: number) => (isInd ? this.setInd(ri, v) : void (this.iram[this.reg(lo)] = v & 0xff));
    switch (hi) {
      case 0x0: set(get() + 1); return 1;
      case 0x1: set(get() - 1); return 1;
      case 0x2: this.add(get(), 0); return 1;
      case 0x3: this.add(get(), this.cy); return 1;
      case 0x4: this.a = this.a | get(); return 1;
      case 0x5: this.a = this.a & get(); return 1;
      case 0x6: this.a = this.a ^ get(); return 1;
      case 0x7: set(this.fetch()); return 1;
      case 0x8: { const d = this.fetch(); this.wr(d, get()); return 2; }
      case 0x9: this.subb(get()); return 1;
      case 0xa: set(this.rd(this.fetch())); return 2;
      case 0xb: { const imm = this.fetch(); this.cjne(get(), imm, this.fetch()); return 2; }
      case 0xc: { const t = get(); set(this.a); this.a = t; return 1; }
      case 0xd:
        if (isInd) { const t = get(); set((t & 0xf0) | (this.a & 0x0f)); this.a = (this.a & 0xf0) | (t & 0x0f); return 1; } // XCHD
        { const off = this.fetch(); const v = (get() - 1) & 0xff; set(v); if (v !== 0) this.rel(off); return 2; } // DJNZ Rn
      case 0xe: this.a = get(); return 1;
      case 0xf: set(this.a); return 1;
    }
    throw new Error(`mcs51: unhandled opcode 0x${op.toString(16)}`);
  }

  // --- timers, serial, interrupts -------------------------------------------
  private advance(n: number, ctl: readonly [number, number, number]) {
    this.cycles += n;
    if (this.txCountdown > 0 && (this.txCountdown -= n) <= 0) {
      this.txCountdown = 0;
      this.sfr[SFR.SCON - 0x80] = this.sfr[SFR.SCON - 0x80]! | 0x02; // TI
    }
    for (let i = 0; i < n; i++) this.tickTimers(ctl);
  }

  private tickTimers([tcon, tmod, t2]: readonly [number, number, number]) {
    for (const t of [0, 1] as const) {
      const run = (tcon >> (t === 0 ? 4 : 6)) & 1;
      const counter = (tmod >> (t === 0 ? 2 : 6)) & 1; // C/T: counts a pin we don't drive
      const gate = (tmod >> (t === 0 ? 3 : 7)) & 1;
      const intPin = (this.portIn[3]! >> (t === 0 ? 2 : 3)) & 1;
      if (!run || counter || (gate && !intPin)) continue;
      const mode = (tmod >> (t === 0 ? 0 : 4)) & 3;
      const tl = SFR.TL0 + t, th = SFR.TH0 + t;
      const flag = t === 0 ? 0x20 : 0x80;
      const L = tl - 0x80, H = th - 0x80;
      if (mode === 0) {
        const v = (((this.sfr[H]! << 5) | (this.sfr[L]! & 0x1f)) + 1) & 0x1fff;
        this.sfr[L] = (this.sfr[L]! & 0xe0) | (v & 0x1f);
        this.sfr[H] = v >> 5;
        if (v === 0) this.sfr[SFR.TCON - 0x80] = this.sfr[SFR.TCON - 0x80]! | flag;
      } else if (mode === 1) {
        const v = (((this.sfr[H]! << 8) | this.sfr[L]!) + 1) & 0xffff;
        this.sfr[L] = v & 0xff; this.sfr[H] = v >> 8;
        if (v === 0) this.sfr[SFR.TCON - 0x80] = this.sfr[SFR.TCON - 0x80]! | flag;
      } else if (mode === 2) {
        const v = (this.sfr[L]! + 1) & 0xff;
        if (v === 0) { this.sfr[L] = this.sfr[H]!; this.sfr[SFR.TCON - 0x80] = this.sfr[SFR.TCON - 0x80]! | flag; } else this.sfr[L] = v;
      } else if (t === 0) {
        // Mode 3: TL0 is an 8-bit timer on TR0, TH0 one on TR1 (using TF1).
        const l = (this.sfr[L]! + 1) & 0xff;
        this.sfr[L] = l;
        if (l === 0) this.sfr[SFR.TCON - 0x80] = this.sfr[SFR.TCON - 0x80]! | 0x20;
      }
    }
    // Timer 0 mode 3 lends TH0 to TR1/TF1.
    if ((tmod & 3) === 3 && (tcon & 0x40)) {
      const h = (this.sfr[SFR.TH0 - 0x80]! + 1) & 0xff;
      this.sfr[SFR.TH0 - 0x80] = h;
      if (h === 0) this.sfr[SFR.TCON - 0x80] = this.sfr[SFR.TCON - 0x80]! | 0x80;
    }
    // Timer 2 (8052): 16-bit auto-reload from RCAP2 when TR2 is set and it isn't in capture/baud mode.
    if ((t2 & 0x04) && !(t2 & 0x01) && !(t2 & 0x02) && !(t2 & 0x30)) {
      const v = (((this.sfr[SFR.TH2 - 0x80]! << 8) | this.sfr[SFR.TL2 - 0x80]!) + 1) & 0xffff;
      if (v === 0) {
        this.sfr[SFR.TL2 - 0x80] = this.sfr[SFR.RCAP2L - 0x80]!;
        this.sfr[SFR.TH2 - 0x80] = this.sfr[SFR.RCAP2H - 0x80]!;
        this.sfr[SFR.T2CON - 0x80] = this.sfr[SFR.T2CON - 0x80]! | 0x80; // TF2
      } else {
        this.sfr[SFR.TL2 - 0x80] = v & 0xff;
        this.sfr[SFR.TH2 - 0x80] = v >> 8;
      }
    }
  }

  /** Vectors if an enabled interrupt is pending and not blocked. Returns true if one was taken. */
  private takeInterrupt(): boolean {
    const ie = this.sfr[SFR.IE - 0x80]!;
    if (!(ie & 0x80)) return false;
    const ip = this.sfr[SFR.IP - 0x80]!;
    const tcon = this.sfr[SFR.TCON - 0x80]!;
    const scon = this.sfr[SFR.SCON - 0x80]!;
    const t2 = this.sfr[SFR.T2CON - 0x80]!;
    // In natural priority order: EX0, T0, EX1, T1, serial, T2.
    const sources = [
      { en: ie & 0x01, pend: tcon & 0x02, vec: 0x03, pri: ip & 0x01, clear: () => void (this.sfr[SFR.TCON - 0x80] = tcon & ~0x02) },
      { en: ie & 0x02, pend: tcon & 0x20, vec: 0x0b, pri: ip & 0x02, clear: () => void (this.sfr[SFR.TCON - 0x80] = tcon & ~0x20) },
      { en: ie & 0x04, pend: tcon & 0x08, vec: 0x13, pri: ip & 0x04, clear: () => void (this.sfr[SFR.TCON - 0x80] = tcon & ~0x08) },
      { en: ie & 0x08, pend: tcon & 0x80, vec: 0x1b, pri: ip & 0x08, clear: () => void (this.sfr[SFR.TCON - 0x80] = tcon & ~0x80) },
      { en: ie & 0x10, pend: scon & 0x03, vec: 0x23, pri: ip & 0x10, clear: () => undefined }, // RI/TI are cleared by software
      { en: ie & 0x20, pend: t2 & 0xc0, vec: 0x2b, pri: ip & 0x20, clear: () => undefined }, // TF2/EXF2 are cleared by software
    ];
    const current = this.inService.length ? Math.max(...this.inService) : -1;
    for (const level of [1, 0]) {
      if (level <= current) break;
      const s = sources.find((x) => x.en && x.pend && (x.pri ? 1 : 0) === level);
      if (s) {
        s.clear();
        this.push(this.pc);
        this.push(this.pc >> 8);
        this.pc = s.vec;
        this.inService.push(level);
        return true;
      }
    }
    return false;
  }

  /** Load Intel HEX (as sdcc's .ihx and most assemblers write it) into code memory. */
  loadHex(text: string) {
    this.code.fill(0xff);
    let upper = 0;
    let eof = false;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      if (!/^:([0-9a-fA-F]{2})+$/.test(line)) throw new Error("Not an Intel HEX file");
      const b = Uint8Array.from(line.slice(1).match(/../g)!.map((h) => parseInt(h, 16)));
      if (b.reduce((s, v) => (s + v) & 0xff, 0) !== 0) throw new Error("HEX checksum error");
      const len = b[0]!;
      const addr = (b[1]! << 8) | b[2]!;
      if (b[3] === 0) {
        for (let i = 0; i < len; i++) {
          const at = upper + addr + i;
          if (at > 0xffff) throw new Error("This program is larger than the 8051's 64 KB code space");
          this.code[at] = b[4 + i]!;
        }
      } else if (b[3] === 1) { eof = true; break; }
      else if (b[3] === 2) upper = ((b[4]! << 8) | b[5]!) * 16;
      else if (b[3] === 4) upper = ((b[4]! << 8) | b[5]!) * 65536;
    }
    if (!eof) throw new Error("The HEX file has no end-of-file record");
    this.reset();
  }
}

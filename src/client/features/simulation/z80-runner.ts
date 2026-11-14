import { LineBuffer, frameLoop, type Engine, type EngineHandlers, type PinSnapshot } from "./engine.js";
import { loadHex } from "./avr-runner.js";
import { Z80 } from "./z80-core.js";

export const Z80_PINS = Array.from({ length: 8 }, (_, b) => `OUT${b}`);

/**
 * An RC2014-style Z80 computer: ROM $0000-$7FFF, RAM $8000-$FFFF, a 68B50
 * ACIA at I/O ports $80 (status/control) and $81 (data) for serial, and the
 * digital I/O module at port $00 (8 outputs; inputs read as 0). Accepts a ROM
 * image (.bin/.rom at $0000) or Intel HEX. Other Z80 machines (ZX Spectrum,
 * MSX, TRS-80, CP/M systems) have different hardware and are not modelled.
 */
export class Z80Runner implements Engine {
  readonly pinNames = Z80_PINS;
  readonly serialLabel = "Serial (68B50 ACIA)";
  readonly toggles: Record<string, number> = {};
  speed = 1;
  readonly cpu: Z80;
  readonly mem = new Uint8Array(0x10000);
  out = 0;
  private loop;
  private hz: number;
  private prev: PinSnapshot;

  constructor(artifact: Uint8Array, kind: "bin" | "hex", clockHz: number | null, private handlers: EngineHandlers) {
    this.hz = clockHz && clockHz > 0 ? clockHz : 7_372_800; // the RC2014's standard clock
    if (kind === "hex") loadHex(new TextDecoder().decode(artifact), this.mem);
    else {
      if (artifact.length > 0x8000) throw new Error(`The ROM image is ${artifact.length} bytes; this machine's ROM is 32 KB ($0000-$7FFF).`);
      this.mem.set(artifact, 0);
    }
    const serial = new LineBuffer(handlers.onSerial);
    this.cpu = new Z80({
      read: (a) => this.mem[a]!,
      write: (a, v) => { if (a >= 0x8000) this.mem[a] = v; }, // ROM is read-only
      input: (port) => {
        const p = port & 0xff;
        if (p === 0x80) return 0x02; // ACIA status: transmit data register empty, nothing received
        return p === 0x00 ? 0x00 : 0xff;
      },
      output: (port, v) => {
        const p = port & 0xff;
        if (p === 0x81) serial.push(v);
        else if (p === 0x00) { this.out = v; this.pinsChanged(); }
      },
    });
    this.cpu.reset();
    this.prev = this.snapshot();
    handlers.onPins(this.prev);
    this.loop = frameLoop((s) => this.advance(s), () => this.speed);
  }
  private snapshot(): PinSnapshot {
    const out: PinSnapshot = {};
    for (let b = 0; b < 8; b++) out[`OUT${b}`] = (this.out >> b) & 1 ? "high" : "low";
    return out;
  }
  private pinsChanged() {
    const snap = this.snapshot();
    for (const k of Z80_PINS) if (this.prev[k] !== snap[k]) this.toggles[k] = (this.toggles[k] ?? 0) + 1;
    this.prev = snap;
    this.handlers.onPins(snap);
  }
  get seconds() { return this.cpu.cycles / this.hz; }
  get running() { return this.loop.running; }
  advance(s: number) {
    const target = this.cpu.cycles + s * this.hz;
    while (this.cpu.cycles < target && !this.cpu.stuck) {
      if (this.cpu.halted && !this.cpu.iff1) { this.cpu.cycles = target; break; } // HALT with interrupts off: stopped for good
      this.cpu.step();
    }
    if (this.cpu.stuck) this.loop.stop();
  }
  start() { this.loop.start(); }
  stop() { this.loop.stop(); }
}

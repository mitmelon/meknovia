import { LineBuffer, frameLoop, type Engine, type EngineHandlers, type PinSnapshot } from "./engine.js";
import { loadHex } from "./avr-runner.js";
import { Mos6502 } from "./mos6502-core.js";

export const MOS6502_PINS = [...Array.from({ length: 8 }, (_, b) => `PA${b}`), ...Array.from({ length: 8 }, (_, b) => `PB${b}`)];

/** The machine this emulates: the widely built "Ben Eater" 6502 breadboard computer. */
export const MOS6502_MEMORY_MAP = {
  ram: [0x0000, 0x3fff],
  acia: 0x5000, // 6551: data, status, command, control
  via: 0x6000, // 6522: ORB, ORA, DDRB, DDRA (timers and shift register not emulated)
  rom: [0x8000, 0xffff],
} as const;

/**
 * A 6502 computer in the browser: RAM at $0000-$3FFF, a 6551 ACIA at $5000
 * (serial out), a 6522 VIA at $6000 (ports A and B), ROM at $8000-$FFFF.
 * Accepts a ROM image (.bin, placed so it ends at $FFFF, where the vectors are) or
 * an Intel HEX file. Other 6502 machines (C64, Apple II, NES) have different
 * hardware and are not modelled; VIA timers and interrupts are not emulated.
 */
export class Mos6502Runner implements Engine {
  readonly pinNames = MOS6502_PINS;
  readonly serialLabel = "Serial (6551 ACIA)";
  readonly toggles: Record<string, number> = {};
  speed = 1;
  readonly cpu: Mos6502;
  readonly ram = new Uint8Array(0x4000);
  readonly rom = new Uint8Array(0x8000);
  /** VIA registers: ORB, ORA, DDRB, DDRA. */
  readonly via = new Uint8Array(16);
  private loop;
  private hz: number;
  private prev: PinSnapshot;

  constructor(artifact: Uint8Array, kind: "bin" | "hex", clockHz: number | null, private handlers: EngineHandlers) {
    this.hz = clockHz && clockHz > 0 ? clockHz : 1_000_000;
    if (kind === "hex") {
      const all = new Uint8Array(0x10000);
      loadHex(new TextDecoder().decode(artifact), all);
      this.ram.set(all.subarray(0, 0x4000));
      this.rom.set(all.subarray(0x8000));
    } else {
      if (artifact.length > 0x8000) throw new Error(`The ROM image is ${artifact.length} bytes; this machine's ROM is 32 KB ($8000-$FFFF).`);
      this.rom.set(artifact, 0x8000 - artifact.length); // ends at $FFFF, where the reset vector is
    }
    const serial = new LineBuffer(handlers.onSerial);
    this.cpu = new Mos6502({
      read: (a) => {
        if (a < 0x4000) return this.ram[a]!;
        if (a >= 0x8000) return this.rom[a - 0x8000]!;
        if (a >= 0x6000 && a < 0x6010) return this.via[a - 0x6000]!;
        if (a === 0x5001) return 0x10; // ACIA status: transmit register empty
        return 0xff; // unmapped: open bus
      },
      write: (a, v) => {
        if (a < 0x4000) this.ram[a] = v;
        else if (a >= 0x6000 && a < 0x6010) { this.via[a - 0x6000] = v; if (a - 0x6000 < 4) this.pinsChanged(); }
        else if (a === 0x5000) serial.push(v);
        // ROM and unmapped writes are ignored, as on the real board.
      },
    });
    this.cpu.reset();
    this.prev = this.snapshot();
    handlers.onPins(this.prev);
    this.loop = frameLoop((s) => this.advance(s), () => this.speed);
  }

  private snapshot(): PinSnapshot {
    const out: PinSnapshot = {};
    const [orb, ora, ddrb, ddra] = [this.via[0]!, this.via[1]!, this.via[2]!, this.via[3]!];
    for (let b = 0; b < 8; b++) {
      out[`PA${b}`] = (ddra >> b) & 1 ? ((ora >> b) & 1 ? "high" : "low") : "input";
      out[`PB${b}`] = (ddrb >> b) & 1 ? ((orb >> b) & 1 ? "high" : "low") : "input";
    }
    return out;
  }
  private pinsChanged() {
    const snap = this.snapshot();
    for (const k of MOS6502_PINS) if (this.prev[k] !== snap[k] && this.prev[k] !== "input" && snap[k] !== "input") this.toggles[k] = (this.toggles[k] ?? 0) + 1;
    this.prev = snap;
    this.handlers.onPins(snap);
  }
  get seconds() { return this.cpu.cycles / this.hz; }
  get running() { return this.loop.running; }
  /** Run for `s` simulated seconds (stops at an undocumented opcode). */
  advance(s: number) {
    const target = this.cpu.cycles + s * this.hz;
    while (this.cpu.cycles < target && !this.cpu.halted) this.cpu.step();
    if (this.cpu.halted) this.loop.stop();
  }
  start() { this.loop.start(); }
  stop() { this.loop.stop(); }
}

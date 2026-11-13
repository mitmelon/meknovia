import { LineBuffer, frameLoop, type Engine, type EngineHandlers, type PinSnapshot } from "./engine.js";
import { Mcs51 } from "./mcs51-core.js";

export const MCS51_PINS = [0, 1, 2, 3].flatMap((p) => Array.from({ length: 8 }, (_, b) => `P${p}.${b}`));

/**
 * An 8051/8052 running the built .hex / .ihx in the browser: instruction-level
 * CPU with the I/O ports, timers 0-2, the UART and interrupts. Ports show the
 * output latch, so "high" means the program wrote a 1 (a weak pull-up on a real
 * chip). Anything wired to the pins (keypads, LCDs, sensors) is not emulated.
 */
export class Mcs51Runner implements Engine {
  readonly pinNames = MCS51_PINS;
  readonly serialLabel = "Serial (UART)";
  readonly toggles: Record<string, number> = {};
  speed = 1;
  readonly cpu: Mcs51;
  private loop;
  private cyclesPerSecond: number;

  /** `clockHz` is the crystal frequency; one machine cycle is 12 clocks. */
  constructor(hex: string, clockHz: number | null, private handlers: EngineHandlers) {
    this.cyclesPerSecond = (clockHz && clockHz > 0 ? clockHz : 12_000_000) / 12;
    const lines = new LineBuffer(handlers.onSerial);
    this.cpu = new Mcs51({
      onPort: (port, value) => {
        const snap = this.snapshot();
        for (let b = 0; b < 8; b++) {
          const name = `P${port}.${b}`;
          const before = this.prev[name];
          if (before && before !== snap[name]) this.toggles[name] = (this.toggles[name] ?? 0) + 1;
        }
        void value;
        this.prev = snap;
        handlers.onPins(snap);
      },
      onSerialByte: (b) => lines.push(b),
    });
    this.cpu.loadHex(hex);
    this.prev = this.snapshot();
    handlers.onPins(this.prev);
    this.loop = frameLoop((s) => this.advance(s), () => this.speed);
  }
  private prev: PinSnapshot = {};

  private snapshot(): PinSnapshot {
    const out: PinSnapshot = {};
    for (let p = 0; p < 4; p++) {
      const v = this.cpu.port(p);
      for (let b = 0; b < 8; b++) out[`P${p}.${b}`] = (v >> b) & 1 ? "high" : "low";
    }
    return out;
  }
  get seconds() {
    return this.cpu.cycles / this.cyclesPerSecond;
  }
  get running() {
    return this.loop.running;
  }
  /** Run for `s` simulated seconds. */
  advance(s: number) {
    const target = this.cpu.cycles + s * this.cyclesPerSecond;
    while (this.cpu.cycles < target) this.cpu.step();
  }
  start() {
    this.loop.start();
  }
  stop() {
    this.loop.stop();
  }
}

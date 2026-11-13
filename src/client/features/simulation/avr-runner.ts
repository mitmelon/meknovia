import {
  AVRIOPort,
  AVRTimer,
  AVRUSART,
  CPU,
  PinState,
  avrInstruction,
  portBConfig,
  portCConfig,
  portDConfig,
  timer0Config,
  timer1Config,
  timer2Config,
  usart0Config,
} from "avr8js";
import type { Engine, PinSnapshot } from "./engine.js";

const FREQ = 16_000_000;
const FLASH_BYTES = 0x8000; // ATmega328P: 32 KB

/** Parse Intel HEX into a flash image. Throws on malformed records/checksums. */
export function loadHex(hex: string, target: Uint8Array): void {
  let upper = 0;
  for (const raw of hex.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line[0] !== ":") throw new Error("Not an Intel HEX file");
    const bytes = line.slice(1).match(/../g)!.map((b) => parseInt(b, 16));
    const sum = bytes.reduce((a, b) => (a + b) & 0xff, 0);
    if (sum !== 0) throw new Error("HEX checksum error");
    const [len, hi, lo, type] = bytes as [number, number, number, number];
    const data = bytes.slice(4, 4 + len);
    if (type === 0x00) {
      const addr = upper + ((hi << 8) | lo);
      if (addr + len > target.length) throw new Error("Firmware is larger than flash");
      target.set(data, addr);
    } else if (type === 0x04) {
      upper = ((data[0]! << 8) | data[1]!) << 16;
    } else if (type === 0x01) {
      break;
    }
  }
}

/** Arduino Uno/Nano pin label → (port, bit). */
const PIN_MAP: Record<string, ["B" | "C" | "D", number]> = {
  ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`D${i}`, ["D", i]])),
  ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`D${i + 8}`, ["B", i]])),
  ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`A${i}`, ["C", i]])),
};
export const UNO_PINS = Object.keys(PIN_MAP);

export type { PinSnapshot } from "./engine.js";

/**
 * Runs compiled ATmega328P firmware in the browser with avr8js: real
 * instruction-level emulation of the CPU, timers (so delay()/millis() work),
 * GPIO ports and USART0 (Serial). External parts (sensors, I2C, SPI, analog
 * inputs) are not emulated.
 */
export class AvrRunner implements Engine {
  readonly pinNames = UNO_PINS;
  readonly serialLabel = "Serial";
  private cpu: CPU;
  private ports: Record<"B" | "C" | "D", AVRIOPort>;
  private raf = 0;
  private lastTime = 0;
  private serialLine = "";
  running = false;
  speed = 1;
  toggles: Record<string, number> = {};

  constructor(
    hex: string,
    private onPins: (pins: PinSnapshot) => void,
    private onSerial: (line: string) => void,
  ) {
    const program = new Uint16Array(FLASH_BYTES / 2);
    loadHex(hex, new Uint8Array(program.buffer));
    this.cpu = new CPU(program);
    new AVRTimer(this.cpu, timer0Config);
    new AVRTimer(this.cpu, timer1Config);
    new AVRTimer(this.cpu, timer2Config);
    const usart = new AVRUSART(this.cpu, usart0Config, FREQ);
    usart.onByteTransmit = (b) => {
      const ch = String.fromCharCode(b);
      if (ch === "\n") {
        this.onSerial(this.serialLine.replace(/\r$/, ""));
        this.serialLine = "";
      } else if (this.serialLine.length < 500) this.serialLine += ch;
    };
    this.ports = { B: new AVRIOPort(this.cpu, portBConfig), C: new AVRIOPort(this.cpu, portCConfig), D: new AVRIOPort(this.cpu, portDConfig) };
    let prev: PinSnapshot = {};
    const emit = () => {
      const snap = this.snapshot();
      for (const [pin, v] of Object.entries(snap)) if (prev[pin] && prev[pin] !== v) this.toggles[pin] = (this.toggles[pin] ?? 0) + 1;
      prev = snap;
      this.onPins(snap);
    };
    for (const p of Object.values(this.ports)) p.addListener(emit);
  }

  snapshot(): PinSnapshot {
    const out: PinSnapshot = {};
    for (const [pin, [port, bit]] of Object.entries(PIN_MAP)) {
      const s = this.ports[port].pinState(bit);
      out[pin] = s === PinState.High ? "high" : s === PinState.Low ? "low" : "input";
    }
    return out;
  }

  get seconds() {
    return this.cpu.cycles / FREQ;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    const step = (now: number) => {
      if (!this.running) return;
      // Real-time pacing, capped so a background tab doesn't freeze the page on return.
      const dt = Math.min(0.05, (now - this.lastTime) / 1000) * this.speed;
      this.lastTime = now;
      const target = this.cpu.cycles + dt * FREQ;
      while (this.cpu.cycles < target) {
        avrInstruction(this.cpu);
        this.cpu.tick();
      }
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
}

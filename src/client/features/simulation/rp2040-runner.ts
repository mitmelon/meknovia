import { ConsoleLogger, GPIOPinState, LogLevel, Simulator, USBCDC, type RP2040 } from "rp2040js";
import { FlashError } from "../firmware/flash/common.js";
import { parseUf2 } from "../firmware/flash/uf2.js";
import { LineBuffer, frameLoop, type Engine, type EngineHandlers, type PinSnapshot } from "./engine.js";

const FLASH_BASE = 0x10000000;
const CYCLE_NANOS = 1e9 / 125_000_000; // 125 MHz system clock
const PIN_COUNT = 30;
export const RP2040_PINS = Array.from({ length: PIN_COUNT }, (_, i) => `GP${i}`);

/** Writes each UF2 block's payload at its target address into the emulated flash. */
export function loadUf2IntoFlash(uf2: Uint8Array, flash: Uint8Array): void {
  parseUf2(uf2); // validates every block first
  const v = new DataView(uf2.buffer, uf2.byteOffset, uf2.byteLength);
  for (let o = 0; o < uf2.length; o += 512) {
    const addr = v.getUint32(o + 12, true);
    const size = v.getUint32(o + 16, true);
    const at = addr - FLASH_BASE;
    if (at < 0 || at + size > flash.length) throw new FlashError("BAD_IMAGE", `The UF2 file writes outside the Pico's flash (0x${addr.toString(16)}).`);
    flash.set(uf2.subarray(o + 32, o + 32 + size), at);
  }
}

/**
 * Raspberry Pi Pico (RP2040) in the browser with rp2040js: the dual-core
 * Cortex-M0+ is emulated instruction by instruction with GPIO, timers, UART0/1
 * and USB serial (what Serial.print uses on a Pico). Parts connected to the
 * pins (sensors, displays on I2C/SPI, analog inputs) are not emulated.
 */
export class Rp2040Runner implements Engine {
  readonly pinNames = RP2040_PINS;
  readonly serialLabel = "Serial (USB and UART)";
  readonly toggles: Record<string, number> = {};
  speed = 1;
  private sim: Simulator;
  private mcu: RP2040;
  private loop;
  private prev: PinSnapshot = {};

  constructor(uf2: Uint8Array, bootrom: Uint32Array, private handlers: EngineHandlers) {
    this.sim = new Simulator();
    const mcu = this.sim.rp2040;
    this.mcu = mcu;
    mcu.logger = new ConsoleLogger(LogLevel.Error); // the emulator is chatty at its default level
    mcu.loadBootrom(bootrom);
    loadUf2IntoFlash(uf2, mcu.flash);
    const lines = new LineBuffer(handlers.onSerial);
    for (const u of mcu.uart) u.onByte = (b) => lines.push(b);
    const cdc = new USBCDC(mcu.usbCtrl);
    cdc.onSerialData = (bytes) => bytes.forEach((b) => lines.push(b));
    for (const pin of mcu.gpio.slice(0, PIN_COUNT)) pin.addListener(() => this.emit());
    mcu.core.PC = FLASH_BASE; // run the second-stage loader first, as the boot ROM would
    this.loop = frameLoop((s) => this.advance(s), () => this.speed);
  }

  private snapshot(): PinSnapshot {
    const out: PinSnapshot = {};
    this.mcu.gpio.slice(0, PIN_COUNT).forEach((p, i) => {
      const s = p.value;
      const v = s === GPIOPinState.High ? "high" : s === GPIOPinState.Low ? "low" : "input";
      out[`GP${i}`] = v;
      out[`GPIO${i}`] = v; // both spellings appear in circuit files
    });
    return out;
  }
  private emit() {
    const snap = this.snapshot();
    for (const [pin, v] of Object.entries(snap)) if (this.prev[pin] && this.prev[pin] !== v) this.toggles[pin] = (this.toggles[pin] ?? 0) + 1;
    this.prev = snap;
    this.handlers.onPins(snap);
  }

  get seconds() {
    return this.sim.clock.nanos / 1e9;
  }
  get running() {
    return this.loop.running;
  }

  /** Run for `s` simulated seconds. */
  advance(s: number): void {
    const { core } = this.mcu;
    const { clock } = this.sim;
    const target = clock.nanos + s * 1e9;
    while (clock.nanos < target) {
      if (core.waiting) {
        // Asleep until the next timer event: jump straight to it (or to the end of this slice).
        const next = clock.nanosToNextAlarm;
        clock.tick(Math.max(next > 0 ? Math.min(next, target - clock.nanos) : target - clock.nanos, CYCLE_NANOS));
      } else {
        clock.tick(core.executeInstruction() * CYCLE_NANOS);
      }
    }
  }
  start() {
    this.loop.start();
  }
  stop() {
    this.loop.stop();
  }
}

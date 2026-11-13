/**
 * What the Simulation panel needs from an emulator, whichever chip it is.
 * Each engine runs the built artifact for real (instruction by instruction);
 * what it does NOT model (analog parts, sensors, buses to outside chips) is
 * stated by `emulatorFor` in @meknovia/shared.
 */
export interface PinSnapshot {
  [pin: string]: "high" | "low" | "input";
}
export interface EngineHandlers {
  onPins(pins: PinSnapshot): void;
  /** One complete line of serial output. */
  onSerial(line: string): void;
}
export interface Engine {
  /** Pin names as the circuit file refers to them (mcuPin), e.g. D13, GP25, P1.0. */
  readonly pinNames: string[];
  /** Serial label for the console ("Serial", "UART / USB serial"…). */
  readonly serialLabel: string;
  speed: number;
  readonly running: boolean;
  /** Times each pin changed state since start. */
  readonly toggles: Record<string, number>;
  /** Simulated seconds since reset. */
  readonly seconds: number;
  start(): void;
  stop(): void;
}

/** Collects bytes into lines, ending on \n and dropping \r. */
export class LineBuffer {
  private line = "";
  constructor(private emit: (line: string) => void) {}
  push(byte: number) {
    if (byte === 10) {
      this.emit(this.line.replace(/\r$/, ""));
      this.line = "";
    } else if (this.line.length < 500) this.line += String.fromCharCode(byte);
  }
}

/** Real-time pacing shared by the engines: call `advance(seconds)` from a frame loop. */
export function frameLoop(advance: (simSeconds: number) => void, getSpeed: () => number) {
  let raf = 0;
  let last = 0;
  let on = false;
  const step = (now: number) => {
    if (!on) return;
    // Capped so a background tab doesn't freeze the page when it returns.
    advance(Math.min(0.05, (now - last) / 1000) * getSpeed());
    last = now;
    raf = requestAnimationFrame(step);
  };
  return {
    start() {
      if (on) return;
      on = true;
      last = performance.now();
      raf = requestAnimationFrame(step);
    },
    stop() {
      on = false;
      cancelAnimationFrame(raf);
    },
    get running() {
      return on;
    },
  };
}

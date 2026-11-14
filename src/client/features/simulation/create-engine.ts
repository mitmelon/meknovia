import { AvrRunner } from "./avr-runner.js";
import type { Engine, EngineHandlers } from "./engine.js";

export interface EngineInput {
  /** The built file's bytes. */
  artifact: Uint8Array;
  /** File name of the artifact, which tells ROM images from Intel HEX. */
  artifactName?: string | null;
  /** Crystal / core clock from build.json, if the agent found it. */
  clockHz: number | null;
}

/** Starts the emulator `emulatorFor` picked. Heavy engines load on demand. */
export async function createEngine(engine: string, input: EngineInput, handlers: EngineHandlers): Promise<Engine> {
  const text = () => new TextDecoder().decode(input.artifact);
  switch (engine) {
    case "avr8js":
      return new AvrRunner(text(), handlers.onPins, handlers.onSerial);
    case "rp2040js": {
      const [{ Rp2040Runner }, res] = await Promise.all([import("./rp2040-runner.js"), fetch("/emulators/rp2040-bootrom-b1.bin")]);
      if (!res.ok) throw new Error(`The RP2040 boot ROM couldn't be loaded (HTTP ${res.status}).`);
      const raw = new Uint8Array(await res.arrayBuffer());
      return new Rp2040Runner(input.artifact, new Uint32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), handlers);
    }
    case "mcs51": {
      const { Mcs51Runner } = await import("./mcs51-runner.js");
      return new Mcs51Runner(text(), input.clockHz, handlers);
    }
    case "mos6502": {
      const { Mos6502Runner } = await import("./mos6502-runner.js");
      return new Mos6502Runner(input.artifact, input.artifactName && /\.(hex|ihx)$/i.test(input.artifactName) ? "hex" : "bin", input.clockHz, handlers);
    }
    case "z80": {
      const { Z80Runner } = await import("./z80-runner.js");
      return new Z80Runner(input.artifact, input.artifactName && /\.(hex|ihx)$/i.test(input.artifactName) ? "hex" : "bin", input.clockHz, handlers);
    }
    default:
      throw new Error(`There is no emulator called ${engine}.`);
  }
}

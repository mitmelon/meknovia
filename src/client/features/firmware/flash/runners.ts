import type { FirmwareBuildConfig, FlashProtocol, FlashTarget } from "@meknovia/shared";
import { isAvrTarget } from "@meknovia/shared";
import { FlashError, type FlashProgress } from "./common.js";
import { parseIntelHex, type HexImage } from "./intel-hex.js";
import { flashStk500 } from "./stk500.js";
import { flashStk500v2 } from "./stk500v2.js";
import { flashAvr109, probeAvr109 } from "./avr109.js";
import { flashStm32 } from "./stm32.js";
import { flashUf2Drive, type DirLike } from "./uf2.js";
import { flashEsp } from "./esp.js";
import { WebSerialTransport } from "./web-serial-transport.js";

export interface UploadContext {
  protocol: FlashProtocol;
  target: FlashTarget;
  cfg: FirmwareBuildConfig;
  artifactName: string;
  /** The built file's bytes. */
  artifact: Uint8Array;
  onProgress: (p: FlashProgress) => void;
}
export type UploadOutcome =
  | { kind: "done"; message: string }
  /** The board was sent into its bootloader; the user has to start the upload again. */
  | { kind: "again"; message: string }
  | { kind: "cancelled" };

const isCancel = (e: unknown) => (e as { name?: string })?.name === "NotFoundError" || (e as { name?: string })?.name === "AbortError";

function toImage(ctx: UploadContext): HexImage {
  const name = ctx.artifactName.toLowerCase();
  if (name.endsWith(".hex")) return parseIntelHex(new TextDecoder().decode(ctx.artifact));
  if (name.endsWith(".bin") && ctx.target.flashBase != null) return { start: ctx.target.flashBase, data: ctx.artifact };
  throw new FlashError("BAD_IMAGE", `MEKNOVIA can't upload a ${ctx.artifactName.split(".").pop()} file with this method.`);
}

async function pickPort(): Promise<SerialPort> {
  if (!navigator.serial) throw new Error("This browser can't use USB serial devices. Use Chrome, Edge or Brave on a computer.");
  return navigator.serial.requestPort();
}

/** Runs one upload start to finish. Throws FlashError (or Error) with a message fit to show. */
export async function runUpload(ctx: UploadContext): Promise<UploadOutcome> {
  const { protocol, target, cfg } = ctx;
  if (!target.protocols.includes(protocol)) {
    throw new FlashError("UNSUPPORTED", `build.json says to use ${protocol}, but that doesn't fit the ${target.name}. Nothing was written.`);
  }
  try {
    switch (protocol) {
      case "stk500v1":
      case "stk500v2": {
        if (!isAvrTarget(target)) throw new FlashError("UNSUPPORTED", "Not an AVR target.");
        const image = toImage(ctx);
        const t = await WebSerialTransport.open(await pickPort(), cfg.flashing.baudRate ?? 115200);
        try {
          await (protocol === "stk500v1" ? flashStk500 : flashStk500v2)(t, image, target, ctx.onProgress);
        } finally {
          await t.close();
        }
        return { kind: "done", message: `Uploaded ${image.data.length.toLocaleString()} bytes to ${target.name} and read them back to check.` };
      }
      case "avr109": {
        if (!isAvrTarget(target)) throw new FlashError("UNSUPPORTED", "Not an AVR target.");
        const image = toImage(ctx);
        const port = await pickPort();
        const t = await WebSerialTransport.open(port, cfg.flashing.baudRate ?? 57600);
        let inBootloader = false;
        try {
          inBootloader = (await probeAvr109(t)) !== null;
          if (inBootloader) await flashAvr109(t, image, target, ctx.onProgress);
        } finally {
          await t.close();
        }
        if (inBootloader) return { kind: "done", message: `Uploaded ${image.data.length.toLocaleString()} bytes to ${target.name} and read them back to check.` };
        // A running sketch: opening and closing the port at 1200 baud makes these boards restart into the bootloader.
        await port.open({ baudRate: 1200 });
        await port.setSignals({ dataTerminalReady: false }).catch(() => undefined);
        await port.close();
        return { kind: "again", message: "The board is restarting into its bootloader. It appears as a new USB device for about 8 seconds. Press Upload again and choose that new port (it may be listed under a different name)." };
      }
      case "stm32-uart": {
        const image = toImage(ctx);
        const t = await WebSerialTransport.open(await pickPort(), cfg.flashing.baudRate ?? 115200, { parity: "even" });
        try {
          await flashStm32(t, image, target, ctx.onProgress);
        } finally {
          await t.close();
        }
        return { kind: "done", message: `Uploaded ${image.data.length.toLocaleString()} bytes to the ${target.name} and read them back. Set BOOT0 low and reset to run it on its own.` };
      }
      case "uf2-drive": {
        const picker = (window as unknown as { showDirectoryPicker?: (o: { mode: "readwrite" }) => Promise<DirLike> }).showDirectoryPicker;
        if (!picker) throw new Error("This browser can't write to a drive. Use Chrome, Edge or Brave on a computer, or drag the .uf2 file onto the drive yourself.");
        const dir = await picker.call(window, { mode: "readwrite" });
        await flashUf2Drive(dir, ctx.artifact, target, ctx.onProgress);
        return { kind: "done", message: "Copied to the drive. The board restarts by itself when the copy finishes. (A UF2 drive can't be read back, so this is not verified.)" };
      }
      case "esptool": {
        const port = await pickPort();
        await flashEsp(port, ctx.artifact, target, cfg.flashing.baudRate ?? 460800, ctx.onProgress);
        return { kind: "done", message: `Uploaded to the ${target.name} and checked the flash against its own MD5. It restarts by itself.` };
      }
    }
  } catch (err) {
    if (isCancel(err)) return { kind: "cancelled" };
    throw err;
  }
}

/** Does this build output suit the protocol? Returns why not, or null. */
export function artifactProblem(protocol: FlashProtocol, name: string | null): string | null {
  if (!name) return "Build the firmware first.";
  const n = name.toLowerCase();
  const ok =
    protocol === "uf2-drive" ? n.endsWith(".uf2")
    : protocol === "esptool" ? n.endsWith(".merged.bin")
    : protocol === "stm32-uart" ? n.endsWith(".hex") || n.endsWith(".bin")
    : n.endsWith(".hex");
  if (ok) return null;
  const need = protocol === "uf2-drive" ? "a .uf2 file" : protocol === "esptool" ? "a merged .bin image (bootloader + partitions + app; arduino-cli produces it)" : protocol === "stm32-uart" ? "a .hex or .bin file" : "a .hex file";
  return `The latest build produced ${name}, but this upload needs ${need}.`;
}

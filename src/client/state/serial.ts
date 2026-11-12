import { create } from "zustand";

/**
 * Live Web Serial connection (one at a time per browser tab).
 *
 * Web Serial works in Chromium-based browsers (Chrome, Edge, Brave, Opera) on
 * desktop, over HTTPS or localhost. Firefox and Safari don't support it.
 * The connection lives only in this tab; the server just stores device records.
 */

export type SerialStatus = "unsupported" | "idle" | "connecting" | "connected" | "error";

export interface SerialLine {
  t: number;
  dir: "rx" | "tx" | "sys";
  text: string;
}

const MAX_LINES = 2000;

interface SerialState {
  status: SerialStatus;
  error: string | null;
  port: SerialPort | null;
  info: SerialPortInfo | null;
  baudRate: number;
  projectId: string | null;
  lines: SerialLine[];
  /** Pick a port (browser prompt) and open it. Returns the port's USB info. */
  connect(projectId: string, baudRate: number): Promise<SerialPortInfo | null>;
  disconnect(): Promise<void>;
  send(text: string, lineEnding?: "\n" | "\r\n" | ""): Promise<void>;
  /** Pulse DTR/RTS to reset most Arduino/ESP boards. */
  reset(): Promise<void>;
  clear(): void;
  /** Last N characters of output, for sending to the assistant. */
  tail(chars: number): string;
}

const supported = () => typeof navigator !== "undefined" && "serial" in navigator;

let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
let readLoop: Promise<void> | null = null;

export const useSerial = create<SerialState>((set, get) => {
  const push = (dir: SerialLine["dir"], text: string) =>
    set((s) => {
      const lines = [...s.lines, { t: Date.now(), dir, text }];
      return { lines: lines.length > MAX_LINES ? lines.slice(-MAX_LINES) : lines };
    });

  async function startReading(port: SerialPort) {
    const decoder = new TextDecoder();
    let buffer = "";
    while (port.readable) {
      reader = port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split(/\r?\n/);
          buffer = parts.pop() ?? "";
          for (const p of parts) push("rx", p);
          // Flush partial lines that sit around (e.g. prompts without newline).
          if (buffer.length > 256) {
            push("rx", buffer);
            buffer = "";
          }
        }
      } catch (err) {
        push("sys", `Read error: ${(err as Error).message}`);
        break;
      } finally {
        reader.releaseLock();
        reader = null;
      }
    }
  }

  return {
    status: supported() ? "idle" : "unsupported",
    error: null,
    port: null,
    info: null,
    baudRate: 115200,
    projectId: null,
    lines: [],

    async connect(projectId, baudRate) {
      if (!navigator.serial) {
        set({ status: "unsupported" });
        return null;
      }
      if (get().port) await get().disconnect();
      set({ status: "connecting", error: null });
      try {
        const port = await navigator.serial.requestPort();
        await port.open({ baudRate });
        const info = port.getInfo();
        set({ port, info, baudRate, projectId, status: "connected" });
        push("sys", `Connected at ${baudRate} baud`);
        port.addEventListener("disconnect", () => {
          push("sys", "Device disconnected");
          set({ port: null, status: "idle" });
        });
        readLoop = startReading(port);
        return info;
      } catch (err) {
        const e = err as DOMException;
        // NotFoundError = the user closed the picker without choosing.
        if (e.name === "NotFoundError") {
          set({ status: "idle" });
          return null;
        }
        set({ status: "error", error: e.message || "Could not open the port (is it in use by another app?)" });
        return null;
      }
    },

    async disconnect() {
      const { port } = get();
      if (!port) return;
      try {
        await reader?.cancel();
        await readLoop;
        await port.close();
      } catch {
        /* port may already be gone */
      }
      push("sys", "Disconnected");
      set({ port: null, status: "idle" });
    },

    async send(text, lineEnding = "\n") {
      const { port } = get();
      if (!port?.writable) return;
      const writer = port.writable.getWriter();
      try {
        await writer.write(new TextEncoder().encode(text + lineEnding));
        push("tx", text);
      } finally {
        writer.releaseLock();
      }
    },

    async reset() {
      const { port } = get();
      if (!port) return;
      await port.setSignals({ dataTerminalReady: false, requestToSend: true });
      await new Promise((r) => setTimeout(r, 120));
      await port.setSignals({ dataTerminalReady: true, requestToSend: false });
      push("sys", "Reset pulse sent (DTR/RTS)");
    },

    clear: () => set({ lines: [] }),

    tail(chars) {
      const text = get()
        .lines.filter((l) => l.dir !== "sys")
        .map((l) => (l.dir === "tx" ? `> ${l.text}` : l.text))
        .join("\n");
      return text.slice(-chars);
    },
  };
});

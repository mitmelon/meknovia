import type { Transport } from "./stk500.js";

/** Transport over a Web Serial port. Opens the port itself and closes it with `close()`. */
export class WebSerialTransport implements Transport {
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  private writer: WritableStreamDefaultWriter<Uint8Array>;
  private buf: number[] = [];
  private constructor(private port: SerialPort) {
    this.reader = port.readable!.getReader();
    this.writer = port.writable!.getWriter();
  }
  static async open(port: SerialPort, baudRate: number, opts: { parity?: "none" | "even" } = {}): Promise<WebSerialTransport> {
    await port.open({ baudRate, dataBits: 8, stopBits: 1, parity: opts.parity ?? "none", flowControl: "none" });
    return new WebSerialTransport(port);
  }
  private pending: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;
  async read(n: number, timeoutMs: number): Promise<Uint8Array> {
    const deadline = Date.now() + timeoutMs;
    while (this.buf.length < n) {
      const left = deadline - Date.now();
      if (left <= 0) throw new Error("timeout");
      this.pending ??= this.reader.read();
      const timeout = new Promise<null>((r) => setTimeout(() => r(null), left));
      const got = await Promise.race([this.pending, timeout]);
      if (got === null) throw new Error("timeout");
      this.pending = null;
      if (got.done) throw new Error("The port was closed");
      if (got.value) this.buf.push(...got.value);
    }
    return Uint8Array.from(this.buf.splice(0, n));
  }
  async write(data: Uint8Array): Promise<void> {
    await this.writer.write(data);
  }
  async flush(): Promise<void> {
    // Anything that arrives in the next moments is stale (boot noise, an old reply).
    for (let i = 0; i < 5; i++) {
      this.pending ??= this.reader.read();
      const got = await Promise.race([this.pending, new Promise<null>((r) => setTimeout(() => r(null), 25))]);
      if (got === null) break;
      this.pending = null;
      if (got.done) break;
    }
    this.buf = [];
  }
  async resetIntoBootloader(): Promise<void> {
    // Boards with auto-reset wire DTR to the reset pin through a capacitor.
    await this.port.setSignals({ dataTerminalReady: false, requestToSend: false });
    await new Promise((r) => setTimeout(r, 250));
    await this.port.setSignals({ dataTerminalReady: true, requestToSend: true });
    await new Promise((r) => setTimeout(r, 60));
  }
  async close(): Promise<void> {
    try {
      await this.reader.cancel();
    } catch { /* already closed */ }
    try {
      this.reader.releaseLock();
      this.writer.releaseLock();
    } catch { /* ignore */ }
    try {
      await this.port.close();
    } catch { /* may already be gone */ }
  }
}

/** Pieces shared by every uploader. */
export interface Transport {
  write(data: Uint8Array): Promise<void>;
  /** Read exactly `n` bytes or throw a timeout error. */
  read(n: number, timeoutMs: number): Promise<Uint8Array>;
  /** Drop anything received but not read. */
  flush(): Promise<void>;
  /** Pulse DTR/RTS so the board restarts into its bootloader. */
  resetIntoBootloader(): Promise<void>;
}

export type FlashPhase = "prepare" | "sync" | "identify" | "erase" | "write" | "verify" | "done";
export interface FlashProgress {
  phase: FlashPhase;
  /** 0-1 within the phase. */
  fraction: number;
  message: string;
}

export class FlashError extends Error {
  constructor(public code: "NO_SYNC" | "WRONG_CHIP" | "TOO_BIG" | "PROTOCOL" | "VERIFY_FAILED" | "UNSUPPORTED" | "BAD_IMAGE", message: string) {
    super(message);
  }
}

/** Anything with read/write/flush: enough for protocols that don't reset the board themselves. */
export type SerialIO = Pick<Transport, "write" | "read" | "flush">;
export const hex = (v: number[] | Uint8Array) => [...v].map((x) => x.toString(16).padStart(2, "0")).join(" ");
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export type ProgressFn = (p: FlashProgress) => void;

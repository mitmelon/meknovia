import { createReadStream, createWriteStream, mkdirSync } from "node:fs";
import { rm, stat } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
import { assertStorageKey, type StorageAdapter } from "./types.js";


/**
 * Local disk storage. Used when no object storage is configured.
 * Every key is validated and resolved inside the root directory, so a key can
 * never escape it (path traversal).
 */
export class LocalDiskStorage implements StorageAdapter {
  readonly name = "local-disk";
  private root: string;

  constructor(rootDir: string) {
    this.root = resolve(rootDir);
  }

  private pathFor(key: string): string {
    assertStorageKey(key);
    const full = resolve(this.root, key);
    if (!full.startsWith(this.root + sep)) throw new Error("Storage key escapes the storage root");
    return full;
  }

  async put(key: string, source: Readable): Promise<void> {
    const full = this.pathFor(key);
    // Synchronous on purpose: the pipeline must attach to `source` in this
    // tick, or an error emitted while we wait (e.g. size limit) is unhandled.
    mkdirSync(dirname(full), { recursive: true });
    try {
      await pipeline(source, createWriteStream(full, { flags: "wx" }));
    } catch (err) {
      await rm(full, { force: true });
      throw err;
    }
  }

  async size(key: string): Promise<number | null> {
    try {
      return (await stat(this.pathFor(key))).size;
    } catch {
      return null;
    }
  }

  read(key: string, range?: { start: number; end: number }): Readable {
    return createReadStream(this.pathFor(key), range);
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }

  async deletePrefix(prefix: string): Promise<void> {
    await rm(this.pathFor(prefix), { recursive: true, force: true });
  }
}

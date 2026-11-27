import type { Readable } from "node:stream";

/**
 * Binary storage for uploads and generated files. MongoDB stores only the key.
 * Implementations: LocalDiskStorage and S3Storage (any S3-compatible service).
 */
export interface StorageAdapter {
  readonly name: string;
  /** Write a stream to `key`. Fails if the key already exists. */
  put(key: string, source: Readable): Promise<void>;
  /** Size in bytes, or null if missing. */
  size(key: string): Promise<number | null>;
  /** Read the whole object, or an inclusive byte range. */
  read(key: string, range?: { start: number; end: number }): Readable;
  delete(key: string): Promise<void>;
  /** Delete every object under a key prefix (e.g. a whole project). */
  deletePrefix(prefix: string): Promise<void>;
}

/** Storage keys are server-generated: segments of [a-z0-9._-] only. Every adapter checks them. */
const KEY_PATTERN = /^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*)*$/i;
export function assertStorageKey(key: string): void {
  if (!KEY_PATTERN.test(key) || key.includes("..")) throw new Error(`Invalid storage key: ${key}`);
}

import { env } from "../config/env.js";
import { LocalDiskStorage } from "./local-disk.js";
import { S3Storage } from "./s3.js";
import type { StorageAdapter } from "./types.js";
export type { StorageAdapter } from "./types.js";
let storage: StorageAdapter | null = null;
/**
 * The active storage adapter: S3-compatible object storage when a bucket and
 * keys are configured, local disk otherwise. A half-configured bucket is an
 * error at start-up, not a silent fallback.
 */
export function getStorage(): StorageAdapter {
  if (!storage) {
    const { OBJECT_STORAGE_BUCKET: bucket, OBJECT_STORAGE_ACCESS_KEY: accessKeyId, OBJECT_STORAGE_SECRET_KEY: secretAccessKey } = env;
    if (bucket || accessKeyId || secretAccessKey || env.OBJECT_STORAGE_ENDPOINT) {
      if (!bucket || !accessKeyId || !secretAccessKey) {
        throw new Error("Object storage is partly configured: set OBJECT_STORAGE_BUCKET, OBJECT_STORAGE_ACCESS_KEY and OBJECT_STORAGE_SECRET_KEY (and OBJECT_STORAGE_ENDPOINT for non-AWS services), or none of them.");
      }
      storage = new S3Storage({ bucket, accessKeyId, secretAccessKey, region: env.OBJECT_STORAGE_REGION || "us-east-1", ...(env.OBJECT_STORAGE_ENDPOINT ? { endpoint: env.OBJECT_STORAGE_ENDPOINT } : {}) });
    } else {
      storage = new LocalDiskStorage(env.LOCAL_STORAGE_DIR);
    }
  }
  return storage;
}

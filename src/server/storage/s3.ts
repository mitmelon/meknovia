import { PassThrough, type Readable } from "node:stream";
import {
  DeleteObjectCommand, DeleteObjectsCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, S3Client, S3ServiceException,
} from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { assertStorageKey, type StorageAdapter } from "./types.js";

export interface S3Config {
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Path-style URLs (endpoint/bucket/key): needed by MinIO and most self-hosted services. */
  forcePathStyle?: boolean;
}

const notFound = (e: unknown) => e instanceof S3ServiceException && (e.$metadata.httpStatusCode === 404 || e.name === "NotFound" || e.name === "NoSuchKey");

/**
 * S3-compatible object storage (AWS S3, MinIO, Cloudflare R2, Backblaze B2...).
 * Keys are validated exactly like local disk. Objects are written once:
 * `put` refuses a key that already exists, as LocalDiskStorage does.
 */
export class S3Storage implements StorageAdapter {
  readonly name = "s3";
  private readonly client: S3Client;
  constructor(private readonly cfg: S3Config) {
    this.client = new S3Client({
      region: cfg.region,
      ...(cfg.endpoint ? { endpoint: cfg.endpoint } : {}),
      forcePathStyle: cfg.forcePathStyle ?? !!cfg.endpoint,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
      // Default CRC32 checksums on every request break multipart uploads on many S3-compatible
      // services; send and check them only where the operation requires it.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }

  async put(key: string, source: Readable): Promise<void> {
    assertStorageKey(key);
    if ((await this.size(key)) !== null) throw new Error(`Storage key already exists: ${key}`);
    // Upload streams in parts, so the size doesn't need to be known up front.
    await new Upload({ client: this.client, params: { Bucket: this.cfg.bucket, Key: key, Body: source } }).done();
  }

  async size(key: string): Promise<number | null> {
    assertStorageKey(key);
    try {
      const h = await this.client.send(new HeadObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
      return h.ContentLength ?? 0;
    } catch (e) {
      if (notFound(e)) return null;
      throw e;
    }
  }

  read(key: string, range?: { start: number; end: number }): Readable {
    assertStorageKey(key);
    const out = new PassThrough();
    this.client
      .send(new GetObjectCommand({ Bucket: this.cfg.bucket, Key: key, ...(range ? { Range: `bytes=${range.start}-${range.end}` } : {}) }))
      .then((r) => {
        const body = r.Body as Readable | undefined;
        if (!body) return out.end();
        body.on("error", (err) => out.destroy(err));
        body.pipe(out);
      })
      .catch((err) => out.destroy(err));
    return out;
  }

  async delete(key: string): Promise<void> {
    assertStorageKey(key);
    await this.client.send(new DeleteObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
  }

  async deletePrefix(prefix: string): Promise<void> {
    assertStorageKey(prefix);
    let token: string | undefined;
    do {
      const page = await this.client.send(new ListObjectsV2Command({ Bucket: this.cfg.bucket, Prefix: `${prefix}/`, ContinuationToken: token }));
      const keys = (page.Contents ?? []).map((o) => ({ Key: o.Key! }));
      if (keys.length) await this.client.send(new DeleteObjectsCommand({ Bucket: this.cfg.bucket, Delete: { Objects: keys, Quiet: true } }));
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
  }
}

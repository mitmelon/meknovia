import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CreateBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { LocalDiskStorage } from "../../src/server/storage/local-disk.js";
import { S3Storage } from "../../src/server/storage/s3.js";
import type { StorageAdapter } from "../../src/server/storage/types.js";

/**
 * One contract for every storage adapter. S3 runs against a real S3 HTTP
 * server (Adobe S3Mock in Docker) when Docker is available; otherwise it is skipped and says so.
 */
const S3_IMAGE = "adobe/s3mock:latest";
const docker = spawnSync("docker", ["image", "inspect", S3_IMAGE], { stdio: "ignore" }).status === 0;
let container = "";
let s3Endpoint = "";
const dir = mkdtempSync(join(tmpdir(), "meknovia-storage-"));

async function text(r: Readable): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of r) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks).toString();
}

function contract(name: string, make: () => StorageAdapter) {
  describe(`${name} storage`, () => {
    it("writes once, reads whole and ranged, sizes, deletes", async () => {
      const s = make();
      await s.put("projects/p1/a.txt", Readable.from([Buffer.from("hello "), Buffer.from("world")]));
      expect(await s.size("projects/p1/a.txt")).toBe(11);
      expect(await text(s.read("projects/p1/a.txt"))).toBe("hello world");
      expect(await text(s.read("projects/p1/a.txt", { start: 6, end: 10 }))).toBe("world");
      await expect(s.put("projects/p1/a.txt", Readable.from([Buffer.from("x")]))).rejects.toThrow(/exists/);
      await s.delete("projects/p1/a.txt");
      expect(await s.size("projects/p1/a.txt")).toBeNull();
    });
    it("streams a 6 MB object (multipart on S3)", async () => {
      const s = make();
      const big = Buffer.alloc(6 * 1024 * 1024, 7);
      await s.put("projects/p2/big.bin", Readable.from([big]));
      expect(await s.size("projects/p2/big.bin")).toBe(big.length);
    }, 60_000);
    it("deletes a whole prefix and nothing outside it", async () => {
      const s = make();
      for (const k of ["projects/p3/x", "projects/p3/sub/y", "projects/p30/z"]) await s.put(k, Readable.from([Buffer.from(k)]));
      await s.deletePrefix("projects/p3");
      expect(await s.size("projects/p3/x")).toBeNull();
      expect(await s.size("projects/p3/sub/y")).toBeNull();
      expect(await s.size("projects/p30/z")).toBe("projects/p30/z".length);
    });
    it("refuses keys that could escape", async () => {
      const s = make();
      for (const bad of ["../etc/passwd", "/abs", "a/../b", "a//b", "a b"]) {
        await expect(s.put(bad, Readable.from([Buffer.from("x")]))).rejects.toThrow(/Invalid storage key/);
        expect(() => s.read(bad)).toThrow(/Invalid storage key/);
      }
    });
    it("reading a missing object fails the stream", async () => {
      await expect(text(make().read("projects/none/missing.txt"))).rejects.toThrow();
    });
  });
}

beforeAll(async () => {
  if (!docker) return;
  container = execFileSync("docker", ["run", "-d", "--rm", "-p", "127.0.0.1::9090", S3_IMAGE], { encoding: "utf8" }).trim();
  const port = execFileSync("docker", ["port", container, "9090/tcp"], { encoding: "utf8" }).trim().split(":").pop();
  s3Endpoint = `http://127.0.0.1:${port}`;
  const client = new S3Client({ region: "us-east-1", endpoint: s3Endpoint, forcePathStyle: true, credentials: { accessKeyId: "x", secretAccessKey: "y" } });
  for (let i = 0; i < 60; i++) {
    try {
      await client.send(new CreateBucketCommand({ Bucket: "meknovia" }));
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw new Error("S3Mock did not start");
}, 90_000);
afterAll(() => {
  if (container) spawnSync("docker", ["rm", "-f", container], { stdio: "ignore" });
  rmSync(dir, { recursive: true, force: true });
});

contract("local disk", () => new LocalDiskStorage(dir));
describe.skipIf(!docker)("S3 (real S3 HTTP server)", () => {
  contract("s3", () => new S3Storage({ endpoint: s3Endpoint, region: "us-east-1", bucket: "meknovia", accessKeyId: "x", secretAccessKey: "y" }));
});

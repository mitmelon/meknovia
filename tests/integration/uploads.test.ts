import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { FIXTURES, createProject, multipart, registerUser, setupApp, teardownApp } from "../helpers.js";

let app: FastifyInstance;
let owner: { cookie: string };
let stranger: { cookie: string };
let projectId: string;

const upload = (cookie: string, files: Parameters<typeof multipart>[0], fields?: Record<string, string>) => {
  const body = multipart(files, fields);
  return app.inject({
    method: "POST",
    url: `/api/v1/projects/${projectId}/assets`,
    headers: { cookie, ...body.headers },
    payload: body.payload,
  });
};

beforeAll(async () => {
  app = await setupApp();
  owner = await registerUser(app);
  stranger = await registerUser(app);
  projectId = await createProject(app, owner.cookie, "Upload test");
});
afterAll(async () => {
  await teardownApp(app);
});

describe("uploads", () => {
  it("accepts images, PDFs, video, SVG and source files in one request", async () => {
    const res = await upload(
      owner.cookie,
      [
        { name: "prototype.png", data: FIXTURES.png, type: "image/png" },
        { name: "patent.pdf", data: FIXTURES.pdf },
        { name: "demo.mp4", data: FIXTURES.mp4 },
        { name: "sketch.svg", data: FIXTURES.svg },
        { name: "blink.ino", data: FIXTURES.text },
      ],
      { description: "Initial idea" },
    );
    expect(res.statusCode).toBe(201);
    const { uploaded, rejected } = res.json().data;
    expect(rejected).toEqual([]);
    const byName = Object.fromEntries(uploaded.map((a: { name: string }) => [a.name, a]));
    expect(byName["prototype.png"]).toMatchObject({ fileKind: "image", mimeType: "image/png", category: "photo", kind: "original_upload" });
    expect(byName["patent.pdf"]).toMatchObject({ fileKind: "pdf", category: "document" });
    expect(byName["demo.mp4"]).toMatchObject({ fileKind: "video", mimeType: "video/mp4", category: "video" });
    expect(byName["sketch.svg"]).toMatchObject({ fileKind: "svg", category: "drawing" });
    expect(byName["blink.ino"]).toMatchObject({ fileKind: "text", category: "source_code" });
    expect(byName["prototype.png"].sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(byName["prototype.png"].description).toBe("Initial idea");
  });

  it("uses the category the user chose", async () => {
    const res = await upload(owner.cookie, [{ name: "us123.pdf", data: FIXTURES.pdf }], { category: "patent" });
    expect(res.json().data.uploaded[0].category).toBe("patent");
  });

  it("rejects files whose content does not match their extension", async () => {
    const res = await upload(owner.cookie, [{ name: "fake.png", data: Buffer.from("not really a png"), type: "image/png" }]);
    expect(res.statusCode).toBe(415);
    expect(res.json().error.code).toBe("FILE_CONTENT_MISMATCH");
  });

  it("rejects unsupported file types", async () => {
    const res = await upload(owner.cookie, [{ name: "setup.exe", data: Buffer.from("MZ\x90\x00") }]);
    expect(res.statusCode).toBe(415);
    expect(res.json().error.code).toBe("UNSUPPORTED_FILE_TYPE");
  });

  it("enforces the per-type size limit", async () => {
    const big = Buffer.concat([FIXTURES.svg, Buffer.alloc(5 * 1024 * 1024 + 10, 0x20)]);
    const res = await upload(owner.cookie, [{ name: "huge.svg", data: big }]);
    expect(res.statusCode).toBe(413);
  });

  it("keeps good files when some files in the request are rejected", async () => {
    const res = await upload(owner.cookie, [
      { name: "ok.png", data: FIXTURES.png },
      { name: "bad.pdf", data: Buffer.from("nope") },
    ]);
    expect(res.statusCode).toBe(201);
    expect(res.json().data.uploaded).toHaveLength(1);
    expect(res.json().data.rejected[0]).toMatchObject({ name: "bad.pdf", code: "FILE_CONTENT_MISMATCH" });
  });

  it("lists, filters, serves and range-reads assets", async () => {
    const list = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/assets?fileKind=video`, headers: { cookie: owner.cookie } });
    const video = list.json().data[0];
    expect(video.name).toBe("demo.mp4");

    const full = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/assets/${video.id}/content`, headers: { cookie: owner.cookie } });
    expect(full.statusCode).toBe(200);
    expect(full.headers["content-type"]).toBe("video/mp4");
    expect(full.headers["x-content-type-options"]).toBe("nosniff");
    expect(full.rawPayload.equals(FIXTURES.mp4)).toBe(true);

    const part = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/assets/${video.id}/content`,
      headers: { cookie: owner.cookie, range: "bytes=4-11" },
    });
    expect(part.statusCode).toBe(206);
    expect(part.headers["content-range"]).toBe(`bytes 4-11/${FIXTURES.mp4.length}`);
    expect(part.rawPayload.toString("ascii")).toBe("ftypmp42");
  });

  it("serves SVG with a sandboxing CSP", async () => {
    const list = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/assets?fileKind=svg`, headers: { cookie: owner.cookie } });
    const svg = list.json().data[0];
    const res = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/assets/${svg.id}/content`, headers: { cookie: owner.cookie } });
    expect(res.headers["content-security-policy"]).toContain("sandbox");
  });

  it("blocks other users from listing, reading, uploading or deleting", async () => {
    const list = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/assets`, headers: { cookie: owner.cookie } });
    const asset = list.json().data[0];

    const read = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/assets/${asset.id}/content`, headers: { cookie: stranger.cookie } });
    expect(read.statusCode).toBe(403);
    const ls = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/assets`, headers: { cookie: stranger.cookie } });
    expect(ls.statusCode).toBe(403);
    const up = await upload(stranger.cookie, [{ name: "x.png", data: FIXTURES.png }]);
    expect(up.statusCode).toBe(403);
    const del = await app.inject({ method: "DELETE", url: `/api/v1/projects/${projectId}/assets/${asset.id}`, headers: { cookie: stranger.cookie } });
    expect(del.statusCode).toBe(403);
  });

  it("cannot read an asset through a different project id", async () => {
    const otherProject = await createProject(app, owner.cookie, "Other");
    const list = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/assets`, headers: { cookie: owner.cookie } });
    const asset = list.json().data[0];
    const res = await app.inject({ method: "GET", url: `/api/v1/projects/${otherProject}/assets/${asset.id}/content`, headers: { cookie: owner.cookie } });
    expect(res.statusCode).toBe(404);
  });

  it("updates metadata, deletes files, and records history", async () => {
    const list = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/assets`, headers: { cookie: owner.cookie } });
    const asset = list.json().data[0];
    const patch = await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${projectId}/assets/${asset.id}`,
      headers: { cookie: owner.cookie },
      payload: { category: "schematic", description: "Main board" },
    });
    expect(patch.json().data).toMatchObject({ category: "schematic", description: "Main board" });

    const del = await app.inject({ method: "DELETE", url: `/api/v1/projects/${projectId}/assets/${asset.id}`, headers: { cookie: owner.cookie } });
    expect(del.statusCode).toBe(200);
    const gone = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/assets/${asset.id}/content`, headers: { cookie: owner.cookie } });
    expect(gone.statusCode).toBe(404);

    const timeline = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/timeline`, headers: { cookie: owner.cookie } });
    const types = timeline.json().data.events.map((e: { type: string }) => e.type);
    expect(types).toEqual(expect.arrayContaining(["assets_uploaded", "asset_deleted"]));
  });

  it("refuses image generation honestly when no image provider is configured", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/assets/generate`,
      headers: { cookie: owner.cookie },
      payload: { prompt: "A brass spark-gap transmitter on a workbench" },
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe("AI_UNAVAILABLE");
  });

  it("returns 404 (not 500) for malformed ids", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/projects/not-an-id/assets", headers: { cookie: owner.cookie } });
    expect(res.statusCode).toBe(404);
  });
});

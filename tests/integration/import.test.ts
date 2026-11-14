import type { FastifyInstance } from "fastify";
import { strToU8, unzipSync, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FIXTURES, createProject, multipart, registerUser, setupApp, teardownApp } from "../helpers.js";
import { emptyReview, REVIEW_PATH } from "../../src/shared/index.js";

let app: FastifyInstance;
type U = Awaited<ReturnType<typeof registerUser>>;
let student: U, lecturer: U, stranger: U;
let pid = "";
const api = (u: U | null, method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: unknown) =>
  app.inject({ method, url: `/api/v1${url}`, headers: u ? { cookie: u.cookie } : {}, ...(payload !== undefined ? { payload: payload as object } : {}) });
const exportZip = async (u: U, id: string) => {
  const r = await app.inject({ method: "GET", url: `/api/v1/projects/${id}/export`, headers: { cookie: u.cookie } });
  expect(r.statusCode).toBe(200);
  return r.rawPayload;
};
const upload = (u: U, url: string, zip: Buffer, name = "work.zip") => {
  const m = multipart([{ field: "file", name, data: zip, type: "application/zip" }]);
  return app.inject({ method: "POST", url: `/api/v1${url}`, headers: { cookie: u.cookie, ...m.headers }, payload: m.payload });
};
const README = "# Night light\n\nA light that turns on when it gets dark. Uses a light sensor and an LED.\n";

beforeAll(async () => {
  app = await setupApp();
  student = await registerUser(app);
  lecturer = await registerUser(app);
  stranger = await registerUser(app);
  await api(student, "PATCH", "/auth/profile", { displayName: "Stella Student" });
  await api(lecturer, "PATCH", "/auth/profile", { displayName: "Dr Lee" });
  pid = await createProject(app, student.cookie, "Night light");
  await api(student, "PATCH", `/projects/${pid}`, { safetyHazards: ["lithium_battery"], tags: ["led"] });
  await api(student, "POST", `/projects/${pid}/files`, { path: "README.md", content: README });
  await api(student, "POST", `/projects/${pid}/files`, { path: "firmware/main/main.ino", content: "void setup() {}\nvoid loop() {}\n" });
  const m = multipart([{ name: "photo.png", data: FIXTURES.png, type: "image/png" }]);
  const up = await app.inject({ method: "POST", url: `/api/v1/projects/${pid}/assets`, headers: { cookie: student.cookie, ...m.headers }, payload: m.payload });
  expect(up.statusCode, up.body).toBe(201);
});
afterAll(async () => teardownApp(app));

describe("hand in, mark, hand back", () => {
  let lecturerCopy = "";
  it("the export now carries a manifest with checksums", async () => {
    const files = unzipSync(new Uint8Array(await exportZip(student, pid)));
    const name = Object.keys(files).find((n) => n.endsWith("/meknovia-export.json"))!;
    const m = JSON.parse(new TextDecoder().decode(files[name]!));
    expect(m).toMatchObject({ format: "meknovia.export/1", exportedBy: "Stella Student", project: { title: "Night light", safetyHazards: ["lithium_battery"] } });
    expect(m.files.map((f: { path: string }) => f.path)).toEqual(expect.arrayContaining(["README.md", "firmware/main/main.ino"]));
    expect(m.files[0].sha256).toHaveLength(64);
    expect(m.uploads).toHaveLength(1);
  });

  it("the lecturer imports it as a new private project; nothing is inherited as verified", async () => {
    const r = await upload(lecturer, "/projects/import", await exportZip(student, pid));
    expect(r.statusCode, r.body).toBe(201);
    const d = r.json().data;
    expect(d).toMatchObject({ files: 2, uploads: 1, skipped: [], changedSinceExport: [], hasReview: false });
    lecturerCopy = d.projectId;
    const p = (await api(lecturer, "GET", `/projects/${lecturerCopy}`)).json().data;
    expect(p).toMatchObject({ title: "Night light", visibility: "private", safetyHazards: ["lithium_battery"], tags: ["led"], verification: { level: "proposed" } });
    expect(p.importedFrom).toMatchObject({ exportedBy: "Stella Student", sourceTitle: "Night light" });
    const files = (await api(lecturer, "GET", `/projects/${lecturerCopy}/files`)).json().data as { path: string; origin: string; verification: string }[];
    expect(files.every((f) => f.origin === "imported" && f.verification === "draft")).toBe(true);
    const assets = (await api(lecturer, "GET", `/projects/${lecturerCopy}/assets`)).json().data;
    expect(assets.items ?? assets).toHaveLength(1);
    // The copy is the lecturer's alone; the student's original is untouched and private.
    expect((await api(student, "GET", `/projects/${lecturerCopy}`)).statusCode).toBe(403);
    expect((await api(stranger, "GET", `/projects/${pid}`)).statusCode).toBe(403);
  });

  it("the lecturer marks it, and the review travels in the export", async () => {
    const review = { ...emptyReview("Dr Lee"), status: "returned", summary: "Good start. Check the LED resistor value.", mark: { score: 72, outOf: 100, grade: "B" },
      criteria: [{ name: "Design", score: 30, outOf: 40, comment: "Clear." }],
      comments: [{ id: "c1", path: "firmware/main/main.ino", line: 1, text: "Add a comment explaining setup().", author: "Dr Lee", createdAt: new Date().toISOString(), resolved: false }] };
    const w = await api(lecturer, "POST", `/projects/${lecturerCopy}/files`, { path: REVIEW_PATH, content: JSON.stringify(review) });
    expect(w.statusCode, w.body).toBe(201);
    expect((await api(lecturer, "POST", `/projects/${lecturerCopy}/files`, { path: "review/other.json", content: "{}" })).statusCode).toBe(201);
    // A review must match its format, and a second one can't be created over the first.
    expect((await api(lecturer, "POST", `/projects/${lecturerCopy}/files`, { path: REVIEW_PATH, content: "{}" })).statusCode).toBe(400);
    expect((await api(lecturer, "POST", `/projects/${lecturerCopy}/files`, { path: REVIEW_PATH, content: JSON.stringify(emptyReview("x")) })).statusCode).toBe(409);
  });

  it("the student pulls just the feedback into their own project", async () => {
    const back = await exportZip(lecturer, lecturerCopy);
    const r = await upload(student, `/projects/${pid}/review/import`, back);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().data).toMatchObject({ reviewer: { name: "Dr Lee" }, mark: { score: 72, outOf: 100 }, status: "returned" });
    const files = (await api(student, "GET", `/projects/${pid}/files`)).json().data as { path: string; id: string; origin: string }[];
    const fb = files.find((f) => f.path === REVIEW_PATH)!;
    expect(fb.origin).toBe("imported");
    const content = JSON.parse((await api(student, "GET", `/projects/${pid}/files/${fb.id}`)).json().data.content);
    expect(content.comments[0].text).toMatch(/explaining setup/);
    // Nothing else from the lecturer's copy came across.
    expect(files.map((f) => f.path).sort()).toEqual(["README.md", "firmware/main/main.ino", REVIEW_PATH]);
    // And only the project's owner can attach one.
    expect((await upload(stranger, `/projects/${pid}/review/import`, back)).statusCode).toBe(403);
  });

  it("importing the returned ZIP as a whole also shows the review", async () => {
    const r = await upload(student, "/projects/import", await exportZip(lecturer, lecturerCopy));
    expect(r.json().data.hasReview).toBe(true);
  });
});

describe("importing is defensive", () => {
  const zipOf = (entries: Record<string, string | Uint8Array>) => Buffer.from(zipSync(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, typeof v === "string" ? strToU8(v) : v]))));
  const manifest = (over: object = {}, files: { path: string; content: string }[] = []) => JSON.stringify({
    format: "meknovia.export/1", exportedAt: new Date().toISOString(), exportedBy: null,
    project: { id: "x", title: "Crafted", description: "d", type: "invention", tags: [], safetyHazards: [], verificationLevel: "tested" },
    files: files.map((f) => ({ path: f.path, sha256: "0".repeat(64), size: f.content.length })), uploads: [], ...over,
  });

  it("needs a signed-in user", async () => {
    const m = multipart([{ field: "file", name: "a.zip", data: Buffer.from("x"), type: "application/zip" }]);
    expect((await app.inject({ method: "POST", url: "/api/v1/projects/import", headers: m.headers, payload: m.payload })).statusCode).toBe(401);
  });
  it("refuses anything that isn't a MEKNOVIA export", async () => {
    expect((await upload(lecturer, "/projects/import", Buffer.from("not a zip at all, just text"))).statusCode).toBe(400);
    expect((await upload(lecturer, "/projects/import", zipOf({ "a/readme.txt": "hi" }))).statusCode).toBe(400);
    expect((await upload(lecturer, "/projects/import", zipOf({ "a/meknovia-export.json": "{ nope" }))).statusCode).toBe(400);
    expect((await upload(lecturer, "/projects/import", zipOf({ "a/meknovia-export.json": JSON.stringify({ format: "other/9" }) }))).statusCode).toBe(400);
  });
  it("never trusts the claimed evidence level, and skips what doesn't validate", async () => {
    const files = [
      { path: "README.md", content: "# ok\n" },
      { path: "hardware/circuit.json", content: "{ broken" },
      { path: "../etc/passwd", content: "x" },
      { path: "bom/price-list.json", content: "{}" },
      { path: "missing.txt", content: "x" },
    ];
    const r = await upload(lecturer, "/projects/import", zipOf({
      "a/meknovia-export.json": manifest({}, files),
      "a/files/README.md": "# ok changed\n",
      "a/files/hardware/circuit.json": "{ broken",
      "a/files/bom/price-list.json": "{}",
    }));
    expect(r.statusCode, r.body).toBe(201);
    const d = r.json().data;
    expect(d.files).toBe(1);
    expect(d.changedSinceExport).toEqual(["README.md"]); // the checksum in the manifest didn't match
    expect(d.skipped.map((s: { path: string }) => s.path).sort()).toEqual(["../etc/passwd", "bom/price-list.json", "hardware/circuit.json", "missing.txt"]);
    const p = (await api(lecturer, "GET", `/projects/${d.projectId}`)).json().data;
    expect(p.verification.level).toBe("proposed"); // the manifest said "tested"
  });
  it("refuses a ZIP with nothing usable, and one that's too large when expanded", async () => {
    const empty = await upload(lecturer, "/projects/import", zipOf({ "a/meknovia-export.json": manifest({}, [{ path: "bom/price-list.json", content: "{" }]), "a/files/bom/price-list.json": "{ broken" }));
    expect(empty.statusCode).toBe(400);
    const big = new Uint8Array(40 * 1024 * 1024); // compresses to almost nothing
    const bomb = zipOf({ "a/meknovia-export.json": manifest(), "a/uploads/1.bin": big, "a/uploads/2.bin": big, "a/uploads/3.bin": big, "a/uploads/4.bin": big });
    const r = await upload(lecturer, "/projects/import", bomb);
    expect(r.statusCode).toBe(413);
    expect(r.json().error.code).toBe("IMPORT_TOO_BIG");
  });
  it("a review file that doesn't match its format is rejected", async () => {
    const z = zipOf({ "a/meknovia-export.json": manifest(), "a/files/review/feedback.json": JSON.stringify({ format: "meknovia.review/1", mark: { score: "ten" } }) });
    expect((await upload(student, `/projects/${pid}/review/import`, z)).statusCode).toBe(400);
    expect((await upload(student, `/projects/${pid}/review/import`, zipOf({ "a/meknovia-export.json": manifest() }))).statusCode).toBe(400);
  });
});

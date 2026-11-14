import type { FastifyInstance } from "fastify";
import { strFromU8, unzipSync } from "fflate";
import { readdir } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FIXTURES, createProject, multipart, registerUser, setupApp, teardownApp } from "../helpers.js";
import { getDb } from "../../src/server/db/mongo.js";
import { COLLECTIONS } from "../../src/server/db/mongo.js";

let app: FastifyInstance;
type U = Awaited<ReturnType<typeof registerUser>>;
let ada: U, bo: U;
let adaProject = "", boProject = "", pubSlug = "";
const api = (u: U | null, method: "GET" | "POST" | "PATCH" | "PUT", url: string, payload?: unknown) =>
  app.inject({ method, url: `/api/v1${url}`, headers: u ? { cookie: u.cookie } : {}, ...(payload !== undefined ? { payload: payload as object } : {}) });

beforeAll(async () => {
  app = await setupApp();
  ada = await registerUser(app);
  bo = await registerUser(app);
  await api(ada, "PATCH", "/auth/profile", { displayName: "Ada" });
  await api(bo, "PATCH", "/auth/profile", { displayName: "Bo" });
  adaProject = await createProject(app, ada.cookie, "Ada's lamp");
  boProject = await createProject(app, bo.cookie, "Bo's clock");
  await api(ada, "POST", `/projects/${adaProject}/files`, { path: "README.md", content: "# Lamp\n\nA desk lamp with a dimmer knob. A potentiometer sets the LED brightness through a transistor. Watch out: the LED strip runs warm.\n" });
  const m = multipart([{ name: "lamp.png", data: FIXTURES.png, type: "image/png" }]);
  expect((await app.inject({ method: "POST", url: `/api/v1/projects/${adaProject}/assets`, headers: { cookie: ada.cookie, ...m.headers }, payload: m.payload })).statusCode).toBe(201);
  await api(ada, "PUT", "/account/credentials", { provider: "mouser", apiKey: "mouser-test-key-1234567890" });
  const pub = await api(ada, "POST", `/projects/${adaProject}/publish`, { title: "Ada's lamp", summary: "A small desk lamp with a dimmer knob.", category: "education", license: "CC-BY-4.0", tags: [], rightsToShare: true, hazardsReviewed: true });
  expect(pub.statusCode, pub.body).toBeLessThan(300);
  pubSlug = pub.json().data.slug;
  // Bo comments on Ada's publication; Ada's class has Bo as a student.
  expect((await api(bo, "POST", `/community/publications/${pubSlug}/comments`, { body: "Nice lamp!" })).statusCode).toBe(201);
  const cls = (await api(ada, "POST", "/classes", { name: "Lamps 101" })).json().data;
  await api(bo, "POST", "/classes/join", { code: cls.joinCode });
});
afterAll(async () => teardownApp(app));

describe("account export", () => {
  it("contains account.json and each project as an importable ZIP, and never the saved keys", async () => {
    const r = await api(ada, "GET", "/account/export");
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toBe("application/zip");
    const files = unzipSync(new Uint8Array(r.rawPayload));
    const account = JSON.parse(strFromU8(files["account.json"]!));
    expect(account).toMatchObject({ format: "meknovia.account-export/1", profile: { displayName: "Ada" } });
    expect(account.savedKeys[0]).toMatchObject({ provider: "mouser", last4: "7890" });
    expect(account.community.publications).toHaveLength(1);
    const zipName = Object.keys(files).find((n) => n.startsWith(`projects/${adaProject}`))!;
    expect(zipName).toBeTruthy();
    expect(Buffer.from(r.rawPayload).includes(Buffer.from("mouser-test-key-1234567890"))).toBe(false);
    // The project ZIP imports like any other.
    const nested = unzipSync(files[zipName]!);
    expect(Object.keys(nested).some((n) => n.endsWith("meknovia-export.json"))).toBe(true);
    expect((await api(null, "GET", "/account/export")).statusCode).toBe(401);
  });
});

describe("account deletion", () => {
  it("needs the password and the word DELETE", async () => {
    expect((await api(ada, "POST", "/account/delete", { password: "wrong-password", confirm: "DELETE" })).statusCode).toBe(401);
    expect((await api(ada, "POST", "/account/delete", { password: "testpass123", confirm: "delete" })).statusCode).toBe(400);
    expect((await api(ada, "GET", "/auth/me")).statusCode).toBe(200);
  });

  it("removes everything the user owns, and nothing of anyone else's", async () => {
    const r = await api(ada, "POST", "/account/delete", { password: "testpass123", confirm: "DELETE" });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().data).toMatchObject({ deleted: true, projects: 1, publications: 1 });
    expect(String(r.headers["set-cookie"])).toMatch(/mek_session=;/);
    expect((await api(ada, "GET", "/auth/me")).statusCode).toBe(401);
    expect((await api(null, "POST", "/auth/login", { email: ada.email, password: "testpass123" })).statusCode).toBe(401);

    const db = await getDb();
    const { ObjectId } = await import("mongodb");
    const uid = new ObjectId(ada.userId);
    const pid = new ObjectId(adaProject);
    const counts = await Promise.all([
      db.collection(COLLECTIONS.users).countDocuments({ _id: uid }),
      db.collection(COLLECTIONS.sessions).countDocuments({ userId: uid }),
      db.collection(COLLECTIONS.userCredentials).countDocuments({ userId: uid }),
      db.collection(COLLECTIONS.projects).countDocuments({ ownerId: uid }),
      db.collection(COLLECTIONS.projectFiles).countDocuments({ projectId: pid }),
      db.collection(COLLECTIONS.projectAssets).countDocuments({ projectId: pid }),
      db.collection(COLLECTIONS.publications).countDocuments({ ownerId: uid }),
      db.collection(COLLECTIONS.publicationComments).countDocuments({}),
      db.collection(COLLECTIONS.classes).countDocuments({ ownerId: uid }),
      db.collection(COLLECTIONS.classMembers).countDocuments({}),
      db.collection(COLLECTIONS.auditLog).countDocuments({ userId: uid }),
    ]);
    expect(counts).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    // Uploaded files are gone from storage too.
    const left = await readdir(`.test-storage/projects/${adaProject}`).catch(() => []);
    expect(left).toEqual([]);
    // Bo's own work is untouched.
    expect((await api(bo, "GET", `/projects/${boProject}`)).statusCode).toBe(200);
    expect((await api(bo, "GET", "/classes")).json().data).toEqual([]);
  });
});

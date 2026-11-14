import type { FastifyInstance } from "fastify";
import { ObjectId } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProject, registerUser, setupApp, teardownApp } from "../helpers.js";
import { getDb } from "../../src/server/db/mongo.js";
import { ProjectRepository } from "../../src/server/modules/projects/project.repository.js";

let app: FastifyInstance;
type U = Awaited<ReturnType<typeof registerUser>>;
let owner: U, maker: U, visitor: U;
let pid: string;
let slug = "";
const api = (u: U | null, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown) =>
  app.inject({ method, url: `/api/v1${url}`, headers: u ? { cookie: u.cookie } : {}, ...(payload !== undefined ? { payload: payload as object } : {}) });
const README = "# Sun-tracking lamp\n\nA lamp that follows the sun. It uses a light sensor, a servo and a small microcontroller.\n";
const PUBLISH = { title: "Sun tracking lamp", summary: "A small lamp that turns to follow the sun with a servo.", category: "education", license: "CC-BY-4.0", tags: ["servo", "light"], rightsToShare: true };

async function nameUser(u: U, name: string) {
  expect((await api(u, "PATCH", "/auth/profile", { displayName: name })).statusCode).toBe(200);
}
async function put(path: string, content: string) {
  const r = await api(owner, "POST", `/projects/${pid}/files`, { path, content });
  expect(r.statusCode, r.body).toBe(201);
}

beforeAll(async () => {
  app = await setupApp();
  owner = await registerUser(app);
  maker = await registerUser(app);
  visitor = await registerUser(app);
  await nameUser(maker, "Maker Mo");
  pid = await createProject(app, owner.cookie, "Sun tracking lamp");
  await put("README.md", README);
  await put("firmware/main/main.ino", "void setup() {}\nvoid loop() {}\n");
  await put("bom/price-list.json", JSON.stringify({ format: "meknovia.price-list/1", currency: "USD", items: [], sourcedAt: null, sourcingNote: null }));
});
afterAll(async () => teardownApp(app));

describe("a live project is only ever the owner's", () => {
  it("can't be opened up by setting visibility, and strangers are refused", async () => {
    expect((await api(owner, "PATCH", `/projects/${pid}`, { visibility: "public" })).statusCode).toBe(400);
    expect((await api(visitor, "GET", `/projects/${pid}`)).statusCode).toBe(403);
    expect((await api(visitor, "GET", `/projects/${pid}/files`)).statusCode).toBe(403);
  });
});

describe("verification levels follow evidence", () => {
  it("starts at proposed and refuses levels the records don't support", async () => {
    const a = (await api(owner, "GET", `/projects/${pid}/verification`)).json().data;
    expect(a).toMatchObject({ recorded: "proposed", assessed: "proposed" });
    for (const level of ["simulated", "built", "tested"]) {
      const r = await api(owner, "PUT", `/projects/${pid}/verification`, { level });
      expect(r.statusCode, level).toBe(409);
      expect(r.json().error.code).toBe("NO_EVIDENCE");
    }
    expect((await api(owner, "PUT", `/projects/${pid}/verification`, { level: "reproduced" })).statusCode).toBe(409);
  });
  it("a recorded simulation run supports 'simulated', and it only moves when asked", async () => {
    await api(owner, "POST", `/projects/${pid}/tests`, { testName: "Servo sweep", actualResult: "Pin toggled", outcome: "inconclusive", source: "simulation" });
    const a = (await api(owner, "GET", `/projects/${pid}/verification`)).json().data;
    expect(a).toMatchObject({ recorded: "proposed", assessed: "simulated" });
    expect(a.checks.find((c: { level: string }) => c.level === "built").met).toBe(false);
    const r = await api(owner, "PUT", `/projects/${pid}/verification`, { level: "simulated" });
    expect(r.json().data.recorded).toBe("simulated");
    expect((await api(owner, "PUT", `/projects/${pid}/verification`, { level: "proposed" })).json().data.recorded).toBe("proposed");
    expect((await api(visitor, "PUT", `/projects/${pid}/verification`, { level: "proposed" })).statusCode).toBe(403);
  });
});

describe("publishing", () => {
  it("needs a display name, an explicit rights statement and a README", async () => {
    expect((await api(owner, "POST", `/projects/${pid}/publish`, PUBLISH)).statusCode).toBe(400); // no display name yet
    await nameUser(owner, "Ada Owner");
    expect((await api(owner, "POST", `/projects/${pid}/publish`, { ...PUBLISH, rightsToShare: false })).statusCode).toBe(400);
    const bare = await createProject(app, owner.cookie, "No readme");
    expect((await api(owner, "POST", `/projects/${bare}/publish`, PUBLISH)).statusCode).toBe(400);
    expect((await api(visitor, "POST", `/projects/${pid}/publish`, PUBLISH)).statusCode).toBe(403);
    expect((await api(null, "POST", `/projects/${pid}/publish`, PUBLISH)).statusCode).toBe(401);
  });
  it("makes the hazard acknowledgement mandatory when the project has hazards", async () => {
    const db = await getDb();
    await new ProjectRepository(db).update(new ObjectId(pid), { safetyHazards: ["high_temperature"] });
    const r = await api(owner, "POST", `/projects/${pid}/publish`, PUBLISH);
    expect(r.statusCode).toBe(400);
    expect(r.json().error.message).toMatch(/high temperature/);
  });
  it("publishes a snapshot, visible to other members, with hazards attached", async () => {
    const r = await api(owner, "POST", `/projects/${pid}/publish`, { ...PUBLISH, hazardsReviewed: true });
    expect(r.statusCode, r.body).toBe(201);
    const pub = r.json().data;
    slug = pub.slug;
    expect(pub).toMatchObject({ version: 1, license: "CC-BY-4.0", author: { name: "Ada Owner" }, verification: "proposed", hazards: ["high_temperature"], status: "published" });

    const detail = (await api(visitor, "GET", `/community/publications/${slug}`)).json().data;
    expect(detail.readme).toContain("Sun-tracking lamp");
    expect(detail.files.map((f: { path: string }) => f.path)).toEqual(expect.arrayContaining(["README.md", "firmware/main/main.ino", "bom/price-list.json"]));
    expect(detail.mine).toBe(false);
    const f = (await api(visitor, "GET", `/community/publications/${slug}/file?path=firmware/main/main.ino`)).json().data;
    expect(f.content).toContain("void setup");
    expect((await api(visitor, "GET", `/community/publications/${slug}/file?path=nope.txt`)).statusCode).toBe(404);
    // Publishing doesn't open the live project.
    expect((await api(visitor, "GET", `/projects/${pid}/files`)).statusCode).toBe(403);
    // Signed-out readers can read published work, but can't act on it.
    const anon = await api(null, "GET", `/community/publications/${slug}`);
    expect(anon.statusCode).toBe(200);
    expect(anon.json().data).toMatchObject({ mine: false, followingAuthor: false });
    expect((await api(null, "POST", `/community/publications/${slug}/fork`, {})).statusCode).toBe(401);
    expect((await api(null, "POST", `/community/publications/${slug}/comments`, { body: "hi" })).statusCode).toBe(401);
    expect((await api(null, "GET", "/community/publications?following=1")).statusCode).toBe(401);
  });
  it("is a snapshot: later edits don't change it until you publish again", async () => {
    const list = (await api(owner, "GET", `/projects/${pid}/files`)).json().data as { path: string; id: string; revision: number }[];
    const readme = list.find((f) => f.path === "README.md")!;
    await api(owner, "PUT", `/projects/${pid}/files/${readme.id}`, { content: `${README}\nSecond edition.\n`, baseRevision: readme.revision });
    expect((await api(visitor, "GET", `/community/publications/${slug}`)).json().data.readme).not.toContain("Second edition");
    const v2 = await api(owner, "POST", `/projects/${pid}/publish`, { ...PUBLISH, hazardsReviewed: true, changeNote: "Added the second edition" });
    expect(v2.json().data.version).toBe(2);
    const detail = (await api(visitor, "GET", `/community/publications/${slug}`)).json().data;
    expect(detail.readme).toContain("Second edition");
    expect(detail.versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    expect(detail.versions[0].changeNote).toBe("Added the second edition");
    const old = (await api(visitor, "GET", `/community/publications/${slug}/file?path=README.md&version=1`)).json().data;
    expect(old.content).not.toContain("Second edition");
  });
  it("never publishes a level the records don't back", async () => {
    const db = await getDb();
    await new ProjectRepository(db).update(new ObjectId(pid), { verification: { level: "tested" } });
    const r = await api(owner, "POST", `/projects/${pid}/publish`, { ...PUBLISH, hazardsReviewed: true });
    expect(r.json().data.verification).toBe("simulated"); // what the evidence supports
    await new ProjectRepository(db).update(new ObjectId(pid), { verification: { level: "proposed" } });
  });
});

describe("discovery", () => {
  it("lists published work and filters it", async () => {
    const all = (await api(visitor, "GET", "/community/publications")).json().data;
    expect(all.items.map((i: { slug: string }) => i.slug)).toContain(slug);
    const q = (s: string) => api(visitor, "GET", `/community/publications?${s}`).then((r) => r.json().data.items.length);
    expect(await q("q=tracking")).toBe(1);
    expect(await q("q=servo")).toBe(1); // tag and summary
    expect(await q("q=zzz")).toBe(0);
    expect(await q("category=education")).toBe(1);
    expect(await q("category=energy")).toBe(0);
    expect(await q("license=MIT")).toBe(0);
    expect(await q("minVerification=built")).toBe(0);
    expect((await api(visitor, "GET", "/community/publications?category=bogus")).statusCode).toBe(400);
    expect((await api(visitor, "GET", "/community/publications?q=.*")).json().data.items.length).toBe(0); // not a regex
  });
});

describe("forking", () => {
  let forkId = "";
  it("copies the snapshot into the forker's own project with attribution, and no inherited claims", async () => {
    const r = await api(maker, "POST", `/community/publications/${slug}/fork`, {});
    expect(r.statusCode, r.body).toBe(201);
    forkId = r.json().data.projectId;
    const project = (await api(maker, "GET", `/projects/${forkId}`)).json().data;
    expect(project).toMatchObject({ title: "Sun tracking lamp (fork)", visibility: "private", safetyHazards: ["high_temperature"], verification: { level: "proposed" } });
    expect(project.forkedFrom).toMatchObject({ slug, version: 3, authorName: "Ada Owner", license: "CC-BY-4.0" });
    const files = (await api(maker, "GET", `/projects/${forkId}/files`)).json().data as { path: string; origin: string; verification: string }[];
    expect(files.map((f) => f.path)).toEqual(expect.arrayContaining(["README.md", "firmware/main/main.ino", "docs/ATTRIBUTION.md"]));
    expect(files.every((f) => f.origin === "forked" && f.verification === "draft")).toBe(true);
    const attr = files.find((f) => f.path === "docs/ATTRIBUTION.md") as unknown as { id: string };
    const content = (await api(maker, "GET", `/projects/${forkId}/files/${attr.id}`)).json().data.content;
    expect(content).toContain("Ada Owner");
    expect(content).toContain("CC-BY-4.0");
    expect((await api(owner, "GET", `/projects/${forkId}`)).statusCode).toBe(403); // the fork is the forker's
    expect((await api(visitor, "GET", `/community/publications/${slug}`)).json().data.forks).toBe(1);
  });
  it("can fork an earlier version", async () => {
    const r = await api(visitor, "POST", `/community/publications/${slug}/fork`, { version: 1 });
    const id = r.json().data.projectId;
    const p = (await api(visitor, "GET", `/projects/${id}`)).json().data;
    expect(p.forkedFrom.version).toBe(1);
    expect((await api(visitor, "POST", `/community/publications/${slug}/fork`, { version: 9 })).statusCode).toBe(404);
  });
  it("respects view-only publications", async () => {
    const p2 = await createProject(app, owner.cookie, "Locked design");
    await api(owner, "POST", `/projects/${p2}/files`, { path: "README.md", content: README });
    const pub = (await api(owner, "POST", `/projects/${p2}/publish`, { ...PUBLISH, title: "Locked design", license: "view-only" })).json().data;
    expect((await api(visitor, "GET", `/community/publications/${pub.slug}`)).statusCode).toBe(200);
    const r = await api(visitor, "POST", `/community/publications/${pub.slug}/fork`, {});
    expect(r.statusCode).toBe(403);
    expect(r.json().error.message).toMatch(/view-only/);
  });
  it("a fork can be published and keeps its lineage", async () => {
    await nameUser(visitor, "Vera Visitor");
    const list = (await api(maker, "GET", `/projects/${forkId}/files`)).json().data as { path: string }[];
    expect(list.length).toBeGreaterThan(0);
    const pub = await api(maker, "POST", `/projects/${forkId}/publish`, { ...PUBLISH, title: "Sun lamp, shorter cable", hazardsReviewed: true });
    expect(pub.statusCode, pub.body).toBe(201);
    const detail = (await api(visitor, "GET", `/community/publications/${pub.json().data.slug}`)).json().data;
    expect(detail.forkedFrom).toMatchObject({ slug, title: "Sun tracking lamp", authorName: "Ada Owner" });
  });
});

describe("independent reports", () => {
  it("only people who forked it, and not the author, can report; one report each", async () => {
    const body = { result: "reproduced", notes: "Built it from the fork; the servo tracks the lamp as described." };
    expect((await api(owner, "PUT", `/community/publications/${slug}/reports`, body)).statusCode).toBe(403);
    const stranger = await registerUser(app);
    expect((await api(stranger, "PUT", `/community/publications/${slug}/reports`, body)).statusCode).toBe(403);
    expect((await api(maker, "PUT", `/community/publications/${slug}/reports`, { result: "reproduced", notes: "short" })).statusCode).toBe(400);
    const r = await api(maker, "PUT", `/community/publications/${slug}/reports`, body);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().data).toHaveLength(1);
    const again = await api(maker, "PUT", `/community/publications/${slug}/reports`, { result: "partial", notes: "On second look the servo jitters a lot." });
    expect(again.json().data).toHaveLength(1);
    expect(again.json().data[0]).toMatchObject({ result: "partial", mine: true });
  });
  it("'reproduced' appears only after a successful independent report, and sorts first", async () => {
    let d = (await api(visitor, "GET", `/community/publications/${slug}`)).json().data;
    expect(d.verification).not.toBe("reproduced");
    expect(d.reproductions).toEqual({ reproduced: 0, partial: 1, failed: 0 });
    await api(maker, "PUT", `/community/publications/${slug}/reports`, { result: "reproduced", notes: "Fixed the cable and it tracks the sun properly now." });
    d = (await api(visitor, "GET", `/community/publications/${slug}`)).json().data;
    expect(d.verification).toBe("reproduced");
    expect(d.reproductions.reproduced).toBe(1);
    const other = await createProject(app, owner.cookie, "Other");
    await api(owner, "POST", `/projects/${other}/files`, { path: "README.md", content: README });
    await api(owner, "POST", `/projects/${other}/publish`, { ...PUBLISH, title: "Another design" });
    const sorted = (await api(visitor, "GET", "/community/publications?sort=verified")).json().data.items;
    expect(sorted[0].slug).toBe(slug);
    expect((await api(visitor, "GET", "/community/publications?minVerification=reproduced")).json().data.items.map((i: { slug: string }) => i.slug)).toEqual([slug]);
  });
});

describe("discussion", () => {
  let commentId = "";
  it("members can comment; bodies are plain text and validated", async () => {
    expect((await api(maker, "POST", `/community/publications/${slug}/comments`, { body: "  " })).statusCode).toBe(400);
    const r = await api(maker, "POST", `/community/publications/${slug}/comments`, { body: "Which servo did you use? <script>alert(1)</script>" });
    expect(r.statusCode).toBe(201);
    commentId = r.json().data.id;
    const list = (await api(visitor, "GET", `/community/publications/${slug}/comments`)).json().data;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ author: { name: "Maker Mo" }, mine: false });
    expect(list[0].body).toContain("<script>"); // stored as text; the client shows it as text
    expect((await api(visitor, "GET", `/community/publications/${slug}`)).json().data.comments).toBe(1);
  });
  it("only the writer or the publication's owner can remove one", async () => {
    expect((await api(visitor, "DELETE", `/community/publications/${slug}/comments/${commentId}`)).statusCode).toBe(403);
    expect((await api(owner, "DELETE", `/community/publications/${slug}/comments/${commentId}`)).statusCode).toBe(200);
    expect((await api(owner, "GET", `/community/publications/${slug}`)).json().data.comments).toBe(0);
    const c = await api(visitor, "POST", `/community/publications/${slug}/comments`, { body: "Nice build." });
    expect((await api(visitor, "DELETE", `/community/publications/${slug}/comments/${c.json().data.id}`)).statusCode).toBe(200);
  });
});

describe("withdrawing", () => {
  it("hides it from everyone but the author; forks keep their copy; it can come back", async () => {
    const r = await api(owner, "POST", `/projects/${pid}/unpublish`);
    expect(r.statusCode).toBe(200);
    expect((await api(visitor, "GET", `/community/publications/${slug}`)).statusCode).toBe(404);
    expect((await api(visitor, "POST", `/community/publications/${slug}/fork`, {})).statusCode).toBe(404);
    expect((await api(visitor, "GET", "/community/publications")).json().data.items.map((i: { slug: string }) => i.slug)).not.toContain(slug);
    const mine = (await api(owner, "GET", "/community/mine")).json().data;
    expect(mine.find((m: { slug: string }) => m.slug === slug).status).toBe("withdrawn");
    expect((await api(owner, "GET", `/community/publications/${slug}`)).statusCode).toBe(200);
    expect((await api(owner, "POST", `/community/publications/${slug}/comments`, { body: "Hello" })).statusCode).toBe(409);
    const forks = (await api(maker, "GET", "/projects")).json().data.items as { forkedFrom: unknown }[];
    expect(forks.some((p) => p.forkedFrom)).toBe(true);
    const back = await api(owner, "POST", `/projects/${pid}/publish`, { ...PUBLISH, hazardsReviewed: true });
    expect(back.json().data).toMatchObject({ slug, status: "published", version: 4 });
  });
});

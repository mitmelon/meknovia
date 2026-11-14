import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProject, registerUser, setupApp, teardownApp } from "../helpers.js";

let app: FastifyInstance;
type U = { cookie: string; userId: string };
let ada: U, bo: U, cy: U, mod: U;
let slug = "";
const api = (u: U | null, method: "GET" | "POST" | "PUT" | "DELETE" | "PATCH", url: string, payload?: unknown) =>
  app.inject({ method, url: `/api/v1${url}`, headers: u ? { cookie: u.cookie } : {}, ...(payload !== undefined ? { payload: payload as object } : {}) });
const unread = async (u: U) => (await api(u, "GET", "/notifications")).json().data as { items: { type: string; message: string; read: boolean }[]; unread: number };
const README = "# Solar tracker\n\nA small panel on a servo that turns to face the brightest light, using two light sensors.\n";

beforeAll(async () => {
  app = await setupApp();
  ada = await registerUser(app);
  bo = await registerUser(app);
  cy = await registerUser(app);
  const reg = await app.inject({ method: "POST", url: "/api/v1/auth/register", payload: { email: "moderator@meknovia.test", password: "testpass123" } });
  mod = { cookie: String(reg.headers["set-cookie"]).split(";")[0]!, userId: reg.json().data.id };
  for (const [u, n] of [[ada, "Ada"], [bo, "Bo"], [cy, "Cy"], [mod, "Mo"]] as const) await api(u, "PATCH", "/auth/profile", { displayName: n });
});
afterAll(async () => teardownApp(app));

const publish = async (u: U, title: string) => {
  const pid = await createProject(app, u.cookie, title);
  await api(u, "POST", `/projects/${pid}/files`, { path: "README.md", content: README });
  const r = await api(u, "POST", `/projects/${pid}/publish`, { title, summary: "Turns a small solar panel toward the light.", category: "energy", license: "CC-BY-4.0", tags: [], rightsToShare: true });
  expect(r.statusCode, r.body).toBeLessThan(300);
  return r.json().data.slug as string;
};

describe("following and notifications", () => {
  it("followers hear about new work; the following filter shows only followed authors", async () => {
    expect((await api(bo, "PUT", `/community/authors/${ada.userId}/follow`)).json().data).toEqual({ following: true });
    expect((await api(bo, "PUT", `/community/authors/${bo.userId}/follow`)).statusCode).toBe(400);
    expect((await api(bo, "PUT", "/community/authors/000000000000000000000000/follow")).statusCode).toBe(404);
    expect((await unread(ada)).items[0]).toMatchObject({ type: "follower", message: "Bo started following you" });

    slug = await publish(ada, "Solar tracker");
    await publish(cy, "Cy's clock");
    expect((await unread(bo)).items[0]).toMatchObject({ type: "followed_published", message: 'Ada published "Solar tracker"' });
    expect((await unread(cy)).items.filter((n) => n.type === "followed_published")).toEqual([]);

    const followed = (await api(bo, "GET", "/community/publications?following=1")).json().data.items;
    expect(followed.map((p: { title: string }) => p.title)).toEqual(["Solar tracker"]);
    expect((await api(bo, "GET", `/community/publications/${slug}`)).json().data.followingAuthor).toBe(true);
  });

  it("comments and forks notify the author, never yourself; marking read works", async () => {
    await api(bo, "POST", `/community/publications/${slug}/comments`, { body: "Lovely build" });
    await api(ada, "POST", `/community/publications/${slug}/comments`, { body: "Thanks!" });
    await api(bo, "POST", `/community/publications/${slug}/fork`, {});
    const n = await unread(ada);
    expect(n.items.slice(0, 2).map((x) => x.type)).toEqual(["fork", "comment"]);
    expect(n.items.filter((x) => x.message.startsWith("Ada"))).toEqual([]);
    expect((await api(ada, "POST", "/notifications/read", {})).json().data.unread).toBe(0);
    expect((await api(null, "GET", "/notifications")).statusCode).toBe(401);
  });

  it("unfollowing removes them from the filter", async () => {
    await api(bo, "DELETE", `/community/authors/${ada.userId}/follow`);
    expect((await api(bo, "GET", "/community/publications?following=1")).json().data.items).toEqual([]);
  });
});

describe("abuse reports and moderation", () => {
  let flagId = "";
  it("members report; the author can't report their own work; only moderators see the queue", async () => {
    expect((await api(ada, "POST", `/community/publications/${slug}/flags`, { reason: "spam" })).statusCode).toBe(400);
    expect((await api(null, "POST", `/community/publications/${slug}/flags`, { reason: "spam" })).statusCode).toBe(401);
    expect((await api(bo, "POST", `/community/publications/${slug}/flags`, { reason: "nonsense" })).statusCode).toBe(400);
    expect((await api(bo, "POST", `/community/publications/${slug}/flags`, { reason: "unsafe", details: "No warning about the battery" })).statusCode).toBe(201);
    expect((await api(bo, "POST", `/community/publications/${slug}/flags`, { reason: "unsafe" })).statusCode).toBe(201); // again: still one report
    expect((await api(cy, "POST", `/community/publications/${slug}/flags`, { reason: "unsafe" })).statusCode).toBe(201);
    expect((await api(bo, "GET", "/moderation/status")).json().data.moderator).toBe(false);
    expect((await api(bo, "GET", "/moderation/flags")).statusCode).toBe(403);
    expect((await api(mod, "GET", "/moderation/status")).json().data.moderator).toBe(true);
    const q = (await api(mod, "GET", "/moderation/flags")).json().data;
    expect(q).toHaveLength(1);
    expect(q[0]).toMatchObject({ targetType: "publication", reports: 2, reason: "unsafe", publication: { slug } });
    flagId = q[0].id;
  });

  it("hiding removes it from the community except for its author and moderators, and tells the author", async () => {
    expect((await api(bo, "POST", `/moderation/flags/${flagId}`, { action: "hide" })).statusCode).toBe(403);
    expect((await api(mod, "POST", `/moderation/flags/${flagId}`, { action: "hide", note: "Add the battery warning, then ask us to restore it." })).statusCode).toBe(200);
    expect((await api(null, "GET", `/community/publications/${slug}`)).statusCode).toBe(404);
    expect((await api(bo, "GET", `/community/publications/${slug}`)).statusCode).toBe(404);
    expect((await api(null, "GET", "/community/publications")).json().data.items.map((p: { slug: string }) => p.slug)).not.toContain(slug);
    expect((await api(ada, "GET", `/community/publications/${slug}`)).json().data.status).toBe("hidden");
    expect((await api(mod, "GET", `/community/publications/${slug}`)).statusCode).toBe(200);
    expect((await unread(ada)).items[0]).toMatchObject({ type: "moderation", message: expect.stringContaining("hidden") });
    expect((await api(mod, "GET", "/moderation/flags")).json().data).toEqual([]);
    // Members can't see (or report) hidden work; a moderator restores it from the original report.
    expect((await api(cy, "POST", `/community/publications/${slug}/flags`, { reason: "other" })).statusCode).toBe(404);
    expect((await api(mod, "POST", `/moderation/flags/${flagId}`, { action: "restore" })).statusCode).toBe(200);
    expect((await api(null, "GET", `/community/publications/${slug}`)).statusCode).toBe(200);
  });

  it("a reported comment can be removed; its author is told", async () => {
    const c = (await api(cy, "POST", `/community/publications/${slug}/comments`, { body: "buy cheap pills" })).json().data;
    expect((await api(cy, "POST", `/community/publications/${slug}/flags`, { reason: "spam", commentId: c.id })).statusCode).toBe(400);
    expect((await api(bo, "POST", `/community/publications/${slug}/flags`, { reason: "spam", commentId: c.id })).statusCode).toBe(201);
    const f = (await api(mod, "GET", "/moderation/flags")).json().data.find((x: { targetType: string }) => x.targetType === "comment");
    expect(f.comment.body).toBe("buy cheap pills");
    expect((await api(mod, "POST", `/moderation/flags/${f.id}`, { action: "hide" })).statusCode).toBe(400);
    expect((await api(mod, "POST", `/moderation/flags/${f.id}`, { action: "remove_comment" })).statusCode).toBe(200);
    const left = (await api(null, "GET", `/community/publications/${slug}/comments`)).json().data;
    expect(left.map((x: { body: string }) => x.body)).not.toContain("buy cheap pills");
    expect((await unread(cy)).items[0]).toMatchObject({ type: "moderation", message: expect.stringContaining("comment") });
  });
});

import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/server/app.js";
import { closeDb, getDb } from "../../src/server/db/mongo.js";
import { closeRedis } from "../../src/server/db/redis.js";
import { closeQueues } from "../../src/server/queues/index.js";

/**
 * Shared end-to-end harness: the real app on a random port, serving the built
 * client, against the isolated e2e database, driven by real Chrome.
 */
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
export const SHOTS = process.env.E2E_SCREENSHOTS ?? "/tmp/meknovia-e2e";

export interface Member {
  name: string;
  cookie: string;
  ctx: BrowserContext;
  page: Page;
  /** JSON API call as this member. */
  call: <T = any>(method: string, url: string, body?: unknown) => Promise<{ status: number; data: T; headers: Headers }>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export interface E2E {
  base: string;
  /** Uncaught page errors and CSP violations from every member's page. */
  pageErrors: string[];
  cspViolations: string[];
  member: (name: string, viewport?: { width: number; height: number }, email?: string) => Promise<Member>;
  /** A browser page with no account at all. */
  anonymous: () => Promise<Page>;
  shot: (page: Page, name: string) => Promise<Buffer>;
  stop: () => Promise<void>;
}

export async function startE2E(): Promise<E2E> {
  if (!existsSync("dist/client/index.html")) throw new Error("Run `npm run build` before the e2e tests");
  const db = await getDb();
  if (db.databaseName !== "meknovia_e2e") throw new Error("Refusing to run e2e against a non-e2e database");
  await db.dropDatabase();
  await mkdir(SHOTS, { recursive: true });
  const app: FastifyInstance = await buildApp({ logger: false, serveClient: true });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const addr = app.server.address();
  const base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
  const browser: Browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
  const pageErrors: string[] = [];
  const cspViolations: string[] = [];

  const request = async (cookie: string, method: string, url: string, body?: unknown) => {
    const res = await fetch(`${base}/api/v1${url}`, {
      method,
      headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    const json = text ? (JSON.parse(text) as { data?: unknown }) : {};
    return { status: res.status, data: json.data as never, headers: res.headers };
  };

  const member = async (name: string, viewport = { width: 1440, height: 900 }, email?: string): Promise<Member> => {
    const reg = await request("", "POST", "/auth/register", { email: email ?? `${name.replace(/\W/g, "").toLowerCase()}${Date.now()}${Math.random().toString(36).slice(2, 6)}@meknovia.test`, password: "testpass123" });
    const cookie = reg.headers.getSetCookie().find((c) => c.startsWith("mek_session="))!.split(";")[0]!;
    await request(cookie, "PUT", "/auth/onboarding", { displayName: name, country: "NG", currency: "USD", experienceLevel: "beginner", explanationLevel: "detailed", interests: [] });
    const ctx = await browser.newContext({ viewport });
    await ctx.addCookies([{ name: "mek_session", value: cookie.split("=")[1]!, url: base }]);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => pageErrors.push(e.message));
    page.on("console", (m) => /Content Security Policy|violates the following/i.test(m.text()) && cspViolations.push(m.text().slice(0, 300)));
    return { name, cookie, ctx, page, call: (method, url, body) => request(cookie, method, url, body) };
  };

  const anonymous = async (): Promise<Page> => {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    page.on("pageerror", (e) => pageErrors.push(e.message));
    return page;
  };

  return {
    base,
    pageErrors,
    cspViolations,
    member,
    anonymous,
    shot: (page, name) => page.screenshot({ path: join(SHOTS, `${name}.png`) }),
    stop: async () => {
      await browser.close();
      await app.close();
      await (await getDb()).dropDatabase();
      await rm(".e2e-storage", { recursive: true, force: true });
      await closeQueues();
      await Promise.allSettled([closeDb(), closeRedis()]);
    },
  };
}

/** Read a project file's content by path, or null when it doesn't exist. */
export async function fileContent(m: Member, projectId: string, path: string): Promise<string | null> {
  const list = (await m.call<{ id: string; path: string }[]>("GET", `/projects/${projectId}/files`)).data;
  const f = list.find((x) => x.path === path);
  return f ? (await m.call<{ content: string }>("GET", `/projects/${projectId}/files/${f.id}`)).data.content : null;
}

/** Drag with the mouse from the centre of one element to another (React Flow handles, photos). */
export async function drag(page: Page, from: ReturnType<Page["locator"]>, to: ReturnType<Page["locator"]>): Promise<void> {
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 - 3, b.y + b.height / 2 - 3, { steps: 8 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 });
  await page.mouse.up();
}

/** A real, decodable solid-colour PNG (browsers render it, so it has a size on screen). */
export function solidPng(w: number, h: number): Buffer {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 0x2f)]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(Array(h).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}

/** Upload files to a project's assets as this member (multipart, like the browser does). */
export async function uploadAsset(e: E2E, m: Member, projectId: string, name: string, data: Buffer, type: string): Promise<number> {
  const form = new FormData();
  form.append("files", new Blob([new Uint8Array(data)], { type }), name);
  return (await fetch(`${e.base}/api/v1/projects/${projectId}/assets`, { method: "POST", headers: { cookie: m.cookie }, body: form })).status;
}

import type { FastifyInstance } from "fastify";
import { rm } from "node:fs/promises";
import { buildApp } from "../src/server/app.js";
import { getDb, closeDb } from "../src/server/db/mongo.js";
import { closeRedis } from "../src/server/db/redis.js";
import { closeQueues } from "../src/server/queues/index.js";
import { AiRegistry } from "../src/server/ai/registry.js";
import type { AiAdapter } from "../src/server/ai/types.js";

/** Boot the real application against the isolated test database. */
export async function setupApp(): Promise<FastifyInstance> {
  const db = await getDb();
  if (db.databaseName !== "meknovia_test") {
    throw new Error(`Refusing to run tests against database "${db.databaseName}"`);
  }
  await db.dropDatabase();
  return buildApp({ logger: false, serveClient: false });
}

/** Build a multipart/form-data body for app.inject(). */
export function multipart(
  files: { field?: string; name: string; data: Buffer; type?: string }[],
  fields: Record<string, string> = {},
): { payload: Buffer; headers: Record<string, string> } {
  const boundary = `----meknovia${Math.random().toString(16).slice(2)}`;
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  for (const f of files) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${f.field ?? "files"}"; filename="${f.name}"\r\nContent-Type: ${f.type ?? "application/octet-stream"}\r\n\r\n`,
      ),
      f.data,
      Buffer.from("\r\n"),
    );
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
}

/** Minimal valid file headers for content-type sniffing. */
export const FIXTURES = {
  png: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]),
  pdf: Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n"),
  mp4: Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypmp42"), Buffer.alloc(2048, 7)]),
  svg: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect/></svg>'),
  text: Buffer.from("// blink.ino\nvoid setup() {}\nvoid loop() {}\n"),
};

export async function createProject(app: FastifyInstance, cookie: string, title = "Test project") {
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/projects",
    headers: { cookie },
    payload: { title, description: "A test project.", type: "invention" },
  });
  if (res.statusCode !== 201) throw new Error(`create project failed: ${res.body}`);
  return res.json().data.id as string;
}

export async function teardownApp(app: FastifyInstance): Promise<void> {
  await rm(".test-storage", { recursive: true, force: true });
  await app.close();
  const db = await getDb();
  await db.dropDatabase();
  await closeQueues();
  await Promise.allSettled([closeDb(), closeRedis()]);
}

let counter = 0;
/** Register a fresh user and return their session cookie. */
export async function registerUser(
  app: FastifyInstance,
): Promise<{ cookie: string; userId: string; email: string }> {
  const email = `user${Date.now()}${counter++}@meknovia.test`;
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email, password: "testpass123" },
  });
  if (res.statusCode !== 201) throw new Error(`register failed: ${res.body}`);
  const session = res.cookies.find((c) => c.name === "mek_session");
  if (!session) throw new Error("no session cookie set");
  return { cookie: `mek_session=${session.value}`, userId: res.json().data.id, email };
}

/** 16-bit mono PCM WAV of `seconds` silence. */
export function wav(seconds = 1, rate = 16_000): Buffer {
  const data = Buffer.alloc(Math.round(seconds * rate) * 2);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0, "ascii"); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8, "ascii");
  h.write("fmt ", 12, "ascii"); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36, "ascii"); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/**
 * A fake AI provider for agent tests. `reply` is a fixed answer, a list used in
 * order (the last one repeats; an Error is thrown), or a function of the system
 * prompt and call number. Every request's messages are recorded in `seen`.
 */
export function fakeRegistry(
  reply: string | (string | Error)[] | ((system: string, calls: number) => string),
  opts: { vision?: boolean; seen?: string[][] } = {},
): AiRegistry {
  let calls = 0;
  const adapter: AiAdapter = {
    meta: () => ({
      provider: "google", models: { primary: "fake", fast: "fake", image: null },
      capabilities: opts.vision === false ? ["coding", "reasoning", "fast"] : ["coding", "reasoning", "fast", "vision"],
      configured: true, available: true, source: "server",
    }),
    modelFor: () => "fake",
    chat: async (req) => {
      opts.seen?.push(req.messages.map((m) => m.content));
      const n = calls++;
      const r = typeof reply === "string" ? reply : Array.isArray(reply) ? reply[Math.min(n, reply.length - 1)]! : reply(req.messages[0]?.content ?? "", n);
      if (r instanceof Error) throw r;
      return { content: r, model: "fake", provider: "google", tokensIn: 1, tokensOut: 1, costUsd: null };
    },
  };
  return new AiRegistry([adapter]);
}

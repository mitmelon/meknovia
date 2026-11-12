import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { getDb, COLLECTIONS } from "../db/mongo.js";
import { oid, unauthorized } from "../utils/index.js";
import { ObjectId } from "mongodb";

/** Authenticated session shape attached to the request. */
export interface SessionUser {
  userId: string;
  email: string;
  displayName: string | null;
  onboarded: boolean;
}

declare module "fastify" {
  interface FastifyRequest {
    user?: SessionUser;
  }
}

export const SESSION_COOKIE = "mek_session";

/**
 * Auth plugin: on every request, read the session cookie, look up the
 * session in MongoDB, and attach the user to the request.
 *
 * Sessions are stored server-side; the cookie is an opaque token only.
 * This keeps nothing sensitive in the browser.
 */
export async function authPlugin(app: FastifyInstance): Promise<void> {
  app.decorateRequest("user", undefined);

  app.addHook("onRequest", async (req: FastifyRequest, _reply: FastifyReply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (!token) return;

    try {
      const db = await getDb();
      const session = await db.collection("sessions").findOne({ token });
      if (!session) return;
      if (session.expiresAt && new Date(session.expiresAt) < new Date()) {
        await db.collection("sessions").deleteOne({ token });
        return;
      }
      const user = await db.collection("users").findOne({ _id: session.userId });
      if (!user) return;

      req.user = {
        userId: oid(user._id as ObjectId),
        email: user.email,
        displayName: user.displayName ?? null,
        onboarded: Boolean(user.onboarded),
      };
    } catch {
      // If the DB is down, leave user undefined — routes will 401 as needed.
    }
  });
}

/** Helper to set a session cookie. */
export async function createSession(
  reply: FastifyReply,
  userIdIn: ObjectId | string,
): Promise<string> {
  const userId = typeof userIdIn === "string" ? new ObjectId(userIdIn) : userIdIn;
  const db = await getDb();
  const token = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30); // 30 days
  await db.collection("sessions").insertOne({
    token,
    userId,
    createdAt: new Date(),
    expiresAt,
  });
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
  return token;
}

/** Helper to clear the session cookie. */
export async function destroySession(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const token = req.cookies[SESSION_COOKIE];
  if (token) {
    const db = await getDb();
    await db.collection("sessions").deleteOne({ token });
  }
  reply.clearCookie(SESSION_COOKIE, { path: "/" });
}

/** Guard: requires an authenticated user. */
export function requireAuth(req: FastifyRequest): SessionUser {
  if (!req.user) throw unauthorized("You must be logged in");
  return req.user;
}

/**
 * Fastify preHandler. Must be async: a non-async hook is expected to call a
 * `done` callback, otherwise the request hangs. Throwing rejects with 401.
 */
export async function authGuard(req: FastifyRequest): Promise<void> {
  requireAuth(req);
}

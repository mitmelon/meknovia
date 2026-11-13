import { ObjectId, type Db } from "mongodb";
import type { FastifyRequest } from "fastify";
import { AUDIT_EVENT_LABELS, type AuditEvent, type AuditEventType } from "@meknovia/shared";
import { COLLECTIONS } from "../../db/mongo.js";

interface AuditDoc {
  _id: ObjectId;
  userId: ObjectId;
  type: AuditEventType;
  detail: string | null;
  ip: string | null;
  userAgent: string | null;
  at: Date;
}

/** A short, readable device name from a User-Agent string ("Chrome on Linux"). */
export function deviceName(ua: string | null | undefined): string | null {
  if (!ua) return null;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : null;
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? os ?? ua.slice(0, 40);
}

/**
 * Security-relevant account events: who did what, when, from where. Never
 * stores secrets, passwords or key material. Kept for 400 days.
 */
export class AuditService {
  constructor(private db: Db) {}
  private col() {
    return this.db.collection<AuditDoc>(COLLECTIONS.auditLog);
  }

  async record(userId: ObjectId | string | null | undefined, type: AuditEventType, req?: FastifyRequest, detail?: string): Promise<void> {
    if (!userId) return;
    try {
      await this.col().insertOne({
        _id: new ObjectId(),
        userId: typeof userId === "string" ? new ObjectId(userId) : userId,
        type,
        detail: detail?.slice(0, 200) ?? null,
        ip: req?.ip ?? null,
        userAgent: (req?.headers["user-agent"] as string | undefined)?.slice(0, 300) ?? null,
        at: new Date(),
      });
    } catch (err) {
      // An audit failure must never block the action itself, but it must be visible.
      console.error("[audit] could not record event", type, err);
    }
  }

  /** For failed sign-ins: attribute the attempt to the account if the email exists. */
  async userIdByEmail(email: string): Promise<ObjectId | null> {
    const u = await this.db.collection(COLLECTIONS.users).findOne({ email: email.trim().toLowerCase() }, { projection: { _id: 1 } });
    return (u?._id as ObjectId | undefined) ?? null;
  }

  async list(userId: string, limit = 30): Promise<AuditEvent[]> {
    const docs = await this.col().find({ userId: new ObjectId(userId) }).sort({ at: -1 }).limit(Math.min(100, limit)).toArray();
    return docs.map((d) => ({
      id: d._id.toString(), type: d.type, label: AUDIT_EVENT_LABELS[d.type] ?? d.type, detail: d.detail,
      ip: d.ip, device: deviceName(d.userAgent), at: d.at.toISOString(),
    }));
  }
}

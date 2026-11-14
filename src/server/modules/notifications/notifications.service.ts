import { ObjectId, type Db } from "mongodb";
import { markNotificationsReadSchema, type Notification, type NotificationType } from "@meknovia/shared";
import { COLLECTIONS } from "../../db/mongo.js";
import { oid } from "../../utils/index.js";

interface NotificationDoc { _id: ObjectId; userId: ObjectId; type: NotificationType; message: string; link: string | null; read: boolean; createdAt: Date }

/** In-app notifications. Sending one never fails the action that caused it. */
export class NotificationService {
  constructor(private readonly db: Db) {}
  private get col() { return this.db.collection<NotificationDoc>(COLLECTIONS.notifications); }

  async notify(userIds: (string | ObjectId)[], n: { type: NotificationType; message: string; link?: string | null; except?: string | null }): Promise<void> {
    const to = [...new Set(userIds.map(String))].filter((u) => u !== n.except && ObjectId.isValid(u));
    if (!to.length) return;
    try {
      const now = new Date();
      await this.col.insertMany(to.map((u) => ({ _id: new ObjectId(), userId: new ObjectId(u), type: n.type, message: n.message.slice(0, 300), link: n.link ?? null, read: false, createdAt: now })));
    } catch (e) {
      console.error("[notifications] could not record:", (e as Error).message);
    }
  }

  async list(userId: string): Promise<{ items: Notification[]; unread: number }> {
    const uid = new ObjectId(userId);
    const [docs, unread] = await Promise.all([
      this.col.find({ userId: uid }).sort({ createdAt: -1 }).limit(50).toArray(),
      this.col.countDocuments({ userId: uid, read: false }),
    ]);
    return { items: docs.map((d) => ({ id: oid(d._id), type: d.type, message: d.message, link: d.link, read: d.read, createdAt: d.createdAt.toISOString() })), unread };
  }

  /** Mark some, or all, as read. */
  async markRead(userId: string, input: unknown): Promise<{ unread: number }> {
    const { ids } = markNotificationsReadSchema.parse(input ?? {});
    const uid = new ObjectId(userId);
    await this.col.updateMany(ids ? { userId: uid, _id: { $in: ids.map((i) => new ObjectId(i)) } } : { userId: uid }, { $set: { read: true } });
    return { unread: await this.col.countDocuments({ userId: uid, read: false }) };
  }

}

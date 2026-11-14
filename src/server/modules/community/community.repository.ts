import { ObjectId, type Db, type Filter, type Sort } from "mongodb";
import type { CategoryId, LicenseId, VerificationLevel, SafetyHazard } from "@meknovia/shared";
import { COLLECTIONS } from "../../db/mongo.js";

export interface PublicationDoc {
  _id: ObjectId;
  slug: string;
  ownerId: ObjectId;
  sourceProjectId: ObjectId;
  title: string;
  summary: string;
  category: CategoryId;
  license: LicenseId;
  tags: string[];
  latestVersion: number;
  status: "published" | "withdrawn" | "hidden";
  /** Level of the latest version (a claim backed by the project's records at publish time). */
  verification: VerificationLevel;
  /** Used for sorting: independent reproduction outranks everything else. */
  verificationRank: number;
  repro: { reproduced: number; partial: number; failed: number };
  buildability: number | null;
  hazards: SafetyHazard[];
  forkCount: number;
  commentCount: number;
  forkedFrom: { publicationId: string; slug: string; title: string; authorName: string; version: number; license: string } | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface FollowDoc { _id: ObjectId; followerId: ObjectId; authorId: ObjectId; createdAt: Date }
export interface FlagDoc {
  _id: ObjectId;
  targetType: "publication" | "comment";
  targetId: ObjectId;
  publicationId: ObjectId;
  reporterId: ObjectId;
  reason: "spam" | "unsafe" | "copyright" | "abusive" | "other";
  details: string;
  status: "open" | "dismissed" | "actioned";
  createdAt: Date;
}
export interface VersionDoc {
  _id: ObjectId;
  publicationId: ObjectId;
  version: number;
  files: { path: string; kind: string; size: number; content: string }[];
  readme: string | null;
  verification: VerificationLevel;
  buildability: number | null;
  hazards: SafetyHazard[];
  projectType: string;
  projectRevision: number;
  changeNote: string | null;
  createdAt: Date;
}
export interface CommentDoc {
  _id: ObjectId;
  publicationId: ObjectId;
  authorId: ObjectId;
  body: string;
  createdAt: Date;
}
export interface ReproductionDoc {
  _id: ObjectId;
  publicationId: ObjectId;
  authorId: ObjectId;
  version: number;
  result: "reproduced" | "partial" | "failed";
  notes: string;
  createdAt: Date;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Persistence for the community module. All database access for it lives here. */
export class CommunityRepository {
  constructor(private db: Db) {}
  private pubs() { return this.db.collection<PublicationDoc>(COLLECTIONS.publications); }
  private versions() { return this.db.collection<VersionDoc>(COLLECTIONS.publicationVersions); }
  private comments() { return this.db.collection<CommentDoc>(COLLECTIONS.publicationComments); }
  private repros() { return this.db.collection<ReproductionDoc>(COLLECTIONS.publicationReproductions); }
  private follows() { return this.db.collection<FollowDoc>(COLLECTIONS.follows); }
  private flags() { return this.db.collection<FlagDoc>(COLLECTIONS.contentFlags); }

  // --- following ---
  follow(followerId: ObjectId, authorId: ObjectId) {
    return this.follows().updateOne({ followerId, authorId }, { $setOnInsert: { createdAt: new Date() } }, { upsert: true });
  }
  unfollow(followerId: ObjectId, authorId: ObjectId) { return this.follows().deleteOne({ followerId, authorId }); }
  async isFollowing(followerId: ObjectId, authorId: ObjectId) { return !!(await this.follows().findOne({ followerId, authorId })); }
  async followingIds(followerId: ObjectId) { return (await this.follows().find({ followerId }).toArray()).map((f) => f.authorId); }
  async followerIds(authorId: ObjectId) { return (await this.follows().find({ authorId }).limit(5000).toArray()).map((f) => f.followerId); }

  // --- flags ---
  /** One open report per person per target; reporting again updates the reason. */
  addFlag(f: Omit<FlagDoc, "_id" | "createdAt" | "status">) {
    return this.flags().updateOne(
      { targetType: f.targetType, targetId: f.targetId, reporterId: f.reporterId },
      { $set: { reason: f.reason, details: f.details, publicationId: f.publicationId, status: "open" }, $setOnInsert: { createdAt: new Date() } },
      { upsert: true },
    );
  }
  /** Open reports grouped by target, most reported first. */
  async openFlags(limit = 100) {
    return this.flags().aggregate<{ _id: { targetType: FlagDoc["targetType"]; targetId: ObjectId }; publicationId: ObjectId; reason: FlagDoc["reason"]; details: string; reports: number; createdAt: Date; flagId: ObjectId }>([
      { $match: { status: "open" } },
      { $sort: { createdAt: -1 } },
      { $group: { _id: { targetType: "$targetType", targetId: "$targetId" }, publicationId: { $first: "$publicationId" }, reason: { $first: "$reason" }, details: { $first: "$details" }, reports: { $sum: 1 }, createdAt: { $max: "$createdAt" }, flagId: { $first: "$_id" } } },
      { $sort: { reports: -1, createdAt: -1 } },
      { $limit: limit },
    ]).toArray();
  }
  findFlag(id: ObjectId) { return this.flags().findOne({ _id: id }); }
  closeFlags(targetType: FlagDoc["targetType"], targetId: ObjectId, status: "dismissed" | "actioned") {
    return this.flags().updateMany({ targetType, targetId, status: "open" }, { $set: { status } });
  }

  /** Account deletion: the user's publications (with their versions, comments and reports) and everything they wrote on others'. */
  async purgeUser(userId: ObjectId): Promise<{ publications: number }> {
    const mine = await this.pubs().find({ ownerId: userId }, { projection: { _id: 1 } }).toArray();
    const ids = mine.map((p) => p._id);
    // Keep comment counts on other people's publications right.
    const theirComments = await this.comments().aggregate<{ _id: ObjectId; n: number }>([{ $match: { authorId: userId, publicationId: { $nin: ids } } }, { $group: { _id: "$publicationId", n: { $sum: 1 } } }]).toArray();
    await Promise.all(theirComments.map((c) => this.pubs().updateOne({ _id: c._id }, { $inc: { commentCount: -c.n } })));
    await Promise.all([
      this.pubs().deleteMany({ _id: { $in: ids } }),
      this.versions().deleteMany({ publicationId: { $in: ids } }),
      this.comments().deleteMany({ $or: [{ publicationId: { $in: ids } }, { authorId: userId }] }),
      this.repros().deleteMany({ $or: [{ publicationId: { $in: ids } }, { authorId: userId }] }),
      this.follows().deleteMany({ $or: [{ followerId: userId }, { authorId: userId }] }),
      this.flags().deleteMany({ $or: [{ publicationId: { $in: ids } }, { reporterId: userId }] }),
    ]);
    return { publications: ids.length };
  }
  /** Account export: what the user published and wrote. */
  async dataOf(userId: ObjectId) {
    const [publications, comments, reproductions] = await Promise.all([
      this.pubs().find({ ownerId: userId }).toArray(),
      this.comments().find({ authorId: userId }).toArray(),
      this.repros().find({ authorId: userId }).toArray(),
    ]);
    return { publications, comments, reproductions };
  }

  findBySlug(slug: string) { return this.pubs().findOne({ slug }); }
  findById(id: ObjectId) { return this.pubs().findOne({ _id: id }); }
  findBySourceProject(projectId: ObjectId) { return this.pubs().findOne({ sourceProjectId: projectId }); }
  insertPublication(doc: PublicationDoc) { return this.pubs().insertOne(doc); }
  updatePublication(id: ObjectId, set: Partial<PublicationDoc>) { return this.pubs().updateOne({ _id: id }, { $set: { ...set, updatedAt: new Date() } }); }
  incCounters(id: ObjectId, inc: { forkCount?: number; commentCount?: number }) { return this.pubs().updateOne({ _id: id }, { $inc: inc }); }

  async list(opts: { q?: string; category?: string; license?: string; minRank?: number; sort: "recent" | "verified"; page: number; limit: number; ownerIds?: ObjectId[] }) {
    const filter: Filter<PublicationDoc> = { status: "published" };
    if (opts.ownerIds) filter.ownerId = { $in: opts.ownerIds };
    if (opts.category) filter.category = opts.category as CategoryId;
    if (opts.license) filter.license = opts.license as LicenseId;
    if (opts.minRank) filter.verificationRank = { $gte: opts.minRank };
    if (opts.q) {
      const re = new RegExp(escapeRe(opts.q), "i");
      filter.$or = [{ title: re }, { summary: re }, { tags: re }];
    }
    const sort: Sort = opts.sort === "verified" ? { verificationRank: -1 as const, updatedAt: -1 as const } : { updatedAt: -1 as const };
    const [items, total] = await Promise.all([
      this.pubs().find(filter).sort(sort).skip((opts.page - 1) * opts.limit).limit(opts.limit).toArray(),
      this.pubs().countDocuments(filter),
    ]);
    return { items, total };
  }
  listByOwner(ownerId: ObjectId) { return this.pubs().find({ ownerId }).sort({ updatedAt: -1 }).limit(100).toArray(); }

  insertVersion(doc: VersionDoc) { return this.versions().insertOne(doc); }
  getVersion(publicationId: ObjectId, version: number) { return this.versions().findOne({ publicationId, version }); }
  listVersions(publicationId: ObjectId) {
    return this.versions().find({ publicationId }, { projection: { files: 0, readme: 0 } }).sort({ version: -1 }).toArray();
  }

  listComments(publicationId: ObjectId) { return this.comments().find({ publicationId }).sort({ createdAt: 1 }).limit(500).toArray(); }
  insertComment(doc: CommentDoc) { return this.comments().insertOne(doc); }
  findComment(id: ObjectId) { return this.comments().findOne({ _id: id }); }
  deleteComment(id: ObjectId) { return this.comments().deleteOne({ _id: id }); }

  listReproductions(publicationId: ObjectId) { return this.repros().find({ publicationId }).sort({ createdAt: -1 }).limit(200).toArray(); }
  upsertReproduction(publicationId: ObjectId, authorId: ObjectId, set: Pick<ReproductionDoc, "version" | "result" | "notes">) {
    return this.repros().updateOne({ publicationId, authorId }, { $set: { ...set, createdAt: new Date() }, $setOnInsert: { _id: new ObjectId() } }, { upsert: true });
  }
  async countReproductions(publicationId: ObjectId, byOtherThan: ObjectId): Promise<{ reproduced: number; partial: number; failed: number }> {
    const rows = await this.repros().aggregate<{ _id: string; n: number }>([{ $match: { publicationId, authorId: { $ne: byOtherThan } } }, { $group: { _id: "$result", n: { $sum: 1 } } }]).toArray();
    const n = (k: string) => rows.find((r) => r._id === k)?.n ?? 0;
    return { reproduced: n("reproduced"), partial: n("partial"), failed: n("failed") };
  }
}

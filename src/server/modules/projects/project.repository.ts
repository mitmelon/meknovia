import { ObjectId, type Db, type Filter } from "mongodb";
import { COLLECTIONS } from "../../db/mongo.js";
import { escapeRegex, slugify, uniqueSlug } from "../../utils/index.js";
import type {
  ProjectType,
  ProjectStatus,
  ProjectVisibility,
  ExperienceLevel,
  SafetyHazard,
  VerificationLevel,
} from "@meknovia/shared";

export interface ProjectDoc {
  _id: ObjectId;
  ownerId: ObjectId;
  title: string;
  slug: string;
  description: string;
  type: ProjectType;
  status: ProjectStatus;
  visibility: ProjectVisibility;
  experienceLevel: ExperienceLevel | null;
  country: string | null;
  currency: string | null;
  budget: number | null;
  currentStage: string | null;
  currentRevision: number;
  buildability: {
    score: number;
    breakdown: Record<string, number>;
    blockers: string[];
    assessedAt: Date;
  } | null;
  importedFrom?: { exportedBy: string | null; exportedAt: string; sourceTitle: string; importedAt: string } | null;
  forkedFrom?: { publicationId: string; slug: string; version: number; title: string; authorName: string; license: string } | null;
  verification: { level: VerificationLevel };
  safetyHazards: SafetyHazard[];
  coverImage: string | null;
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectEventDoc {
  _id: ObjectId;
  projectId: ObjectId;
  type: string;
  message: string;
  metadata?: Record<string, unknown>;
  userId: ObjectId | null;
  createdAt: Date;
}

export class ProjectRepository {
  constructor(private db: Db) { }

  private col() {
    return this.db.collection<ProjectDoc>(COLLECTIONS.projects);
  }
  private events() {
    return this.db.collection<ProjectEventDoc>(COLLECTIONS.projectEvents);
  }

  async create(input: {
    ownerId: ObjectId;
    title: string;
    description: string;
    type: ProjectType;
    experienceLevel?: ExperienceLevel;
    country?: string;
    currency?: string;
    budget?: number;
    tags?: string[];
    safetyHazards?: SafetyHazard[];
    forkedFrom?: ProjectDoc["forkedFrom"];
    importedFrom?: ProjectDoc["importedFrom"];
  }): Promise<ProjectDoc> {
    const now = new Date();
    const existingSlugs = new Set(
      (
        await this.col()
          .find({}, { projection: { slug: 1 } })
          .limit(0)
          .toArray()
      ).map((p) => p.slug),
    );
    const doc: Omit<ProjectDoc, "_id"> = {
      ownerId: input.ownerId,
      title: input.title,
      slug: uniqueSlug(input.title, existingSlugs),
      description: input.description,
      type: input.type,
      status: "draft",
      visibility: "private",
      experienceLevel: input.experienceLevel ?? null,
      country: input.country?.toUpperCase() ?? null,
      currency: input.currency?.toUpperCase() ?? null,
      budget: input.budget ?? null,
      currentStage: null,
      currentRevision: 1,
      buildability: null,
      verification: { level: "proposed" },
      safetyHazards: input.safetyHazards ?? [],
      forkedFrom: input.forkedFrom ?? null,
      importedFrom: input.importedFrom ?? null,
      coverImage: null,
      tags: input.tags ?? [],
      createdAt: now,
      updatedAt: now,
    };
    const result = await this.col().insertOne(doc as ProjectDoc);
    await this.logEvent(result.insertedId, "project_created", `Project "${input.title}" created`, input.ownerId);
    return { ...(doc as ProjectDoc), _id: result.insertedId };
  }

  async findById(id: string | ObjectId): Promise<ProjectDoc | null> {
    return this.col().findOne({ _id: new ObjectId(id) });
  }

  async findBySlug(slug: string): Promise<ProjectDoc | null> {
    return this.col().findOne({ slug });
  }

  /** Every project id the user owns (account export and deletion). */
  async idsOwnedBy(ownerId: ObjectId): Promise<ObjectId[]> {
    return (await this.col().find({ ownerId }, { projection: { _id: 1 } }).toArray()).map((p) => p._id);
  }

  async listForUser(
    userId: ObjectId,
    opts: { page: number; limit: number; search?: string },
  ) {
    const filter: Filter<ProjectDoc> = { ownerId: userId };
    if (opts.search) {
      filter.$or = [
        { title: { $regex: escapeRegex(opts.search), $options: "i" } },
        { description: { $regex: escapeRegex(opts.search), $options: "i" } },
      ];
    }
    const skip = (opts.page - 1) * opts.limit;
    const [items, total] = await Promise.all([
      this.col()
        .find(filter)
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(opts.limit)
        .toArray(),
      this.col().countDocuments(filter),
    ]);
    return { items, total };
  }

  async userHasFork(ownerId: ObjectId, publicationId: string): Promise<boolean> {
    return (await this.col().countDocuments({ ownerId, "forkedFrom.publicationId": publicationId }, { limit: 1 })) > 0;
  }
  async update(id: ObjectId, input: Partial<ProjectDoc>): Promise<ProjectDoc | null> {
    const update = { ...input, updatedAt: new Date() };
    await this.col().updateOne({ _id: id }, { $set: update });
    return this.findById(id);
  }

  async delete(id: ObjectId): Promise<void> {
    await this.col().deleteOne({ _id: id });
    // Cascade cleanup of related collections
    await Promise.all([
      this.db.collection(COLLECTIONS.projectAssets).deleteMany({ projectId: id }),
      this.db.collection(COLLECTIONS.projectArtifacts).deleteMany({ projectId: id }),
      this.events().deleteMany({ projectId: id }),
      this.db.collection(COLLECTIONS.researchReports).deleteMany({ projectId: id }),
      this.db.collection(COLLECTIONS.engineeringDesigns).deleteMany({ projectId: id }),
      this.db.collection(COLLECTIONS.circuitDesigns).deleteMany({ projectId: id }),
      this.db.collection(COLLECTIONS.mechanicalDesigns).deleteMany({ projectId: id }),
      this.db.collection(COLLECTIONS.bomItems).deleteMany({ projectId: id }),
      this.db.collection(COLLECTIONS.buildStages).deleteMany({ projectId: id }),
      this.db.collection(COLLECTIONS.buildProgress).deleteMany({ projectId: id }),
      this.db.collection(COLLECTIONS.firmwareProjects).deleteMany({ projectId: id }),
      this.db.collection(COLLECTIONS.testResults).deleteMany({ projectId: id }),
      this.db.collection(COLLECTIONS.troubleshootingIssues).deleteMany({ projectId: id }),
      this.db.collection(COLLECTIONS.aiTasks).deleteMany({ projectId: id }),
      this.db.collection(COLLECTIONS.projectFiles).deleteMany({ projectId: id }),
      this.db.collection(COLLECTIONS.projectFileRevisions).deleteMany({ projectId: id }),
      this.db.collection(COLLECTIONS.firmwareBuilds).deleteMany({ projectId: id }),
      this.db.collection(COLLECTIONS.assistantMessages).deleteMany({ projectId: id }),
      this.db.collection(COLLECTIONS.hardwareDevices).deleteMany({ projectId: id }),
    ]);
  }

  async logEvent(
    projectId: ObjectId,
    type: string,
    message: string,
    userId: ObjectId | null,
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    await this.events().insertOne({
      _id: new ObjectId(),
      projectId,
      type,
      message,
      metadata,
      userId,
      createdAt: new Date(),
    });
  }

  /** Latest events across every project the user owns, with project titles. */
  async recentActivityForOwner(ownerId: ObjectId, limit: number) {
    const projects = await this.col()
      .find({ ownerId }, { projection: { _id: 1, title: 1 } })
      .toArray();
    const titles = new Map(projects.map((p) => [p._id.toString(), p.title]));
    const events = await this.events()
      .find({ projectId: { $in: projects.map((p) => p._id) } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();
    return events.map((e) => ({
      id: e._id.toString(),
      projectId: e.projectId.toString(),
      projectTitle: titles.get(e.projectId.toString()) ?? "",
      type: e.type,
      message: e.message,
      createdAt: e.createdAt.toISOString(),
    }));
  }

  async getEvents(
    projectId: ObjectId,
    opts: { page: number; limit: number },
  ) {
    const skip = (opts.page - 1) * opts.limit;
    const [items, total] = await Promise.all([
      this.events()
        .find({ projectId })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(opts.limit)
        .toArray(),
      this.events().countDocuments({ projectId }),
    ]);
    return { items, total };
  }
}

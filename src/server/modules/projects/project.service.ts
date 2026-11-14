import { ObjectId, type Db } from "mongodb";
import {
  ProjectRepository,
  type ProjectDoc,
  type ProjectEventDoc,
} from "./project.repository.js";
import { oid, notFound, forbidden } from "../../utils/index.js";
import { getStorage } from "../../storage/index.js";
import {
  createProjectSchema,
  updateProjectSchema,
  type Project,
  type ProjectEvent,
  type ProjectType,
  type SafetyHazard,
} from "@meknovia/shared";

export function toProject(doc: ProjectDoc): Project {
  return {
    id: oid(doc._id),
    ownerId: oid(doc.ownerId),
    title: doc.title,
    slug: doc.slug,
    description: doc.description,
    type: doc.type,
    status: doc.status,
    visibility: doc.visibility,
    experienceLevel: doc.experienceLevel,
    country: doc.country,
    currency: doc.currency,
    budget: doc.budget,
    currentStage: doc.currentStage,
    currentRevision: doc.currentRevision,
    buildability: doc.buildability
      ? {
        score: doc.buildability.score,
        breakdown: doc.buildability.breakdown,
        blockers: doc.buildability.blockers,
        assessedAt: doc.buildability.assessedAt.toISOString(),
      }
      : null,
    forkedFrom: doc.forkedFrom ?? null,
    importedFrom: doc.importedFrom ?? null,
    verification: doc.verification,
    safetyHazards: doc.safetyHazards,
    coverImage: doc.coverImage,
    tags: doc.tags ?? [],
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function toEvent(doc: ProjectEventDoc): ProjectEvent {
  return {
    id: oid(doc._id),
    projectId: oid(doc.projectId),
    type: doc.type,
    message: doc.message,
    metadata: doc.metadata,
    userId: doc.userId ? oid(doc.userId) : null,
    createdAt: doc.createdAt.toISOString(),
  };
}

export class ProjectService {
  private repo: ProjectRepository;
  constructor(db: Db) {
    this.repo = new ProjectRepository(db);
  }

  /** Assert the user owns the project. Returns the doc. */
  async assertReadable(
    projectId: string,
    userId: string,
  ): Promise<ProjectDoc> {
    // Malformed ids are "not found", not a driver error (500).
    if (!ObjectId.isValid(projectId)) throw notFound("Project not found");
    const doc = await this.repo.findById(projectId);
    if (!doc) throw notFound("Project not found");
    // A live project is only ever the owner's. Sharing happens through a published
    // snapshot (community module), never by opening up the working project.
    if (oid(doc.ownerId) !== userId) {
      throw forbidden("You do not have access to this project");
    }
    return doc;
  }

  /** Assert the user owns the project. Returns the doc. */
  async assertWritable(projectId: string, userId: string): Promise<ProjectDoc> {
    const doc = await this.assertReadable(projectId, userId);
    if (oid(doc.ownerId) !== userId) {
      throw forbidden("Only the project owner can modify it");
    }
    return doc;
  }

  async create(userId: string, input: unknown): Promise<Project> {
    const parsed = createProjectSchema.parse(input);
    const doc = await this.repo.create({
      ownerId: new ObjectId(userId),
      ...parsed,
    });
    return toProject(doc);
  }

  /** A new private project owned by `userId`, made from material that arrived from elsewhere (an import). */
  async createFrom(
    userId: string,
    input: { title: string; description: string; type: ProjectType; tags: string[]; safetyHazards: SafetyHazard[]; importedFrom: NonNullable<ProjectDoc["importedFrom"]> },
  ): Promise<Project> {
    return toProject(await this.repo.create({ ...input, ownerId: new ObjectId(userId) }));
  }

  async getById(projectId: string, userId: string): Promise<Project> {
    const doc = await this.assertReadable(projectId, userId);
    return toProject(doc);
  }

  /** Ids of every project the user owns (account export and deletion). */
  async idsOwnedBy(userId: string): Promise<string[]> {
    return (await this.repo.idsOwnedBy(new ObjectId(userId))).map(oid);
  }

  async list(userId: string, opts: { page: number; limit: number; search?: string }) {
    const { items, total } = await this.repo.listForUser(
      new ObjectId(userId),
      opts,
    );
    return {
      items: items.map(toProject),
      total,
      page: opts.page,
      limit: opts.limit,
      hasMore: opts.page * opts.limit < total,
    };
  }

  async update(projectId: string, userId: string, input: unknown): Promise<Project> {
    const parsed = updateProjectSchema.parse(input);
    const doc = await this.assertWritable(projectId, userId);
    const updated = await this.repo.update(doc._id, parsed);
    if (!updated) throw notFound("Project not found");
    await this.repo.logEvent(doc._id, "project_updated", "Project details updated", new ObjectId(userId));
    return toProject(updated);
  }

  async delete(projectId: string, userId: string): Promise<void> {
    const doc = await this.assertWritable(projectId, userId);
    await this.repo.delete(doc._id);
    // Uploaded and generated files live outside MongoDB.
    await getStorage().deletePrefix(`projects/${oid(doc._id)}`);
  }

  /** Append an entry to the project timeline (used by other modules). */
  async recordEvent(
    projectId: ObjectId,
    type: string,
    message: string,
    userId: string | null,
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    await this.repo.logEvent(projectId, type, message, userId ? new ObjectId(userId) : null, metadata);
  }

  /** Recent timeline events across all of a user's projects (dashboard feed). */
  async recentActivity(userId: string, limit = 20) {
    return this.repo.recentActivityForOwner(new ObjectId(userId), limit);
  }

  /** Has this user made a fork of that publication? (Used to accept reproduction reports.) */
  async hasForkOf(userId: string, publicationId: string): Promise<boolean> {
    return this.repo.userHasFork(new ObjectId(userId), publicationId);
  }

  async getTimeline(projectId: string, userId: string, opts: { page: number; limit: number }) {
    const doc = await this.assertReadable(projectId, userId);
    const { items, total } = await this.repo.getEvents(doc._id, opts);
    return { events: items.map(toEvent), total };
  }
}

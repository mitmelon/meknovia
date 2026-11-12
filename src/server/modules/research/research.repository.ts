import { ObjectId, type Db } from "mongodb";
import { COLLECTIONS } from "../../db/mongo.js";

export interface ResearchReportDoc {
  _id: ObjectId;
  projectId: ObjectId;
  revision: number;
  whatItIs: string;
  developer: string | null;
  historicalBackground: string | null;
  howItWorked: string | null;
  originalArchitecture: string | null;
  knownImplementations: string | null;
  availableDocuments: string[];
  missingInformation: string[];
  knownLimitations: string[];
  proposedApproach: string | null;
  sources: {
    id: string;
    title: string;
    url: string | null;
    archive: string | null;
    retrievedAt: string;
    excerpt: string | null;
    classification: "verified" | "supported_inference" | "engineering_proposal" | "unknown";
    provenance: "generated" | "researched" | "simulated" | "assembled" | "verified" | "user_entered";
  }[];
  status: "pending" | "running" | "completed" | "failed";
  sourceTaskId: string | null;
  createdBy: ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export class ResearchRepository {
  constructor(private db: Db) { }

  private col() {
    return this.db.collection<ResearchReportDoc>(COLLECTIONS.researchReports);
  }

  async createPending(projectId: ObjectId, userId: ObjectId): Promise<ResearchReportDoc> {
    const now = new Date();
    const count = await this.col().countDocuments({ projectId });
    const doc: Omit<ResearchReportDoc, "_id"> = {
      projectId,
      revision: count + 1,
      whatItIs: "",
      developer: null,
      historicalBackground: null,
      howItWorked: null,
      originalArchitecture: null,
      knownImplementations: null,
      availableDocuments: [],
      missingInformation: [],
      knownLimitations: [],
      proposedApproach: null,
      sources: [],
      status: "pending",
      sourceTaskId: null,
      createdBy: userId,
      createdAt: now,
      updatedAt: now,
    };
    const result = await this.col().insertOne(doc as ResearchReportDoc);
    return { ...(doc as ResearchReportDoc), _id: result.insertedId };
  }

  /** Used to keep research jobs idempotent across BullMQ retries. */
  async findByTaskId(taskId: string): Promise<ResearchReportDoc | null> {
    return this.col().findOne({ sourceTaskId: taskId });
  }

  async getLatest(projectId: ObjectId): Promise<ResearchReportDoc | null> {
    return this.col().findOne({ projectId }, { sort: { revision: -1 } });
  }

  async getById(id: ObjectId): Promise<ResearchReportDoc | null> {
    return this.col().findOne({ _id: id });
  }

  async update(id: ObjectId, set: Partial<ResearchReportDoc>): Promise<void> {
    await this.col().updateOne(
      { _id: id },
      { $set: { ...set, updatedAt: new Date() } },
    );
  }
}

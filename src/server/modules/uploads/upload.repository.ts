import { ObjectId, type Db, type Filter } from "mongodb";
import { COLLECTIONS } from "../../db/mongo.js";
import type { AssetCategory, FileKind } from "@meknovia/shared";

export interface AssetDoc {
  _id: ObjectId;
  projectId: ObjectId;
  /** Display name only; the file is stored under storageKey. */
  name: string;
  storageKey: string;
  mimeType: string;
  fileKind: FileKind;
  size: number;
  sha256: string;
  category: AssetCategory;
  kind: "original_upload" | "generated";
  description: string | null;
  sourceTaskId: string | null;
  uploadedBy: ObjectId;
  uploadedAt: Date;
}

export class UploadRepository {
  constructor(private db: Db) {}

  private col() {
    return this.db.collection<AssetDoc>(COLLECTIONS.projectAssets);
  }

  async insert(doc: AssetDoc): Promise<AssetDoc> {
    await this.col().insertOne(doc);
    return doc;
  }

  async findById(projectId: ObjectId, assetId: ObjectId): Promise<AssetDoc | null> {
    return this.col().findOne({ _id: assetId, projectId });
  }

  async findMany(projectId: ObjectId, ids: ObjectId[]): Promise<AssetDoc[]> {
    return this.col().find({ projectId, _id: { $in: ids } }).toArray();
  }

  async list(
    projectId: ObjectId,
    filter: { fileKind?: FileKind; category?: AssetCategory; kind?: AssetDoc["kind"] } = {},
  ): Promise<AssetDoc[]> {
    const q: Filter<AssetDoc> = { projectId };
    if (filter.fileKind) q.fileKind = filter.fileKind;
    if (filter.category) q.category = filter.category;
    if (filter.kind) q.kind = filter.kind;
    return this.col().find(q).sort({ uploadedAt: -1 }).limit(500).toArray();
  }

  async update(
    projectId: ObjectId,
    assetId: ObjectId,
    set: Partial<Pick<AssetDoc, "category" | "description">>,
  ): Promise<AssetDoc | null> {
    return this.col().findOneAndUpdate({ _id: assetId, projectId }, { $set: set }, { returnDocument: "after" });
  }

  async delete(projectId: ObjectId, assetId: ObjectId): Promise<void> {
    await this.col().deleteOne({ _id: assetId, projectId });
  }
}

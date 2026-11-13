import { ObjectId, type Db } from "mongodb";
import { COLLECTIONS } from "../../db/mongo.js";
import { genId } from "../../utils/index.js";
import {
  EXPERIENCE_LEVELS,
  type ExperienceLevel,
} from "@meknovia/shared";

/** Raw user document as stored in MongoDB. */
export interface UserDoc {
  _id: ObjectId;
  email: string;
  passwordHash: string;
  displayName: string | null;
  country: string | null;
  currency: string | null;
  experienceLevel: ExperienceLevel | null;
  interests: string[];
  explanationLevel: "simple" | "detailed" | "technical" | null;
  avatarUrl: string | null;
  onboarded: boolean;
  createdAt: Date;
  updatedAt: Date;
  passwordChangedAt?: Date;
  emailVerifiedAt?: Date;
  /** Active TOTP 2FA. secretEnc is AES-GCM encrypted; recoveryCodes are SHA-256 hashes. */
  totp?: { secretEnc: string; enabled: boolean; lastStep: number; recoveryCodes: string[]; enabledAt: Date };
  /** Enrollment in progress (not active until confirmed). */
  totpPending?: { secretEnc: string; createdAt: Date };
}

export interface SessionDoc {
  _id: ObjectId;
  token: string;
  userId: ObjectId;
  createdAt: Date;
  expiresAt: Date;
}

export class AuthRepository {
  constructor(private db: Db) { }

  private users() {
    return this.db.collection<UserDoc>(COLLECTIONS.users);
  }

  async findByEmail(email: string): Promise<UserDoc | null> {
    return this.users().findOne({ email: email.toLowerCase() });
  }

  async findById(id: string | ObjectId): Promise<UserDoc | null> {
    return this.users().findOne({ _id: new ObjectId(id) });
  }

  async displayNames(ids: ObjectId[]): Promise<Map<string, string | null>> {
    const docs = await this.users().find({ _id: { $in: ids } }, { projection: { displayName: 1 } }).toArray();
    return new Map(docs.map((d) => [d._id.toString(), d.displayName ?? null]));
  }

  async createUser(input: {
    email: string;
    passwordHash: string;
    displayName?: string | null;
  }): Promise<UserDoc> {
    const now = new Date();
    const doc: Omit<UserDoc, "_id"> = {
      email: input.email.toLowerCase(),
      passwordHash: input.passwordHash,
      displayName: input.displayName ?? null,
      country: null,
      currency: null,
      experienceLevel: null,
      interests: [],
      explanationLevel: null,
      avatarUrl: null,
      onboarded: false,
      createdAt: now,
      updatedAt: now,
    };
    const result = await this.users().insertOne(doc as UserDoc);
    return { ...(doc as UserDoc), _id: result.insertedId };
  }

  async onboard(
    userId: ObjectId,
    input: {
      displayName: string;
      country: string;
      currency: string;
      experienceLevel: ExperienceLevel;
      interests: string[];
      explanationLevel: "simple" | "detailed" | "technical";
    },
  ): Promise<UserDoc | null> {
    await this.users().updateOne(
      { _id: userId },
      {
        $set: {
          displayName: input.displayName,
          country: input.country.toUpperCase(),
          currency: input.currency.toUpperCase(),
          experienceLevel: input.experienceLevel,
          interests: input.interests,
          explanationLevel: input.explanationLevel,
          onboarded: true,
          updatedAt: new Date(),
        },
      },
    );
    return this.findById(userId);
  }

  async updateProfile(
    userId: ObjectId,
    input: Partial<{
      displayName: string;
      country: string;
      currency: string;
      experienceLevel: ExperienceLevel;
      interests: string[];
      explanationLevel: "simple" | "detailed" | "technical";
    }>,
  ): Promise<UserDoc | null> {
    const update: Record<string, unknown> = { updatedAt: new Date() };
    for (const [k, v] of Object.entries(input)) {
      if (v !== undefined) update[k] = v;
    }
    await this.users().updateOne({ _id: userId }, { $set: update });
    return this.findById(userId);
  }
}

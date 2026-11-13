import argon2 from "argon2";
import { ObjectId, type Db } from "mongodb";
import { AuthRepository, type UserDoc } from "./auth.repository.js";
import { conflict, notFound, unauthorized, oid } from "../../utils/index.js";
import {
  registerSchema,
  loginSchema,
  onboardingSchema,
  type User,
} from "@meknovia/shared";

/** Map a raw user doc to the public User shape (no passwordHash). */
export function toUserPublic(doc: UserDoc): User {
  return {
    id: oid(doc._id),
    email: doc.email,
    displayName: doc.displayName,
    country: doc.country,
    currency: doc.currency,
    experienceLevel: doc.experienceLevel,
    interests: doc.interests ?? [],
    explanationLevel: doc.explanationLevel,
    avatarUrl: doc.avatarUrl,
    onboarded: doc.onboarded,
    emailVerified: !!doc.emailVerifiedAt,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export class AuthService {
  private repo: AuthRepository;
  constructor(db: Db) {
    this.repo = new AuthRepository(db);
  }

  async register(input: unknown): Promise<User> {
    const parsed = registerSchema.parse(input);
    const existing = await this.repo.findByEmail(parsed.email);
    if (existing) throw conflict("An account with that email already exists");

    const passwordHash = await argon2.hash(parsed.password, {
      type: argon2.argon2id,
    });
    const user = await this.repo.createUser({
      email: parsed.email,
      passwordHash,
      displayName: parsed.displayName ?? null,
    });
    return toUserPublic(user);
  }

  /** Check email + password. Returns the raw user (so the caller can check 2FA). */
  async authenticate(input: unknown): Promise<UserDoc> {
    const parsed = loginSchema.parse(input);
    const user = await this.repo.findByEmail(parsed.email);
    // Hash anyway on unknown emails so response time doesn't reveal which emails exist.
    if (!user) {
      await argon2.hash(parsed.password, { type: argon2.argon2id });
      throw unauthorized("Invalid email or password");
    }
    const ok = await argon2.verify(user.passwordHash, parsed.password);
    if (!ok) throw unauthorized("Invalid email or password");
    return user;
  }

  async login(input: unknown): Promise<User> {
    return toUserPublic(await this.authenticate(input));
  }

  async onboard(userId: string, input: unknown): Promise<User> {
    const parsed = onboardingSchema.parse(input);
    const user = await this.repo.findById(userId);
    if (!user) throw notFound("User not found");
    const updated = await this.repo.onboard(new ObjectId(userId), parsed);
    if (!updated) throw notFound("User not found");
    return toUserPublic(updated);
  }

  /** Public names only (never emails). Missing names become a neutral label. */
  async publicNames(ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)].filter((i) => ObjectId.isValid(i)).map((i) => new ObjectId(i));
    const raw = await this.repo.displayNames(unique);
    return new Map(unique.map((id) => [id.toString(), raw.get(id.toString()) || "A MEKNOVIA member"]));
  }

  async getProfile(userId: string): Promise<User> {
    const user = await this.repo.findById(userId);
    if (!user) throw notFound("User not found");
    return toUserPublic(user);
  }

  async updateProfile(
    userId: string,
    input: unknown,
  ): Promise<User> {
    const parsed = onboardingSchema.partial().parse(input);
    const updated = await this.repo.updateProfile(
      new ObjectId(userId),
      parsed,
    );
    if (!updated) throw notFound("User not found");
    return toUserPublic(updated);
  }
}

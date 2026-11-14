import { MongoClient, Db } from "mongodb";
import { env } from "../config/env.js";

/**
 * Centralized MongoDB connection management.
 * Uses the official driver (not Mongoose) per the architecture decision.
 */
let client: MongoClient | null = null;
let db: Db | null = null;

export async function getDb(): Promise<Db> {
  if (db) return db;
  client = new MongoClient(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 5000,
  });
  await client.connect();
  db = client.db(env.MONGODB_DATABASE);
  await ensureIndexes(db);
  return db;
}

export function getDbSync(): Db {
  if (!db) throw new Error("Database not initialized. Call getDb() first.");
  return db;
}

export async function closeDb(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
    db = null;
  }
}

/** Health check for the database connection. */
export async function pingDb(): Promise<boolean> {
  try {
    if (!client) return false;
    await client.db().admin().ping();
    return true;
  } catch {
    return false;
  }
}

/**
 * Ensure required indexes exist. Idempotent — safe to run on every boot.
 * This doubles as the lightweight "migration" step.
 */
async function ensureIndexes(db: Db): Promise<void> {
  await Promise.all([
    db.collection("users").createIndex({ email: 1 }, { unique: true }),
    db.collection("sessions").createIndex(
      { token: 1 },
      { unique: true },
    ),
    db.collection("sessions").createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0 },
    ),
    db.collection("projects").createIndex({ ownerId: 1, updatedAt: -1 }),
    db.collection("projects").createIndex({ slug: 1 }, { unique: true }),
    db.collection("projects").createIndex(
      { visibility: 1, updatedAt: -1 },
    ),
    db.collection("project_assets").createIndex({ projectId: 1, uploadedAt: -1 }),
    db.collection("assistant_messages").createIndex({ projectId: 1, createdAt: -1 }),
    db.collection("hardware_devices").createIndex({ projectId: 1, usbVendorId: 1, usbProductId: 1 }),
    db.collection("mfa_challenges").createIndex({ tokenHash: 1 }, { unique: true }),
    db.collection("mfa_challenges").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("user_credentials").createIndex({ userId: 1, provider: 1 }, { unique: true }),
    db.collection("user_plugins").createIndex({ userId: 1, pluginId: 1 }, { unique: true }),
    db.collection("classes").createIndex({ joinCode: 1 }, { unique: true }),
    db.collection("classes").createIndex({ ownerId: 1, createdAt: -1 }),
    db.collection("class_members").createIndex({ classId: 1, userId: 1 }, { unique: true }),
    db.collection("class_members").createIndex({ userId: 1 }),
    db.collection("class_submissions").createIndex({ classId: 1, submittedAt: -1 }),
    db.collection("notifications").createIndex({ userId: 1, createdAt: -1 }),
    db.collection("notifications").createIndex({ createdAt: 1 }, { expireAfterSeconds: 90 * 86_400 }),
    db.collection("follows").createIndex({ followerId: 1, authorId: 1 }, { unique: true }),
    db.collection("follows").createIndex({ authorId: 1 }),
    db.collection("content_flags").createIndex({ targetType: 1, targetId: 1, reporterId: 1 }, { unique: true }),
    db.collection("content_flags").createIndex({ status: 1, createdAt: -1 }),
    db.collection("project_files").createIndex({ projectId: 1, path: 1 }, { unique: true }),
    db.collection("project_file_revisions").createIndex({ fileId: 1, revision: -1 }),
    db.collection("firmware_builds").createIndex({ projectId: 1, createdAt: -1 }),
    db.collection("project_artifacts").createIndex({
      projectId: 1,
      type: 1,
      revision: -1,
    }),
    db.collection("project_events").createIndex({
      projectId: 1,
      createdAt: -1,
    }),
    db.collection("research_reports").createIndex({ projectId: 1 }),
    db.collection("engineering_designs").createIndex({ projectId: 1 }),
    db.collection("circuit_designs").createIndex({ projectId: 1 }),
    db.collection("mechanical_designs").createIndex({ projectId: 1 }),
    db.collection("bom_items").createIndex({ projectId: 1 }),
    db.collection("build_stages").createIndex({ projectId: 1, order: 1 }),
    db.collection("build_progress").createIndex(
      { projectId: 1, stepId: 1 },
      { unique: true },
    ),
    db.collection("auth_tokens").createIndex({ tokenHash: 1 }, { unique: true }),
    db.collection("auth_tokens").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600 }),
    db.collection("audit_log").createIndex({ userId: 1, at: -1 }),
    db.collection("audit_log").createIndex({ at: 1 }, { expireAfterSeconds: 400 * 24 * 3600 }),
    db.collection("firmware_projects").createIndex({ projectId: 1 }),
    db.collection("test_results").createIndex({ projectId: 1, performedAt: -1 }),
    db.collection("troubleshooting_issues").createIndex({ projectId: 1 }),
    db.collection("ai_tasks").createIndex({ projectId: 1, createdAt: -1 }),
    db.collection("ai_tasks").createIndex({ status: 1 }),
    db.collection("publications").createIndex({ slug: 1 }, { unique: true }),
    db.collection("publications").createIndex({ sourceProjectId: 1 }, { unique: true }),
    db.collection("publications").createIndex({ status: 1, updatedAt: -1 }),
    db.collection("publication_versions").createIndex({ publicationId: 1, version: -1 }, { unique: true }),
    db.collection("publication_comments").createIndex({ publicationId: 1, createdAt: 1 }),
    db.collection("publication_reproductions").createIndex({ publicationId: 1, authorId: 1 }, { unique: true }),
    db.collection("projects").createIndex({ "forkedFrom.publicationId": 1 }, { sparse: true }),
  ]);
}

/** Collection name constants, kept in one place. */
export const COLLECTIONS = {
  publications: "publications",
  publicationVersions: "publication_versions",
  publicationComments: "publication_comments",
  publicationReproductions: "publication_reproductions",
  users: "users",
  sessions: "sessions",
  projects: "projects",
  projectAssets: "project_assets",
  projectArtifacts: "project_artifacts",
  projectEvents: "project_events",
  researchReports: "research_reports",
  researchSources: "research_sources",
  engineeringDesigns: "engineering_designs",
  circuitDesigns: "circuit_designs",
  mechanicalDesigns: "mechanical_designs",
  bomItems: "bom_items",
  componentAlternatives: "component_alternatives",
  procurementItems: "procurement_items",
  buildStages: "build_stages",
  buildProgress: "build_progress",
  firmwareProjects: "firmware_projects",
  simulationJobs: "simulation_jobs",
  simulationResults: "simulation_results",
  testPlans: "test_plans",
  testResults: "test_results",
  troubleshootingIssues: "troubleshooting_issues",
  projectMemory: "project_memory",
  aiTasks: "ai_tasks",
  aiUsage: "ai_usage",
  notifications: "notifications",
  publicProjects: "public_projects",
  projectForks: "project_forks",
  communityComments: "community_comments",
  assistantMessages: "assistant_messages",
  hardwareDevices: "hardware_devices",
  mfaChallenges: "mfa_challenges",
  userCredentials: "user_credentials",
  userPlugins: "user_plugins",
  classes: "classes",
  classMembers: "class_members",
  classSubmissions: "class_submissions",
  follows: "follows",
  contentFlags: "content_flags",
  projectFiles: "project_files",
  projectFileRevisions: "project_file_revisions",
  firmwareBuilds: "firmware_builds",
  auditLog: "audit_log",
  authTokens: "auth_tokens",
} as const;

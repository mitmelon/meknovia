import { ObjectId, type Db } from "mongodb";
import {
  FLAG_REASON_LABELS, LICENSES, VERIFICATION_LEVELS, createCommentSchema, flagInputSchema, forkInputSchema, moderationActionSchema, publicationListQuerySchema, publishInputSchema, reproductionInputSchema,
  type ContentFlag, type PublicationComment, type PublicationDetail, type PublicationSummary, type Reproduction, type VerificationLevel,
} from "@meknovia/shared";
import { ProjectService } from "../projects/project.service.js";
import { ProjectRepository } from "../projects/project.repository.js";
import { FilesService } from "../files/files.service.js";
import { AuthService } from "../auth/auth.service.js";
import { VerificationService } from "./verification.service.js";
import { CommunityRepository, type PublicationDoc, type VersionDoc } from "./community.repository.js";
import { HttpError, badRequest, conflict, forbidden, notFound, oid, slugify } from "../../utils/index.js";
import { env } from "../../config/env.js";
import { NotificationService } from "../notifications/notifications.service.js";

/** A snapshot larger than this isn't a hand-built hardware project; it's a dump. */
const MAX_SNAPSHOT_BYTES = 3 * 1024 * 1024;
const rank = (l: VerificationLevel) => VERIFICATION_LEVELS.indexOf(l);
const rankOf = (level: VerificationLevel, reproduced: number) => (reproduced > 0 ? rank("reproduced") : rank(level));

/**
 * Publishing, forking, discussion and independent reports.
 *
 * A publication is an immutable snapshot of a project at a moment the owner
 * chose. The live project stays private, so nothing the owner hasn't put in the
 * snapshot (assistant chats, uploads, keys, history) can ever be reached by
 * other people.
 */
export class CommunityService {
  private repo: CommunityRepository;
  private projects: ProjectService;
  private projectRepo: ProjectRepository;
  private files: FilesService;
  private auth: AuthService;
  private verification: VerificationService;
  private notifications: NotificationService;
  constructor(db: Db) {
    this.notifications = new NotificationService(db);
    this.repo = new CommunityRepository(db);
    this.projects = new ProjectService(db);
    this.projectRepo = new ProjectRepository(db);
    this.files = new FilesService(db);
    this.auth = new AuthService(db);
    this.verification = new VerificationService(db);
  }

  // --- mapping ---------------------------------------------------------------

  private toSummary(d: PublicationDoc, names: Map<string, string>, followingAuthor = false): PublicationSummary {
    const reproduced = d.repro.reproduced > 0;
    return {
      id: oid(d._id), slug: d.slug, title: d.title, summary: d.summary, category: d.category, license: d.license, tags: d.tags,
      version: d.latestVersion, author: { id: oid(d.ownerId), name: names.get(oid(d.ownerId)) ?? "A MEKNOVIA member" },
      verification: reproduced ? "reproduced" : d.verification, reproductions: d.repro, buildability: d.buildability, hazards: d.hazards,
      forks: d.forkCount, comments: d.commentCount, status: d.status, publishedAt: d.createdAt.toISOString(), updatedAt: d.updatedAt.toISOString(),
      followingAuthor,
    };
  }

  /** Moderators are configured by email (MODERATOR_EMAILS). */
  async isModerator(userId: string | null): Promise<boolean> {
    if (!userId) return false;
    const list = env.MODERATOR_EMAILS.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
    if (!list.length) return false;
    const me = await this.auth.getProfile(userId).catch(() => null);
    return !!me && list.includes(me.email.toLowerCase());
  }

  /** Signed-out readers pass userId null. Withdrawn work is visible only to its author; hidden work to its author and moderators. */
  private async load(slug: string, userId: string | null): Promise<PublicationDoc> {
    const d = await this.repo.findBySlug(slug);
    if (!d) throw notFound("That publication doesn't exist");
    const owner = userId !== null && oid(d.ownerId) === userId;
    if (d.status === "withdrawn" && !owner) throw notFound("That publication doesn't exist");
    if (d.status === "hidden" && !owner && !(await this.isModerator(userId))) throw notFound("That publication doesn't exist");
    return d;
  }

  // --- publishing ---------------------------------------------------------------

  async publish(projectId: string, userId: string, input: unknown): Promise<PublicationSummary> {
    const body = publishInputSchema.parse(input);
    const project = await this.projects.assertWritable(projectId, userId);
    const me = await this.auth.getProfile(userId);
    if (!me.displayName) throw badRequest("Choose a display name in Settings first: it is the name your work is published under.");
    if (project.safetyHazards.length > 0 && !body.hazardsReviewed) {
      throw badRequest(`This project is flagged for: ${project.safetyHazards.join(", ").replace(/_/g, " ")}. Confirm you have reviewed those hazards and that the warnings will stay with it.`);
    }
    const all = await this.files.listInternal(project._id);
    const readme = all.find((f) => f.path === "README.md");
    if (!readme || readme.content.trim().length < 40) throw badRequest("Add a README.md that explains the project (what it is, how it works, what to watch out for) before publishing.");
    const bytes = all.reduce((n, f) => n + f.size, 0);
    if (bytes > MAX_SNAPSHOT_BYTES) throw new HttpError(413, "TOO_LARGE", "The project's text files are over 3 MB, too large to publish as a snapshot.");

    // The level published is the recorded one, and only if the records still back it.
    const assessment = await this.verification.assess(projectId, userId);
    const level: VerificationLevel = rank(project.verification.level) <= rank(assessment.assessed) ? project.verification.level : assessment.assessed;

    const existing = await this.repo.findBySourceProject(project._id);
    const version = (existing?.latestVersion ?? 0) + 1;
    const now = new Date();
    const pubId = existing?._id ?? new ObjectId();
    await this.repo.insertVersion({
      _id: new ObjectId(), publicationId: pubId, version,
      files: all.map((f) => ({ path: f.path, kind: f.kind, size: f.size, content: f.content })),
      readme: readme.content, verification: level, buildability: project.buildability?.score ?? null,
      hazards: project.safetyHazards, projectType: project.type, projectRevision: project.currentRevision,
      changeNote: body.changeNote ?? null, createdAt: now,
    });
    const common = {
      title: body.title, summary: body.summary, category: body.category, license: body.license, tags: body.tags,
      latestVersion: version, status: "published" as const, verification: level, buildability: project.buildability?.score ?? null,
      hazards: project.safetyHazards,
    };
    let doc: PublicationDoc;
    if (existing) {
      const repro = existing.repro;
      await this.repo.updatePublication(existing._id, { ...common, verificationRank: rankOf(level, repro.reproduced) });
      doc = (await this.repo.findById(existing._id))!;
    } else {
      doc = {
        _id: pubId, slug: `${slugify(body.title).slice(0, 60)}-${Math.random().toString(36).slice(2, 7)}`, ownerId: new ObjectId(userId), sourceProjectId: project._id,
        ...common, verificationRank: rank(level), repro: { reproduced: 0, partial: 0, failed: 0 }, forkCount: 0, commentCount: 0,
        forkedFrom: project.forkedFrom ? { ...project.forkedFrom } : null, createdAt: now, updatedAt: now,
      };
      await this.repo.insertPublication(doc);
      await this.notifications.notify(await this.repo.followerIds(new ObjectId(userId)), { type: "followed_published", message: `${me.displayName} published "${body.title}"`, link: `/app/discover/${doc.slug}` });
    }
    await this.projects.recordEvent(project._id, "published", `Published "${body.title}" as version ${version} under ${body.license}`, userId, { slug: doc.slug, version });
    return this.toSummary(doc, new Map([[userId, me.displayName]]));
  }

  async withdraw(projectId: string, userId: string): Promise<void> {
    const project = await this.projects.assertWritable(projectId, userId);
    const pub = await this.repo.findBySourceProject(project._id);
    if (!pub || pub.status === "withdrawn") throw notFound("This project isn't published");
    if (pub.status === "hidden") throw forbidden("A moderator has hidden this publication. Withdrawing it is not possible until it is restored.");
    await this.repo.updatePublication(pub._id, { status: "withdrawn" });
    await this.projects.recordEvent(project._id, "unpublished", `Withdrew "${pub.title}" from the community`, userId);
  }

  /** The owner's view of their project's publication (or null). */
  async forProject(projectId: string, userId: string): Promise<{ publication: PublicationSummary; versions: PublicationDetail["versions"] } | null> {
    const project = await this.projects.assertReadable(projectId, userId);
    const pub = await this.repo.findBySourceProject(project._id);
    if (!pub) return null;
    const names = await this.auth.publicNames([userId]);
    return { publication: this.toSummary(pub, names), versions: await this.versionList(pub) };
  }

  async mine(userId: string): Promise<PublicationSummary[]> {
    const docs = await this.repo.listByOwner(new ObjectId(userId));
    const names = await this.auth.publicNames([userId]);
    return docs.map((d) => this.toSummary(d, names));
  }

  // --- reading ---------------------------------------------------------------

  async list(rawQuery: unknown, userId: string | null) {
    const q = publicationListQuerySchema.parse(rawQuery);
    if (q.following && !userId) throw new HttpError(401, "UNAUTHORIZED", "Sign in to see work from people you follow.");
    const following = userId ? await this.repo.followingIds(new ObjectId(userId)) : [];
    const { items, total } = await this.repo.list({ ...q, minRank: q.minVerification ? rank(q.minVerification) : undefined, ...(q.following ? { ownerIds: following } : {}) });
    const names = await this.auth.publicNames(items.map((i) => oid(i.ownerId)));
    const followed = new Set(following.map(oid));
    return { items: items.map((d) => this.toSummary(d, names, followed.has(oid(d.ownerId)))), total, page: q.page, limit: q.limit, hasMore: q.page * q.limit < total };
  }

  private async versionList(pub: PublicationDoc) {
    return (await this.repo.listVersions(pub._id)).map((v) => ({ version: v.version, publishedAt: v.createdAt.toISOString(), changeNote: v.changeNote, verification: v.verification }));
  }

  private async versionOf(pub: PublicationDoc, version?: number): Promise<VersionDoc> {
    const v = await this.repo.getVersion(pub._id, version ?? pub.latestVersion);
    if (!v) throw notFound("That version doesn't exist");
    return v;
  }

  async get(slug: string, userId: string | null): Promise<PublicationDetail> {
    const pub = await this.load(slug, userId);
    const v = await this.versionOf(pub);
    const names = await this.auth.publicNames([oid(pub.ownerId)]);
    const followingAuthor = userId ? await this.repo.isFollowing(new ObjectId(userId), pub.ownerId) : false;
    return {
      ...this.toSummary(pub, names, followingAuthor),
      readme: v.readme,
      files: v.files.map((f) => ({ path: f.path, kind: f.kind, size: f.size })),
      versions: await this.versionList(pub),
      forkedFrom: pub.forkedFrom ? { slug: pub.forkedFrom.slug, title: pub.forkedFrom.title, authorName: pub.forkedFrom.authorName, version: pub.forkedFrom.version, license: pub.forkedFrom.license } : null,
      projectType: v.projectType,
      mine: oid(pub.ownerId) === userId,
    };
  }

  async file(slug: string, userId: string | null, path: string, version?: number): Promise<{ path: string; content: string; version: number }> {
    const pub = await this.load(slug, userId);
    const v = await this.versionOf(pub, version);
    const f = v.files.find((x) => x.path === path);
    if (!f) throw notFound("That file isn't in this version");
    return { path: f.path, content: f.content, version: v.version };
  }

  // --- forking ---------------------------------------------------------------

  async fork(slug: string, userId: string, input: unknown): Promise<{ projectId: string }> {
    const { version } = forkInputSchema.parse(input ?? {});
    const pub = await this.load(slug, userId);
    if (pub.status !== "published") throw notFound("That publication doesn't exist");
    if (!LICENSES[pub.license].forkable) throw forbidden("The author published this as view-only, so it can't be forked.");
    const v = await this.versionOf(pub, version);
    const names = await this.auth.publicNames([oid(pub.ownerId)]);
    const authorName = names.get(oid(pub.ownerId))!;
    const lineage = { publicationId: oid(pub._id), slug: pub.slug, version: v.version, title: pub.title, authorName, license: pub.license };

    const doc = await this.projectRepo.create({
      ownerId: new ObjectId(userId),
      title: `${pub.title} (fork)`.slice(0, 200),
      description: `${pub.summary}\n\nForked from "${pub.title}" by ${authorName}, version ${v.version}, licensed ${LICENSES[pub.license].label}.`,
      type: v.projectType as never,
      tags: pub.tags,
      safetyHazards: v.hazards,
      forkedFrom: lineage,
    });
    // Everything arrives as a draft: nothing inherits the original's compiled/tested status.
    const attribution = `# Attribution\n\nThis project is a fork of **${pub.title}** by **${authorName}**, version ${v.version}.\n\n- Licence: ${LICENSES[pub.license].label} (SPDX: ${pub.license})\n- Original: /app/discover/${pub.slug}\n\nKeep this notice when you share or publish your changes.\n`;
    for (const f of v.files) {
      if (f.path === "docs/ATTRIBUTION.md") continue;
      await this.files.writeAsAgent({ projectId: doc._id, path: f.path, content: f.content, taskId: null, origin: "forked", verification: "draft", message: `Forked from ${pub.slug} v${v.version}` });
    }
    await this.files.writeAsAgent({ projectId: doc._id, path: "docs/ATTRIBUTION.md", content: attribution, taskId: null, origin: "forked", verification: "draft", message: "Attribution to the original" });
    await this.repo.incCounters(pub._id, { forkCount: 1 });
    const forker = (await this.auth.publicNames([userId])).get(userId) ?? "Someone";
    await this.notifications.notify([pub.ownerId], { type: "fork", message: `${forker} forked "${pub.title}"`, link: `/app/discover/${pub.slug}`, except: userId });
    await this.projects.recordEvent(doc._id, "forked", `Forked "${pub.title}" by ${authorName} (version ${v.version})`, userId, { slug: pub.slug });
    return { projectId: oid(doc._id) };
  }

  // --- discussion ---------------------------------------------------------------

  async comments(slug: string, userId: string | null): Promise<PublicationComment[]> {
    const pub = await this.load(slug, userId);
    const docs = await this.repo.listComments(pub._id);
    const names = await this.auth.publicNames(docs.map((c) => oid(c.authorId)));
    return docs.map((c) => ({ id: oid(c._id), author: { id: oid(c.authorId), name: names.get(oid(c.authorId))! }, body: c.body, createdAt: c.createdAt.toISOString(), mine: oid(c.authorId) === userId }));
  }

  async addComment(slug: string, userId: string, input: unknown): Promise<PublicationComment> {
    const { body } = createCommentSchema.parse(input);
    const pub = await this.load(slug, userId);
    if (pub.status !== "published") throw conflict("This publication has been withdrawn, so it no longer takes comments.");
    const doc = { _id: new ObjectId(), publicationId: pub._id, authorId: new ObjectId(userId), body, createdAt: new Date() };
    await this.repo.insertComment(doc);
    await this.repo.incCounters(pub._id, { commentCount: 1 });
    const names = await this.auth.publicNames([userId]);
    await this.notifications.notify([pub.ownerId], { type: "comment", message: `${names.get(userId) ?? "Someone"} commented on "${pub.title}"`, link: `/app/discover/${pub.slug}`, except: userId });
    return { id: oid(doc._id), author: { id: userId, name: names.get(userId)! }, body, createdAt: doc.createdAt.toISOString(), mine: true };
  }

  /** The author of a comment, or the owner of the publication, can remove it. */
  async deleteComment(slug: string, commentId: string, userId: string): Promise<void> {
    const pub = await this.load(slug, userId);
    if (!ObjectId.isValid(commentId)) throw notFound("Comment not found");
    const c = await this.repo.findComment(new ObjectId(commentId));
    if (!c || oid(c.publicationId) !== oid(pub._id)) throw notFound("Comment not found");
    if (oid(c.authorId) !== userId && oid(pub.ownerId) !== userId) throw forbidden("You can only remove your own comments, or comments on your own publication.");
    await this.repo.deleteComment(c._id);
    await this.repo.incCounters(pub._id, { commentCount: -1 });
  }

  // --- independent reports ---------------------------------------------------------------

  async reproductions(slug: string, userId: string | null): Promise<Reproduction[]> {
    const pub = await this.load(slug, userId);
    const docs = await this.repo.listReproductions(pub._id);
    const names = await this.auth.publicNames(docs.map((r) => oid(r.authorId)));
    return docs.map((r) => ({ id: oid(r._id), author: { id: oid(r.authorId), name: names.get(oid(r.authorId))! }, result: r.result, notes: r.notes, version: r.version, createdAt: r.createdAt.toISOString(), mine: oid(r.authorId) === userId }));
  }

  /**
   * "I built it": one report per person per publication. The author can't
   * vouch for themselves, and the reporter must have forked it, which is what
   * ties the report to someone who actually worked from this version.
   */
  async report(slug: string, userId: string, input: unknown): Promise<Reproduction[]> {
    const body = reproductionInputSchema.parse(input);
    const pub = await this.load(slug, userId);
    if (pub.status !== "published") throw conflict("This publication has been withdrawn.");
    if (oid(pub.ownerId) === userId) throw forbidden("You can't report on your own work. Reproduction has to come from someone else.");
    if (!(await this.projects.hasForkOf(userId, oid(pub._id)))) throw forbidden("Fork it first and build from your fork: a report should come from someone who worked from this version.");
    const version = body.version ?? pub.latestVersion;
    if (!(await this.repo.getVersion(pub._id, version))) throw notFound("That version doesn't exist");
    await this.repo.upsertReproduction(pub._id, new ObjectId(userId), { version, result: body.result, notes: body.notes });
    const repro = await this.repo.countReproductions(pub._id, pub.ownerId);
    await this.repo.updatePublication(pub._id, { repro, verificationRank: rankOf(pub.verification, repro.reproduced) });
    const reporter = (await this.auth.publicNames([userId])).get(userId) ?? "Someone";
    await this.notifications.notify([pub.ownerId], { type: "reproduction", message: `${reporter} reported "${body.result}" building "${pub.title}"`, link: `/app/discover/${pub.slug}` });
    return this.reproductions(slug, userId);
  }

  // --- following ---------------------------------------------------------------

  async follow(authorId: string, userId: string, on: boolean): Promise<{ following: boolean }> {
    if (!ObjectId.isValid(authorId)) throw notFound("Member not found");
    if (authorId === userId) throw badRequest("You can't follow yourself.");
    await this.auth.getProfile(authorId).catch(() => { throw notFound("Member not found"); });
    const names = await this.auth.publicNames([userId]);
    if (on) {
      const r = await this.repo.follow(new ObjectId(userId), new ObjectId(authorId));
      if (r.upsertedCount) await this.notifications.notify([authorId], { type: "follower", message: `${names.get(userId) ?? "Someone"} started following you`, link: null });
    } else await this.repo.unfollow(new ObjectId(userId), new ObjectId(authorId));
    return { following: on };
  }

  // --- abuse reports and moderation ---------------------------------------------------------------

  /** Report a publication (or a comment on it) to the moderators. One report per person per item. */
  async flag(slug: string, userId: string, input: unknown): Promise<{ reported: true }> {
    const body = flagInputSchema.parse(input);
    const pub = await this.load(slug, userId);
    if (oid(pub.ownerId) === userId && !body.commentId) throw badRequest("You can't report your own publication. Withdraw it instead.");
    let targetType: "publication" | "comment" = "publication";
    let targetId = pub._id;
    if (body.commentId) {
      const c = await this.repo.findComment(new ObjectId(body.commentId));
      if (!c || !c.publicationId.equals(pub._id)) throw notFound("Comment not found");
      if (oid(c.authorId) === userId) throw badRequest("You can't report your own comment. Delete it instead.");
      targetType = "comment";
      targetId = c._id;
    }
    await this.repo.addFlag({ targetType, targetId, publicationId: pub._id, reporterId: new ObjectId(userId), reason: body.reason, details: body.details });
    return { reported: true };
  }

  private async assertModerator(userId: string) {
    if (!(await this.isModerator(userId))) throw forbidden("Only moderators can do this.");
  }

  async moderationQueue(userId: string): Promise<ContentFlag[]> {
    await this.assertModerator(userId);
    const groups = await this.repo.openFlags();
    const out: ContentFlag[] = [];
    for (const g of groups) {
      const pub = await this.repo.findById(g.publicationId);
      if (!pub) continue;
      const comment = g._id.targetType === "comment" ? await this.repo.findComment(g._id.targetId) : null;
      out.push({
        id: oid(g.flagId), targetType: g._id.targetType, publication: { slug: pub.slug, title: pub.title, status: pub.status },
        comment: comment ? { id: oid(comment._id), body: comment.body } : null,
        reason: g.reason, details: g.details, reports: g.reports, status: "open", createdAt: g.createdAt.toISOString(),
      });
    }
    return out;
  }

  /** Act on a report. Every action closes all open reports on that item and tells the author what happened. */
  async moderate(flagId: string, userId: string, input: unknown): Promise<{ done: true }> {
    await this.assertModerator(userId);
    const { action, note } = moderationActionSchema.parse(input);
    if (!ObjectId.isValid(flagId)) throw notFound("Report not found");
    const f = await this.repo.findFlag(new ObjectId(flagId));
    if (!f) throw notFound("Report not found");
    const pub = await this.repo.findById(f.publicationId);
    if (!pub) throw notFound("Publication not found");
    const why = note ? ` Note from the moderators: ${note}` : "";
    if (action === "dismiss") {
      await this.repo.closeFlags(f.targetType, f.targetId, "dismissed");
    } else if (action === "hide" || action === "restore") {
      if (f.targetType !== "publication") throw badRequest("Hide and restore apply to publications.");
      await this.repo.updatePublication(pub._id, { status: action === "hide" ? "hidden" : "published" });
      await this.repo.closeFlags(f.targetType, f.targetId, "actioned");
      await this.notifications.notify([pub.ownerId], {
        type: "moderation",
        message: action === "hide" ? `"${pub.title}" was hidden from the community after a report (${FLAG_REASON_LABELS[f.reason]}).${why}` : `"${pub.title}" is visible in the community again.${why}`,
        link: `/app/discover/${pub.slug}`,
      });
    } else {
      if (f.targetType !== "comment") throw badRequest("This report is about a publication, not a comment.");
      const c = await this.repo.findComment(f.targetId);
      if (c) {
        await this.repo.deleteComment(c._id);
        await this.repo.incCounters(pub._id, { commentCount: -1 });
        await this.notifications.notify([c.authorId], { type: "moderation", message: `Your comment on "${pub.title}" was removed after a report (${FLAG_REASON_LABELS[f.reason]}).${why}`, link: `/app/discover/${pub.slug}` });
      }
      await this.repo.closeFlags(f.targetType, f.targetId, "actioned");
    }
    return { done: true };
  }

  /** Account deletion (called by AccountService only). */
  purgeUser(userId: string) {
    return this.repo.purgeUser(new ObjectId(userId));
  }
  /** Account export (called by AccountService only). */
  dataOf(userId: string) {
    return this.repo.dataOf(new ObjectId(userId));
  }
}

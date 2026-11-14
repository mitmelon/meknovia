import { randomInt } from "node:crypto";
import { ObjectId, type Db } from "mongodb";
import {
  JOIN_CODE_ALPHABET, JOIN_CODE_LENGTH, createClassSchema, joinClassSchema, submitToClassSchema,
  type ClassDetail, type ClassSubmission, type ClassSummary,
} from "@meknovia/shared";
import { COLLECTIONS } from "../../db/mongo.js";
import { HttpError, badRequest, forbidden, notFound, oid } from "../../utils/index.js";
import { AuthService } from "../auth/auth.service.js";
import { ExportService } from "../export/export.service.js";
import { ImportService } from "../export/import.service.js";
import { NotificationService } from "../notifications/notifications.service.js";
import { ProjectService } from "../projects/project.service.js";

interface ClassDoc { _id: ObjectId; ownerId: ObjectId; name: string; joinCode: string; createdAt: Date }
interface MemberDoc { _id: ObjectId; classId: ObjectId; userId: ObjectId; joinedAt: Date }
interface SubmissionDoc {
  _id: ObjectId; classId: ObjectId; studentId: ObjectId; sourceProjectId: ObjectId; teacherProjectId: ObjectId;
  projectTitle: string; submittedAt: Date; returnedAt: Date | null;
}

const MAX_CLASSES_PER_TEACHER = 50;
const MAX_STUDENTS = 300;

export function newJoinCode(): string {
  let s = "";
  for (let i = 0; i < JOIN_CODE_LENGTH; i++) s += JOIN_CODE_ALPHABET[randomInt(JOIN_CODE_ALPHABET.length)];
  return s;
}

async function streamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(Buffer.isBuffer(c) ? c : typeof c === "string" ? Buffer.from(c) : Buffer.from(c as unknown as Uint8Array));
  return Buffer.concat(chunks);
}

/**
 * Teacher classes. Hand-in and return reuse the export/import pipeline, so a
 * class submission is exactly what a hand-in ZIP would produce: a new private
 * project for the teacher, everything re-validated, verification not inherited.
 */
export class ClassesService {
  private readonly auth: AuthService;
  private readonly projects: ProjectService;
  constructor(private readonly db: Db) {
    this.auth = new AuthService(db);
    this.projects = new ProjectService(db);
  }
  private get classes() { return this.db.collection<ClassDoc>(COLLECTIONS.classes); }
  private get members() { return this.db.collection<MemberDoc>(COLLECTIONS.classMembers); }
  private get submissions() { return this.db.collection<SubmissionDoc>(COLLECTIONS.classSubmissions); }

  private async load(classId: string) {
    if (!ObjectId.isValid(classId)) throw notFound("Class not found");
    const c = await this.classes.findOne({ _id: new ObjectId(classId) });
    if (!c) throw notFound("Class not found");
    return c;
  }
  /** The caller's role in a class; strangers get a 404 so class ids reveal nothing. */
  private async role(c: ClassDoc, userId: string): Promise<"teacher" | "student"> {
    if (c.ownerId.equals(userId)) return "teacher";
    if (await this.members.findOne({ classId: c._id, userId: new ObjectId(userId) })) return "student";
    throw notFound("Class not found");
  }

  private async summary(c: ClassDoc, role: "teacher" | "student", names: Map<string, string>): Promise<ClassSummary> {
    return {
      id: oid(c._id), name: c.name, role, teacherName: names.get(oid(c.ownerId)) ?? "Teacher",
      joinCode: role === "teacher" ? c.joinCode : null,
      students: await this.members.countDocuments({ classId: c._id }),
      createdAt: c.createdAt.toISOString(),
    };
  }

  async list(userId: string): Promise<ClassSummary[]> {
    const uid = new ObjectId(userId);
    const teaching = await this.classes.find({ ownerId: uid }).sort({ createdAt: -1 }).toArray();
    const memberOf = await this.members.find({ userId: uid }).toArray();
    const enrolled = memberOf.length ? await this.classes.find({ _id: { $in: memberOf.map((m) => m.classId) } }).toArray() : [];
    const names = await this.auth.publicNames([...teaching, ...enrolled].map((c) => oid(c.ownerId)));
    return [
      ...(await Promise.all(teaching.map((c) => this.summary(c, "teacher", names)))),
      ...(await Promise.all(enrolled.map((c) => this.summary(c, "student", names)))),
    ];
  }

  async create(userId: string, input: unknown): Promise<ClassSummary> {
    const { name } = createClassSchema.parse(input);
    const uid = new ObjectId(userId);
    if ((await this.classes.countDocuments({ ownerId: uid })) >= MAX_CLASSES_PER_TEACHER) throw new HttpError(409, "CLASS_LIMIT", `You can run at most ${MAX_CLASSES_PER_TEACHER} classes.`);
    for (let attempt = 0; attempt < 5; attempt++) {
      const doc: ClassDoc = { _id: new ObjectId(), ownerId: uid, name, joinCode: newJoinCode(), createdAt: new Date() };
      try {
        await this.classes.insertOne(doc);
        return this.summary(doc, "teacher", await this.auth.publicNames([userId]));
      } catch (e) {
        if ((e as { code?: number }).code !== 11000) throw e; // join code collision: try another
      }
    }
    throw new HttpError(503, "CLASS_CODE", "Could not create a join code. Try again.");
  }

  async join(userId: string, input: unknown): Promise<ClassSummary> {
    const { code } = joinClassSchema.parse(input);
    const c = await this.classes.findOne({ joinCode: code });
    if (!c) throw notFound("No class has that join code.");
    if (c.ownerId.equals(userId)) throw badRequest("You teach this class.");
    if ((await this.members.countDocuments({ classId: c._id })) >= MAX_STUDENTS) throw new HttpError(409, "CLASS_FULL", "This class is full.");
    await this.members.updateOne({ classId: c._id, userId: new ObjectId(userId) }, { $setOnInsert: { joinedAt: new Date() } }, { upsert: true });
    return this.summary(c, "student", await this.auth.publicNames([oid(c.ownerId)]));
  }

  async detail(classId: string, userId: string): Promise<ClassDetail> {
    const c = await this.load(classId);
    const role = await this.role(c, userId);
    const members = role === "teacher" ? await this.members.find({ classId: c._id }).sort({ joinedAt: 1 }).toArray() : [];
    const subs = await this.submissions
      .find(role === "teacher" ? { classId: c._id } : { classId: c._id, studentId: new ObjectId(userId) })
      .sort({ submittedAt: -1 }).limit(500).toArray();
    const names = await this.auth.publicNames([oid(c.ownerId), ...members.map((m) => oid(m.userId)), ...subs.map((s) => oid(s.studentId))]);
    return {
      ...(await this.summary(c, role, names)),
      members: members.map((m) => ({ id: oid(m.userId), name: names.get(oid(m.userId)) ?? "Student", joinedAt: m.joinedAt.toISOString() })),
      submissions: subs.map((s): ClassSubmission => ({
        id: oid(s._id), classId: oid(s.classId), studentId: oid(s.studentId), studentName: names.get(oid(s.studentId)) ?? "Student",
        projectTitle: s.projectTitle, submittedAt: s.submittedAt.toISOString(), returnedAt: s.returnedAt?.toISOString() ?? null,
        teacherProjectId: role === "teacher" ? oid(s.teacherProjectId) : null,
        sourceProjectId: role === "student" ? oid(s.sourceProjectId) : null,
      })),
    };
  }

  /** A student hands in one of their own projects. The teacher gets a private copy made by the importer. */
  async submit(classId: string, userId: string, input: unknown): Promise<ClassSubmission> {
    const c = await this.load(classId);
    if ((await this.role(c, userId)) !== "student") throw forbidden("Only students in this class can hand in work.");
    const { projectId } = submitToClassSchema.parse(input);
    const project = await this.projects.assertWritable(projectId, userId); // their own project
    const zip = await streamToBuffer((await new ExportService(this.db).build(projectId, userId)).stream);
    const imported = await new ImportService(this.db).importZip(oid(c.ownerId), zip);
    const doc: SubmissionDoc = {
      _id: new ObjectId(), classId: c._id, studentId: new ObjectId(userId), sourceProjectId: project._id,
      teacherProjectId: new ObjectId(imported.projectId), projectTitle: project.title, submittedAt: new Date(), returnedAt: null,
    };
    await this.submissions.insertOne(doc);
    await this.projects.recordEvent(project._id, "class_submitted", `Handed in to ${c.name}`, userId);
    const names = await this.auth.publicNames([userId]);
    await new NotificationService(this.db).notify([c.ownerId], { type: "class_submission", message: `${names.get(userId) ?? "A student"} handed in "${project.title}" to ${c.name}`, link: `/app/classes/${classId}` });
    return {
      id: oid(doc._id), classId, studentId: userId, studentName: names.get(userId) ?? "Student", projectTitle: doc.projectTitle,
      submittedAt: doc.submittedAt.toISOString(), returnedAt: null, teacherProjectId: null, sourceProjectId: projectId,
    };
  }

  /** The teacher returns their review: review/feedback.json from their copy is written into the student's project. */
  async returnFeedback(classId: string, submissionId: string, userId: string): Promise<{ returnedAt: string }> {
    const c = await this.load(classId);
    if ((await this.role(c, userId)) !== "teacher") throw forbidden("Only the teacher can return feedback.");
    if (!ObjectId.isValid(submissionId)) throw notFound("Submission not found");
    const s = await this.submissions.findOne({ _id: new ObjectId(submissionId), classId: c._id });
    if (!s) throw notFound("Submission not found");
    // The student must still be in the class and still own the project.
    if (!(await this.members.findOne({ classId: c._id, userId: s.studentId }))) throw new HttpError(409, "NOT_IN_CLASS", "The student has left this class.");
    const zip = await streamToBuffer((await new ExportService(this.db).build(oid(s.teacherProjectId), userId)).stream);
    await new ImportService(this.db).importReview(oid(s.sourceProjectId), oid(s.studentId), zip);
    const returnedAt = new Date();
    await this.submissions.updateOne({ _id: s._id }, { $set: { returnedAt } });
    await new NotificationService(this.db).notify([s.studentId], { type: "class_feedback", message: `Feedback on "${s.projectTitle}" is back from ${c.name}`, link: `/app/projects/${oid(s.sourceProjectId)}` });
    return { returnedAt: returnedAt.toISOString() };
  }

  /** The teacher removes a student. Their past submissions stay with the teacher. */
  async removeMember(classId: string, memberId: string, userId: string): Promise<void> {
    const c = await this.load(classId);
    if ((await this.role(c, userId)) !== "teacher") throw forbidden("Only the teacher can remove students.");
    if (!ObjectId.isValid(memberId)) throw notFound("Student not found");
    const r = await this.members.deleteOne({ classId: c._id, userId: new ObjectId(memberId) });
    if (r.deletedCount === 0) throw notFound("Student not found");
  }

  /** Account deletion: classes they teach (with members and hand-in records) and their memberships. Teachers' copies are the teacher's projects and stay. */
  async purgeUser(userId: string): Promise<void> {
    const uid = new ObjectId(userId);
    const teaching = (await this.classes.find({ ownerId: uid }, { projection: { _id: 1 } }).toArray()).map((c) => c._id);
    await Promise.all([
      this.classes.deleteMany({ _id: { $in: teaching } }),
      this.members.deleteMany({ $or: [{ classId: { $in: teaching } }, { userId: uid }] }),
      this.submissions.deleteMany({ $or: [{ classId: { $in: teaching } }, { studentId: uid }] }),
    ]);
  }
}

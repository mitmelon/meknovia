import { z } from "zod";

/**
 * Classes: a teacher creates a class and shares its join code; students join
 * and submit projects. A submission is a private copy for the teacher (the
 * same as importing a hand-in ZIP); returning it copies the teacher's
 * review/feedback.json back into the student's project.
 */
export const JOIN_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const JOIN_CODE_LENGTH = 8;

export const createClassSchema = z.object({ name: z.string().trim().min(1).max(80) }).strict();
export const joinClassSchema = z
  .object({ code: z.string().trim().toUpperCase().regex(new RegExp(`^[${JOIN_CODE_ALPHABET}]{${JOIN_CODE_LENGTH}}$`), "A join code is 8 letters and digits") })
  .strict();
export const submitToClassSchema = z.object({ projectId: z.string().regex(/^[a-f0-9]{24}$/) }).strict();

export const classSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(["teacher", "student"]),
  teacherName: z.string(),
  /** Only the teacher sees the code. */
  joinCode: z.string().nullable(),
  students: z.number().int(),
  createdAt: z.string(),
});
export type ClassSummary = z.infer<typeof classSummarySchema>;

export const classSubmissionSchema = z.object({
  id: z.string(),
  classId: z.string(),
  studentId: z.string(),
  studentName: z.string(),
  projectTitle: z.string(),
  submittedAt: z.string(),
  returnedAt: z.string().nullable(),
  /** The teacher's copy (teacher only). */
  teacherProjectId: z.string().nullable(),
  /** The student's own project (student only). */
  sourceProjectId: z.string().nullable(),
});
export type ClassSubmission = z.infer<typeof classSubmissionSchema>;

export const classDetailSchema = classSummarySchema.extend({
  members: z.array(z.object({ id: z.string(), name: z.string(), joinedAt: z.string() })),
  submissions: z.array(classSubmissionSchema),
});
export type ClassDetail = z.infer<typeof classDetailSchema>;

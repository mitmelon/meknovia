import { z } from "zod";

export const NOTIFICATION_TYPES = [
  "comment", "fork", "reproduction", "followed_published", "follower",
  "class_submission", "class_feedback", "moderation",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const notificationSchema = z.object({
  id: z.string(),
  type: z.enum(NOTIFICATION_TYPES),
  message: z.string(),
  /** An app path to open, e.g. /app/discover/<slug>. */
  link: z.string().nullable(),
  read: z.boolean(),
  createdAt: z.string(),
});
export type Notification = z.infer<typeof notificationSchema>;

export const markNotificationsReadSchema = z.object({ ids: z.array(z.string().regex(/^[a-f0-9]{24}$/)).max(100).optional() }).strict();

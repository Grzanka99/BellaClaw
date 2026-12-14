// Answer bodies of the gateway's reminder routes, checked as they arrive.
import { z } from "zod";

// nextRunAt, firstFiredAt: epoch ms
export const SReminderBody = z.object({
  id: z.number(),
  conversationKey: z.string(),
  title: z.string(),
  nextRunAt: z.number(),
  firstFiredAt: z.number(),
  snoozed: z.boolean(),
});

// GET /api/reminders, and POST /api/reminders/:id/done or /snooze after the action: the account's
// due reminders, by first fire
export const SRemindersBody = z.object({ reminders: z.array(SReminderBody) });

export type TRemindersBody = z.infer<typeof SRemindersBody>;

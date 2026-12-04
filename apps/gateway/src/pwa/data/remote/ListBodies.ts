// Answer bodies of the gateway's list routes, checked as they arrive.
import { z } from "zod";

// expiresAt, updatedAt: epoch ms; expiresAt absent or null for a list that never ends. Items by
// position
export const SListBody = z.object({
  id: z.string(),
  name: z.string(),
  expiresAt: z.number().nullish(),
  updatedAt: z.number(),
  items: z.array(z.object({ id: z.string(), text: z.string(), done: z.boolean() })),
});

// GET /api/lists: the lists that have not ended, oldest first
export const SListsBody = z.object({ lists: z.array(SListBody) });

export type TListsBody = z.infer<typeof SListsBody>;

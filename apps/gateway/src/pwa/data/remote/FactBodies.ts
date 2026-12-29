// Answer bodies of the gateway's fact routes, checked as they arrive.
import { z } from "zod";

// createdAt: epoch ms
const SFactNodeBody = z.object({
  id: z.number(),
  text: z.string(),
  createdAt: z.number(),
  essential: z.boolean(),
  x: z.number(),
  y: z.number(),
  z: z.number(),
});

// GET /api/facts: the account's facts and their links
export const SFactsBody = z.object({
  nodes: z.array(SFactNodeBody),
  links: z.array(z.object({ source: z.number(), target: z.number() })),
});

// DELETE /api/facts/:factId: the fact is forgotten
export const SFactForgottenBody = z.object({ factId: z.number() });

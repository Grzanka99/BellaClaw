// Answer bodies of the gateway's account routes, checked as they arrive. Request bodies are the
// gateway's own types (api-types.ts).
import { z } from "zod";

// the answer of register, login, link login, link and GET /api/me to the PWA: the account, no token,
// and the server's VAPID public key while it sends Web Push
export const SAccountBody = z.object({
  username: z.string(),
  vapidPublicKey: z.string().optional(),
});

// POST /api/link/check: username is present when the link's chat belongs to an account
export const SLinkCheckBody = z.discriminatedUnion("valid", [
  z.object({ valid: z.literal(false) }),
  z.object({ valid: z.literal(true), chatKey: z.string(), username: z.string().optional() }),
]);

// the answer of POST /api/logout
export const SOkBody = z.object({ ok: z.boolean() });

// every answer outside 2xx
export const SErrorBody = z.object({ error: z.string().optional() });

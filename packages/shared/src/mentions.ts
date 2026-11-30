import { z } from "zod";

// GET /internal/accounts/:accountId/mentions response, and GET /api/mentions of the edge: what the
// app offers after "@", the account's contacts oldest first. name: unique per account, may hold
// spaces; a message names a mention as "@" and its name
export const SGatewayMentions = z
  .object({
    mentions: z.array(
      z
        .object({
          kind: z.literal("contact"),
          id: z.string(),
          name: z.string(),
          aliases: z.array(z.string()),
        })
        .strict(),
    ),
  })
  .strict();

export type TGatewayMentions = z.infer<typeof SGatewayMentions>;

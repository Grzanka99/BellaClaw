// Answer bodies of the gateway's conversation routes, checked as they arrive.
import { z } from "zod";

// a row of history: a message or a display row; createdAt epoch ms
export const SHistoryRowBody = z.object({
  id: z.number(),
  author: z.enum(["user", "assistant"]),
  text: z.string(),
  createdAt: z.number(),
});

// kind is bella or plain; title stays absent until the server writes one; lastMessage is the
// newest row
export const SConversationBody = z.object({
  conversationKey: z.string(),
  kind: z.string(),
  revision: z.number(),
  rewriteRevision: z.number(),
  title: z.string().optional(),
  lastMessage: SHistoryRowBody.optional(),
});

// GET /api/conversations: the Bella conversation first, then the plain chats, the latest active first
export const SConversationsBody = z.object({ conversations: z.array(SConversationBody) });

export type TConversationBody = z.infer<typeof SConversationBody>;

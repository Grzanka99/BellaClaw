// Answer bodies of the gateway's conversation routes and its live stream, checked as they arrive.
import { z } from "zod";

const SCommandStateBody = z.enum(["running", "done", "failed"]);
const SCommandToneBody = z.enum(["neutral", "good", "warning", "bad"]);

// a command's run as of one row; name without "!"
export const SCommandBody = z.object({
  runId: z.string(),
  name: z.string(),
  state: SCommandStateBody,
  outcome: z.string().optional(),
  rows: z
    .array(
      z.object({
        title: z.string(),
        status: z.object({ label: z.string(), tone: SCommandToneBody }).optional(),
        detail: z.string().optional(),
      }),
    )
    .optional(),
});

// A row of history: a message or a display row; createdAt epoch ms. An assistant row has the steps
// of its reply, by start (startedAt epoch ms), when there were any; scheduled marks a delivery of a
// scheduled job; listFinished marks the card of a list the first time it finished; a row of a
// command's run has its command. An image without a mediaId is one the server does not keep
export const SHistoryRowBody = z.object({
  id: z.number(),
  author: z.enum(["user", "assistant"]),
  text: z.string(),
  createdAt: z.number(),
  clientMessageId: z.string().optional(),
  images: z.array(z.object({ mediaId: z.string().optional(), mimeType: z.string() })).optional(),
  steps: z
    .array(
      z.object({
        tool: z.string(),
        label: z.string(),
        detail: z.string(),
        startedAt: z.number(),
        durationMs: z.number(),
        failed: z.boolean(),
      }),
    )
    .optional(),
  scheduled: z.boolean(),
  listFinished: z.object({ name: z.string(), total: z.number() }).optional(),
  command: SCommandBody.optional(),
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

// GET /api/conversations/{key}/messages: rows oldest first, and the cursors of the next pages
export const SHistoryBody = z.object({
  revision: z.number(),
  rewriteRevision: z.number(),
  messages: z.array(SHistoryRowBody),
  nextBefore: z.number().optional(),
  nextAfter: z.number().optional(),
});

// The data of one event of GET /api/stream; which fields it has depends on the event's type. A
// step has stepId, tool, label, detail, state (started, then completed or failed with durationMs)
// and startedAt, epoch ms. A reply to a command sent from the app has its command and the send's
// clientMessageId
export const SStreamEventBody = z.object({
  conversationKey: z.string().optional(),
  typing: z.boolean().default(false),
  text: z.string().optional(),
  stepId: z.string().optional(),
  tool: z.string().optional(),
  label: z.string().optional(),
  detail: z.string().optional(),
  state: z.string().optional(),
  startedAt: z.number().optional(),
  durationMs: z.number().optional(),
  command: SCommandBody.optional(),
  clientMessageId: z.string().optional(),
});

export type TCommandBody = z.infer<typeof SCommandBody>;
export type TCommandToneBody = z.infer<typeof SCommandToneBody>;
export type THistoryRowBody = z.infer<typeof SHistoryRowBody>;
export type TConversationBody = z.infer<typeof SConversationBody>;
export type TStreamEventBody = z.infer<typeof SStreamEventBody>;

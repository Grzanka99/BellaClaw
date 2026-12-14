// Request and answer bodies of the gateway's conversation routes and its live stream; answers are
// checked as they arrive.
import { z } from "zod";
import { SAgentBody } from "./AgentBodies";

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
// scheduled job; listFinished marks the card of a list the first time it finished; reminderDone
// marks the done receipt of a nagging reminder; a row of a command's run has its command. An image without a mediaId is one the server does not keep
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
  reminderDone: z.object({ title: z.string() }).optional(),
  command: SCommandBody.optional(),
});

// the fields every conversation has: lastMessage is the newest row
const SConversationFields = z.object({
  conversationKey: z.string(),
  revision: z.number(),
  rewriteRevision: z.number(),
  lastMessage: SHistoryRowBody.optional(),
});

// Bella's conversation or a plain chat, whose title stays absent until the server writes one; or
// an agent, with its name as title, createdAt (epoch ms) and agent
export const SConversationBody = z.discriminatedUnion("kind", [
  SConversationFields.extend({
    kind: z.enum(["bella", "plain"]),
    title: z.string().optional(),
  }),
  SConversationFields.extend({
    kind: z.literal("agent"),
    title: z.string(),
    createdAt: z.number(),
    agent: SAgentBody,
  }),
]);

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

// GET /api/commands: the command catalog, in its order
export const SCommandsBody = z.object({
  commands: z.array(
    z.object({ name: z.string(), group: z.string(), description: z.string(), usage: z.string() }),
  ),
});

// GET /api/mentions: the account's contacts, oldest first
export const SMentionsBody = z.object({
  mentions: z.array(z.object({ name: z.string(), aliases: z.array(z.string()) })),
});

// the answer of POST /api/conversations/{key}/media: the uploaded image, as a send names it
export const SMediaBody = z.object({ id: z.string(), mimeType: z.string() });

// POST /api/conversations: the new plain chat; POST /api/agents: the new agent's chat
export const SConversationCreatedBody = z.object({ conversationKey: z.string() });

// the answer of POST /api/conversations/{key}/messages, whose clientMessageId this app holds already
export const SSentBody = z.object({});

// a model as a body names it, effort in the server's names
export type TModelBody = { provider: string; model: string; effort: string };

// POST /api/conversations/{key}/messages; model only for a plain chat, effort in the server's
// names; images as their uploads answered. An undefined field is left out
export type TSendBody = {
  clientMessageId: string;
  text: string;
  model?: TModelBody;
  images?: TMediaBody[];
};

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
export type TMediaBody = z.infer<typeof SMediaBody>;

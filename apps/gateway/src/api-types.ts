// The JSON shapes of the gateway's HTTP API, for the browser. Types only: import with
// `import type`, so no server code reaches the client bundle.
import type { TDueReminder, THistoryMessage, TListedConversation } from "@bellaclaw/database";
import type {
  TCommandRun,
  TGatewayCommands,
  TGatewayConversationCreated,
  TGatewayConversationDeleted,
  TGatewayFactForgotten,
  TGatewayLinkState,
  TGatewayMedia,
  TGatewayMentions,
  TGatewayMessageDeleted,
  TGatewayServer,
  TListSnapshot,
} from "@bellaclaw/shared";

// a row the app shows: a message, or a display row (a command with its reply, a notice, a failure
// reply). channel: where it came in or went out; clientMessageId: the id the app gave a message it
// sent; createdAt: epoch ms; images: a user message's images, absent when it has none, each
// downloadable by its mediaId or a placeholder without one; steps: a reply's tool calls by start,
// absent when its turn used no tools, startedAt epoch ms; listFinished: on a finished list's card
// only (an assistant display row, createdAt when it finished), the list's name and item count;
// reminderDone: on a nagging reminder's done receipt only (an assistant display row on the app
// channel, createdAt when it was marked done), the reminder's title
export type { THistoryImage, THistoryMessage, THistoryStep } from "@bellaclaw/database";
// POST /api/conversations/:conversationKey/messages body and answer; model: a plain chat's model;
// images: what uploads to the conversation answered
// GET and PUT /api/personality answer, and PUT /api/personality body (the fields to change, at
// least one): Bella's persona and the persona of the plain chats
// POST /api/agents body: name and instructions not blank, description one line not blank, icon one
// of EAgentIcon, model optional (none for the account's Main model, with Main's effort for it, else
// Medium when the model lists it, else its first); the answer is TConversationCreatedResponse.
// PUT /api/agents/:conversationKey body (the fields to change, at least one) and answer
export type {
  TGatewayAgentCreate,
  TGatewayAgentUpdate,
  TGatewayAgentUpdated,
  TGatewayAppMessage,
  TGatewayAppMessageAccepted,
  TGatewayModelChoice,
  TGatewayModelState,
  TGatewayModelUpdate,
  TGatewayPersonality,
  TGatewayPersonalityUpdate,
  TGatewayReasoningEffort,
  TGatewayServiceTier,
} from "@bellaclaw/shared";

// body of every answer outside 2xx. code research-not-running: a research cancel found no running
// run
export type TApiError = { error: string; code?: "research-not-running" };

// POST /api/link/check body
export type TLinkRequest = { token: string };

// POST /api/link body
export type TLinkConfirmRequest = { token: string };

// POST /api/link/check answer. chatKey: the link's address. username: present when the address is
// linked already, so the link logs into that account
export type TLinkCheckResponse =
  | { valid: false }
  | { valid: true; chatKey: string; username?: string };

// POST /api/link/login body: a link of a linked chat, and an optional new password
export type TLinkLoginRequest = { token: string; password?: string };

// POST /api/register body: either a link of an unlinked chat (token) or the activation code
export type TRegisterRequest = {
  username: string;
  password: string;
  token?: string;
  activationCode?: string;
};

// POST /api/login body; a token is redeemed with the login
export type TLoginRequest = { username: string; password: string; token?: string };

// chatKey: the linked address; linkedAt: epoch ms
export type TLinkedChat = { chatKey: string; state: TGatewayLinkState; linkedAt: number };

// GET /api/me answer, and the answer of register, login, link login and link. chats: oldest link
// first. vapidPublicKey: to the PWA only, the assistant's VAPID public key for a push subscription,
// an uncompressed P-256 point, base64url; absent while the assistant has Web Push off
export type TMeResponse = { username: string; chats: TLinkedChat[]; vapidPublicKey?: string };

// the answer of register, login and link login to the app (a request with a bearer token or the
// client header "app"): the account and the bearer token of its new session
export type TAppSessionResponse = TMeResponse & { token: string };

// POST /api/logout answer
export type TLogoutResponse = { ok: true };

// PUT and DELETE /api/device answer
export type TDeviceResponse = { ok: true };

// DELETE /api/messages/:messageId answer
export type TMessageDeletedResponse = TGatewayMessageDeleted;

// revision: raised on every change of the conversation's transcript; rewriteRevision: the revision
// of its latest change that was not an append. A client synced at or above rewriteRevision fetches
// the rows after its newest by cursor; one below it reloads
export type TConversationRevision = { revision: number; rewriteRevision: number };

// GET /api/conversations answer: the account's Bella conversation first, then its plain chats and
// agents, the latest active first (by their newest row, else their creation). kind bella: the
// account's Bella conversation; plain: a plain chat; agent: an agent's chat. title: a plain chat's,
// absent until one is written, or an agent's name; createdAt: when a plain chat or an agent was
// created, epoch ms; lastMessage: the newest row the app shows, absent while there is none; agent:
// an agent's icon, instructions, description and model
export type TConversationsResponse = { conversations: TListedConversation[] };

// POST /api/conversations answer: a new plain chat, listed and empty, at revision 0
export type TConversationCreatedResponse = TGatewayConversationCreated;

// POST /api/conversations/:conversationKey/media answer: the uploaded image, as a send names it.
// The body is the image's bytes, Content-Type its type
export type TMediaUploadedResponse = TGatewayMedia;

// DELETE /api/conversations/:conversationKey answer: the plain chat or the agent is gone with its
// history
export type TConversationDeletedResponse = TGatewayConversationDeleted;

// GET /api/conversations/:conversationKey/messages answer, oldest first: the newest rows, the rows
// below `before`, or the rows above `after`. nextBefore: the `before` of the older page, when one
// exists; nextAfter: the `after` of the next newer page, when the rows above `after` fill more
// than one page. The revisions are read before the rows, so rows may be newer than them, never
// older
export type THistoryResponse = TConversationRevision & {
  messages: THistoryMessage[];
  nextBefore?: number;
  nextAfter?: number;
};

// GET /api/commands answer: the "!" commands the app lists, in palette order
export type TCommandsResponse = TGatewayCommands;

// GET /api/mentions answer: what the app offers after "@", the account's contacts oldest first.
// name: unique per account, may hold spaces; a message names a mention as "@" and its name
export type TMentionsResponse = TGatewayMentions;

// GET /api/stream server-sent events, data as JSON, each of the signed-in account only. check:
// compare revisions now, sent on connect and whenever the edge's stream to the assistant opens or
// drops, and stop showing typing; changed: the conversation's transcript changed; typing: a turn of
// the conversation started (true) or ended (false); deleted: the plain chat or the agent is gone;
// reply: a confidential reply to a message sent from the app, shown once and never stored, sent
// to app sessions' streams only, with the command run and the request's clientMessageId when it
// answers a command; step: a tool call of the conversation's reply turn started, completed or
// failed, stepId its tool call id, tool the tool's name, startedAt epoch ms, durationMs once it
// ended, result once it ended, a short line of what it found; lists: the account's lists changed,
// read them again; contacts: the account's contacts changed, read GET /api/mentions again;
// research: a research run of the conversation changed, read
// GET /api/conversations/:conversationKey/research again; reminders: the account's due nagging
// reminders changed, read GET /api/reminders again; server: the server's update changed,
// sent to every account, read GET /api/server again; ping: sent every 25 s, which an app answers,
// as it answers a check, with POST /api/stream/ack. A client that missed a delete finds the chat
// gone from the list
export type TAppStreamEvent =
  | { type: "check" }
  | { type: "ping" }
  | ({ type: "changed"; conversationKey: string } & TConversationRevision)
  | { type: "typing"; conversationKey: string; typing: boolean }
  | { type: "deleted"; conversationKey: string }
  | {
      type: "reply";
      conversationKey: string;
      text: string;
      command?: TCommandRun;
      clientMessageId?: string;
    }
  | {
      type: "step";
      conversationKey: string;
      stepId: string;
      tool: string;
      label: string;
      detail: string;
      state: "started" | "completed" | "failed";
      startedAt: number;
      durationMs?: number;
      result?: string;
    }
  | { type: "lists" }
  | { type: "contacts" }
  | { type: "research"; conversationKey: string }
  | { type: "reminders" }
  | { type: "server" };

// GET /api/server answer, and POST /api/server/update answer after the start. canUpdate: the
// account may see and start the server's update, as an activated chat may send !update; without it
// the answer holds nothing else, and the start answers 403. commit: the running commit, short.
// update: the latest run the Update button started, for the whole server,
// absent before the first; text: its latest step; state: running until the run ends, then done or
// failed; outcome: the step in a few words; updatedAt: epoch ms. A start while that run is running
// starts nothing and answers it
export type TServerResponse = TGatewayServer;

// createdAt: epoch ms; essential: the assistant keeps the fact in mind in every turn, else it
// recalls it when a message is about it. x, y, z: the fact's place in the cloud, an upright
// ellipsoid centred on the origin: x² + (y / 1.5)² + z² < 1, filled evenly to its edge (a single
// fact at the origin). Linked facts sit close together; the same facts always get the same places
export type TFactNode = {
  id: number;
  text: string;
  createdAt: number;
  essential: boolean;
  x: number;
  y: number;
  z: number;
};

// source and target are fact ids, source < target
export type TFactLink = { source: number; target: number };

// GET /api/facts answer: the account's facts
export type TFactsResponse = { nodes: TFactNode[]; links: TFactLink[] };

// DELETE /api/facts/:factId answer: the fact is forgotten. 404 for an id that is no live fact of the
// account
export type TFactForgottenResponse = TGatewayFactForgotten;

// a list and its items, by position. createdAt, updatedAt and expiresAt: epoch ms; expiresAt: when
// the list ends, null for never
// POST /api/lists/changes body: the changes, applied in order, all or none. expiresAt: epoch ms or
// null; index: where add_items inserts, the end without one; toIndex past the end moves the item to
// the end
export type { TGatewayListsUpdate, TListOperation, TListSnapshot } from "@bellaclaw/shared";

// GET /api/lists answer, and POST /api/lists/changes answer after the change: the account's lists
// that have not ended, oldest first. A change naming a list or an item the account does not hold
// answers 404 and changes nothing; an invalid one 400
export type TListsResponse = { lists: TListSnapshot[] };

// GET /api/reminders answer, and POST /api/reminders/:id/done and POST /api/reminders/:id/snooze
// answers after the action: the account's nagging reminders from their first fire until they
// stop, by first fire. id: the job's id, which an update of the reminder replaces; conversationKey:
// the chat it delivers to, whose screen shows it; title: the model's short title, for the card,
// the snoozed row and the receipt; nextRunAt, firstFiredAt: epoch ms; snoozed: the card is hidden
// until the next fire, which clears it. An id that is no due reminder of the account answers 404
export type TRemindersResponse = { reminders: TDueReminder[] };

// GET /api/conversations/:conversationKey/research answer, and
// POST /api/conversations/:conversationKey/research/cancel answer after the cancel: the latest
// research run of the conversation, by its start, or null when it has none. A cancel with no
// running run answers 409 with code research-not-running
export type TResearchResponse = { run: TResearchRunView | null };

// startedAt, endedAt: epoch ms, endedAt null while running; answerMessageId: the id of the history
// row that holds the run's delivered answer, as a string, else null. steps: its tool calls in start
// order, each startedAt epoch ms, durationMs once it ended, result once it ended, a short line of
// what it found, such as "8 results"
export type TResearchRunView = {
  id: string;
  topic: string;
  state: "running" | "completed" | "cut-short" | "failed" | "cancelled" | "interrupted";
  startedAt: number;
  endedAt: number | null;
  answerMessageId: string | null;
  steps: {
    stepId: string;
    tool: string;
    label: string;
    detail: string;
    result: string | null;
    state: "started" | "completed" | "failed";
    startedAt: number;
    durationMs: number | null;
  }[];
};

import type { TCommandState, TOption } from "@bellaclaw/shared";
import { sql } from "drizzle-orm";
import {
  check,
  customType,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import type {
  EAgentIcon,
  EAutomationStatus,
  EConnectorKind,
  EConnectorStatus,
  EConversationKind,
  ECronFinishedReason,
  ECronJobStatus,
  ECronJobType,
  EEventType,
  EMailboxStatus,
  EResearchState,
} from "./enums";

export const EMBEDDING_DIMENSIONS = 768;

export const f32Blob = customType<{
  data: number[];
  driverData: ArrayBuffer | Uint8Array;
}>({
  dataType() {
    return `F32_BLOB(${EMBEDDING_DIMENSIONS})`;
  },
  toDriver(value) {
    if (value.length !== EMBEDDING_DIMENSIONS) {
      throw new Error(`Fact embeddings must have ${EMBEDDING_DIMENSIONS} dimensions`);
    }

    return new Float32Array(value).buffer;
  },
  fromDriver(value) {
    // NOTE: selects hand back an ArrayBuffer, but insert .returning() hands back a Uint8Array
    let embedding: number[];
    if (value instanceof Uint8Array) {
      embedding = Array.from(
        new Float32Array(
          value.buffer,
          value.byteOffset,
          value.byteLength / Float32Array.BYTES_PER_ELEMENT,
        ),
      );
    } else {
      embedding = Array.from(new Float32Array(value));
    }

    if (embedding.length !== EMBEDDING_DIMENSIONS) {
      throw new Error(`Stored fact embeddings must have ${EMBEDDING_DIMENSIONS} dimensions`);
    }

    return embedding;
  },
});

export const memoriesTable = sqliteTable(
  "memories",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    chatId: text("chatId").notNull(),
    // the channel the message came in or went out on
    channel: text("channel", { enum: ["signal", "discord", "app"] }).notNull(),
    author: text("author", { enum: ["system", "user", "assistant", "toolResult"] }).notNull(),
    message: text("message").notNull(),
    modelMessage: text("modelMessage"),
    // display: a command, its reply, a notice or a failure reply, shown in history and never
    // replayed to the model
    kind: text("kind", { enum: ["message", "tool", "display"] })
      .notNull()
      .default("message"),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
    // the id the sending client gave the inbound message the row holds
    clientMessageId: text("clientMessageId"),
    // a user message's attachment references as a JSON array, stored with the row at the turn's
    // start, so a turn that never completes keeps them too
    attachments: text("attachments"),
    // a reply's tool calls as a JSON array, stored with the turn's final assistant row; none when
    // the turn used no tools
    steps: text("steps"),
    // a list-finished card's list name and item count as JSON, on its display row only
    listFinished: text("listFinished"),
    // a nagging reminder's done receipt, its title as JSON, on its display row only
    reminderDone: text("reminderDone"),
    // a command run as JSON (SCommandRun), on the request row and each reply or notice row of the
    // run; the request row's has no rows
    command: text("command"),
    // the research run whose answer the row holds, on that delivery's assistant row only
    researchRunId: text("researchRunId"),
  },
  (table) => [index("memories_chat_id_idx").on(table.chatId, table.id)],
);

// the conversations with their owner; revision: raised on every change of the transcript;
// rewriteRevision: the revision of the latest change that was not an append (a delete, or rows
// moved in by a merge); kind: an account's Bella conversation or an unlinked chat (bella), or a
// plain chat or an agent's chat, listed from its creation; title: a plain chat's title, none until
// one is written, or an agent's name; createdAt: when a plain chat or an agent was created, none
// for the others; instructions, icon, provider, model, effort, description: an agent's, set for an
// agent only; description: one line of what the agent is for
export const conversationsTable = sqliteTable("conversations", {
  conversationKey: text("conversationKey").primaryKey(),
  ownerKey: text("ownerKey").notNull(),
  revision: integer("revision").notNull().default(0),
  rewriteRevision: integer("rewriteRevision").notNull().default(0),
  kind: text("kind").$type<EConversationKind>().notNull().default(sql`'bella'`),
  title: text("title"),
  createdAt: integer("createdAt", { mode: "timestamp_ms" }),
  instructions: text("instructions"),
  icon: text("icon").$type<EAgentIcon>(),
  provider: text("provider"),
  model: text("model"),
  effort: text("effort"),
  description: text("description"),
});

// the images the app uploaded, whose bytes the App channel keeps on its data volume under the id;
// accountId: the uploading account; conversationKey: the conversation it was uploaded to. A row
// goes with its file
export const appMediaTable = sqliteTable(
  "app_media",
  {
    id: text("id").primaryKey(),
    accountId: text("accountId").notNull(),
    conversationKey: text("conversationKey").notNull(),
    mimeType: text("mimeType").notNull(),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("app_media_conversation_idx").on(table.conversationKey)],
);

// the app's devices, one per app session, by the id the edge made for the session; accountId: the
// session's account. Its kind is which of the two is set: fcmToken, the Android app's FCM
// registration token, or endpoint, a browser's Web Push endpoint. publicKey and authSecret: its
// RFC 8291 key material, the P-256 public key and the auth secret, base64url
export const appDevicesTable = sqliteTable(
  "app_devices",
  {
    id: text("id").primaryKey(),
    accountId: text("accountId").notNull(),
    fcmToken: text("fcmToken"),
    endpoint: text("endpoint"),
    publicKey: text("publicKey").notNull(),
    authSecret: text("authSecret").notNull(),
    registeredAt: integer("registeredAt", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("app_devices_account_idx").on(table.accountId),
    check(
      "app_devices_kind_check",
      sql`(${table.fcmToken} is null) <> (${table.endpoint} is null)`,
    ),
  ],
);

// named to-do lists, such as a shopping list; ownerKey: an account's or an unlinked address's owner key;
// expiresAt: the list's optional end time, kept after it passes
export const listsTable = sqliteTable(
  "lists",
  {
    id: text("id").primaryKey(),
    ownerKey: text("ownerKey").notNull(),
    name: text("name").notNull(),
    expiresAt: integer("expiresAt", { mode: "timestamp_ms" }),
    // when a change first left the list with items, every one done; it is finished once only
    finishedAt: integer("finishedAt", { mode: "timestamp_ms" }),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updatedAt", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("lists_owner_idx").on(table.ownerKey)],
);

// the items of a list; position: the item's place in its list, dense from 0
export const listItemsTable = sqliteTable(
  "list_items",
  {
    id: text("id").primaryKey(),
    listId: text("listId").notNull(),
    text: text("text").notNull(),
    done: integer("done", { mode: "boolean" }).notNull().default(false),
    position: integer("position").notNull(),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updatedAt", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("list_items_list_position_idx").on(table.listId, table.position)],
);

// the people a list is shared with beside its owner, who is never a row; memberKey: the member's
// owner key; sharedByName: the member's name for the list's owner (the owner's contact's knownAs),
// fixed when shared
export const listMembersTable = sqliteTable(
  "list_members",
  {
    listId: text("listId").notNull(),
    memberKey: text("memberKey").notNull(),
    sharedByName: text("sharedByName").notNull(),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.listId, table.memberKey] }),
    index("list_members_member_idx").on(table.memberKey),
  ],
);

// the connectors the assistant added for an owner, beside the operator's connectors.json; id: a slug
// the agent chose, unique per owner; kind: the protocol; url: the server's http or https URL;
// description: the routing line the delegating agents see; plainChats: the app's plain chats may use
// it; status: pending_add until the user approves, active, pending_removal until the user approves
// the removal (still usable); approvalCode: a random code, new for each pending add or removal, that
// the user's approval must name
export const connectorsTable = sqliteTable(
  "connectors",
  {
    ownerKey: text("ownerKey").notNull(),
    id: text("id").notNull(),
    kind: text("kind").$type<EConnectorKind>().notNull(),
    url: text("url").notNull(),
    description: text("description").notNull(),
    plainChats: integer("plainChats", { mode: "boolean" }).notNull().default(false),
    status: text("status").$type<EConnectorStatus>().notNull(),
    approvalCode: text("approvalCode").notNull().default(""),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updatedAt", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.ownerKey, table.id] })],
);

// the people an owner can address: another owner, reached by a link code that owner handed out.
// ownerKey: whose contact it is; targetOwnerKey: the person it points at; name: the owner's name
// for that person, unique per owner without regard to case; aliases: the owner's other names for
// the person; knownAs: the target's name for the owner, given with the code
export const contactsTable = sqliteTable(
  "contacts",
  {
    id: text("id").primaryKey(),
    ownerKey: text("ownerKey").notNull(),
    targetOwnerKey: text("targetOwnerKey").notNull(),
    name: text("name").notNull(),
    aliases: text("aliases", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    knownAs: text("knownAs").notNull(),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updatedAt", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [uniqueIndex("contacts_owner_target_unique").on(table.ownerKey, table.targetOwnerKey)],
);

// the one-time link codes not yet redeemed; ownerKey: who generated it and becomes reachable by its
// redeemer; name: the generator's name for that person; a code is deleted on redeem
export const contactLinkCodesTable = sqliteTable("contact_link_codes", {
  code: text("code").primaryKey(),
  ownerKey: text("ownerKey").notNull(),
  name: text("name").notNull(),
  expiresAt: integer("expiresAt", { mode: "timestamp_ms" }).notNull(),
});

// Bella's own mailbox of an owner, one per owner key. id: new whenever a host, port or user
// changes, and the key of its password in the credentials file; address: Bella's address;
// ownerAddresses: the owner's own addresses; user: the login of both IMAP and SMTP; uidValidity,
// lastUid: the inbox cursor, set by the first login, null until then
export const mailboxesTable = sqliteTable("mailboxes", {
  id: text("id").primaryKey(),
  ownerKey: text("ownerKey").notNull().unique(),
  address: text("address").notNull(),
  ownerAddresses: text("ownerAddresses", { mode: "json" }).$type<string[]>().notNull(),
  imapHost: text("imapHost").notNull(),
  imapPort: integer("imapPort").notNull(),
  smtpHost: text("smtpHost").notNull(),
  smtpPort: integer("smtpPort").notNull(),
  user: text("user").notNull(),
  status: text("status").$type<EMailboxStatus>().notNull(),
  uidValidity: integer("uidValidity"),
  lastUid: integer("lastUid"),
  createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updatedAt", { mode: "timestamp_ms" }).notNull(),
});

// Bella's address book for sending mail, separate from contacts (which point at BellaClaw users).
// address: lowercase, unique per owner; name: the owner's name for that person
export const emailContactsTable = sqliteTable(
  "email_contacts",
  {
    id: text("id").primaryKey(),
    ownerKey: text("ownerKey").notNull(),
    name: text("name").notNull(),
    address: text("address").notNull(),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updatedAt", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [uniqueIndex("email_contacts_owner_address_unique").on(table.ownerKey, table.address)],
);

// a tool call of a research run, as the agent harness reports it. startedAt: epoch ms; durationMs:
// once it ended; result: once it ended, a short line of what it found, such as "8 results"
export type TResearchStep = {
  stepId: string;
  tool: string;
  label: string;
  detail: string;
  result: TOption<string>;
  state: "started" | "completed" | "failed";
  startedAt: number;
  durationMs: TOption<number>;
};

// the background research runs of a chat, at most one running per conversation. task: what the
// run was asked to find out about its topic; steps: its tool calls in start order; endedAt: when it
// left running
export const researchRunsTable = sqliteTable(
  "research_runs",
  {
    id: text("id").primaryKey(),
    ownerKey: text("ownerKey").notNull(),
    conversationKey: text("conversationKey").notNull(),
    topic: text("topic").notNull(),
    task: text("task").notNull(),
    state: text("state").$type<EResearchState>().notNull(),
    steps: text("steps", { mode: "json" }).$type<TResearchStep[]>().notNull().default(sql`'[]'`),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
    endedAt: integer("endedAt", { mode: "timestamp_ms" }),
  },
  (table) => [index("research_runs_conversation_idx").on(table.conversationKey, table.state)],
);

// the latest update the app's Update button started, one row (id 1) for the whole server: its run,
// and its latest step as the updater reported it (state, outcome, text); updatedAt: that step's time
export const serverUpdateTable = sqliteTable("server_update", {
  id: integer("id").primaryKey(),
  runId: text("runId").notNull(),
  state: text("state").$type<TCommandState>().notNull(),
  outcome: text("outcome").notNull(),
  text: text("text").notNull(),
  updatedAt: integer("updatedAt", { mode: "timestamp_ms" }).notNull(),
});

export const conversationSummariesTable = sqliteTable("conversation_summaries", {
  chatId: text("chatId").primaryKey(),
  summary: text("summary").notNull(),
  summarizedThroughId: integer("summarizedThroughId").notNull(),
  // the summarizedThroughId of the last compactions, oldest first
  compactionBoundaries: text("compactionBoundaries", { mode: "json" })
    .$type<number[]>()
    .notNull()
    .default(sql`'[]'`),
  createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
});

export const factsTable = sqliteTable(
  "facts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    chatId: text("chatId").notNull(),
    text: text("text").notNull(),
    essential: integer("essential", { mode: "boolean" }),
    embedding: f32Blob("embedding").notNull(),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
    supersededBy: integer("supersededBy"),
    forgottenAt: integer("forgottenAt", { mode: "timestamp_ms" }),
    sourceMessageId: integer("sourceMessageId").notNull(),
  },
  (table) => [
    index("facts_chat_live_idx").on(table.chatId, table.supersededBy),
    index("facts_source_message_idx").on(table.sourceMessageId),
  ],
);

export const factDistillationStateTable = sqliteTable("fact_distillation_state", {
  chatId: text("chatId").primaryKey(),
  lastProcessedMessageId: integer("lastProcessedMessageId").notNull(),
  updatedAt: integer("updatedAt", { mode: "timestamp_ms" }).notNull(),
});

export const cronEngineJobsTable = sqliteTable(
  "cron_engine_jobs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    scope: text("scope").notNull(),
    // the owner key of whoever created the job; equals scope for a person's own job
    createdBy: text("createdBy").notNull(),
    // the recipient's name for the sender when the job is someone else's; null for an own job
    createdByName: text("createdByName"),
    type: text("type").$type<ECronJobType>().notNull(),
    pattern: text("pattern"),
    contentKind: text("contentKind", {
      enum: ["text", "generated", "task", "automations"],
    }).notNull(),
    contentBody: text("contentBody").notNull(),
    contentFallback: text("contentFallback"),
    nextRunAt: integer("nextRunAt", { mode: "timestamp_ms" }).notNull(),
    lastRunAt: integer("lastRunAt", { mode: "timestamp_ms" }),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
    status: text("status").$type<ECronJobStatus>().notNull().default(sql`'active'`),
    finishedAt: integer("finishedAt", { mode: "timestamp_ms" }),
    finishedReason: text("finishedReason").$type<ECronFinishedReason>(),
    timezone: text("timezone"),
    automationIds: text("automationIds", { mode: "json" }).$type<number[]>(),
    // the agent's chat the job was set in, which it delivers to while the agent is listed; null
    // delivers to the owner's chat
    targetConversationKey: text("targetConversationKey"),
    // a one-time job with an interval stays active after it fires and fires again every interval
    // until it is cancelled; null fires once
    nagEveryMinutes: integer("nagEveryMinutes"),
    // a nagging reminder's short title, which the app shows on its card and its done receipt
    title: text("title"),
    // a nagging reminder's first fire; from it until the job stops the app shows it as due
    firstFiredAt: integer("firstFiredAt", { mode: "timestamp_ms" }),
    // the app hid a due reminder's card until its next fire, which clears it
    snoozed: integer("snoozed", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [
    uniqueIndex("cron_engine_jobs_name_scope_created_by_unique")
      .on(table.name, table.scope, table.createdBy)
      .where(sql`${table.status} = 'active'`),
  ],
);

export const automationsTable = sqliteTable(
  "automations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    scope: text("scope").notNull(),
    name: text("name").notNull(),
    instructions: text("instructions"),
    source: text("source").notNull(),
    config: text("config", { mode: "json" }).$type<unknown>().notNull(),
    allowedOrigins: text("allowedOrigins", { mode: "json" }).$type<string[]>().notNull(),
    outputCapBytes: integer("outputCapBytes").notNull().default(16384),
    state: text("state", { mode: "json" }).$type<unknown>(),
    status: text("status").$type<EAutomationStatus>().notNull().default(sql`'active'`),
    failureCount: integer("failureCount").notNull().default(0),
    lastError: text("lastError"),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updatedAt", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [uniqueIndex("automations_scope_name_unique").on(table.scope, table.name)],
);

export const automationDraftsTable = sqliteTable("automation_drafts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  scope: text("scope").notNull(),
  name: text("name").notNull(),
  instructions: text("instructions"),
  source: text("source").notNull(),
  config: text("config", { mode: "json" }).$type<unknown>().notNull(),
  allowedOrigins: text("allowedOrigins", { mode: "json" }).$type<string[]>().notNull(),
  outputCapBytes: integer("outputCapBytes").notNull(),
  createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
});

export const userConfigsTable = sqliteTable(
  "user_configs",
  {
    ownerKey: text("ownerKey").notNull(),
    key: text("key").notNull(),
    value: text("value").notNull(),
    createdAt: integer("createdAt").notNull(),
    updatedAt: integer("updatedAt").notNull(),
  },
  (table) => [primaryKey({ columns: [table.ownerKey, table.key] })],
);

export const calendarsTable = sqliteTable(
  "calendars",
  {
    userId: text("userId").notNull().default(""),
    calendarId: text("calendarId").notNull(),
    access: text("access").notNull(),
    addedAt: integer("addedAt").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.calendarId] }),
    check("calendars_access_check", sql`${table.access} in ('read', 'write')`),
    uniqueIndex("calendars_single_write_unique")
      .on(table.userId)
      .where(sql`${table.access} = 'write'`),
  ],
);

export const messageAuthorizationsTable = sqliteTable(
  "message_authorizations",
  {
    chatId: text("chatId").primaryKey(),
    status: text("status").notNull(),
    failedAttempts: integer("failedAttempts").notNull().default(0),
  },
  (table) => [
    check(
      "message_authorizations_status_check",
      sql`${table.status} in ('pending', 'authorized', 'locked')`,
    ),
    check(
      "message_authorizations_failed_attempts_check",
      sql`${table.failedAttempts} between 0 and 3`,
    ),
  ],
);

// an address (channel and address) linked to an account; the account id is opaque
export const identityLinksTable = sqliteTable(
  "identity_links",
  {
    channel: text("channel").notNull(),
    address: text("address").notNull(),
    accountId: text("accountId").notNull(),
    state: text("state").notNull(),
    linkedAt: integer("linkedAt", { mode: "timestamp_ms" }).notNull(),
    // the owners that have moved the address's rows to the account
    movedOwners: text("movedOwners", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
  },
  (table) => [
    primaryKey({ columns: [table.channel, table.address] }),
    check("identity_links_state_check", sql`${table.state} in ('migrating', 'active')`),
  ],
);

export const eventsTable = sqliteTable(
  "events",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    id: text("id").notNull(),
    type: text("type").$type<EEventType>().notNull(),
    kind: text("kind", { enum: ["event", "command"] }).notNull(),
    source: text("source").notNull(),
    key: text("key").notNull(),
    turnId: text("turnId").notNull(),
    chatId: text("chatId"),
    platform: text("platform"),
    causationId: text("causationId"),
    dedupeKey: text("dedupeKey"),
    // NULL after scrubbing
    payload: text("payload", { mode: "json" }).$type<unknown>(),
    occurredAt: integer("occurredAt", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    uniqueIndex("events_id_unique").on(table.id),
    // SQLite treats NULLs as distinct, so events without a key never collide
    uniqueIndex("events_dedupe_key_unique").on(table.dedupeKey),
    index("events_causation_idx").on(table.causationId),
    index("events_turn_idx").on(table.turnId, table.seq),
  ],
);

export const eventDeliveriesTable = sqliteTable(
  "event_deliveries",
  {
    eventSeq: integer("eventSeq").notNull(),
    consumer: text("consumer").notNull(),
    status: text("status", { enum: ["pending", "done", "dead"] })
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("lastError"),
    updatedAt: integer("updatedAt", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.eventSeq, table.consumer] }),
    index("event_deliveries_pending_idx").on(table.status, table.eventSeq),
  ],
);

export type TInsertMemory = typeof memoriesTable.$inferInsert;
export type TSelectMemory = typeof memoriesTable.$inferSelect;

export type TInsertCronJob = typeof cronEngineJobsTable.$inferInsert;
export type TSelectCronJob = typeof cronEngineJobsTable.$inferSelect;

export type TInsertUserConfig = typeof userConfigsTable.$inferInsert;
export type TSelectUserConfig = typeof userConfigsTable.$inferSelect;

export type TInsertCalendar = typeof calendarsTable.$inferInsert;
export type TSelectCalendar = typeof calendarsTable.$inferSelect;

export type TSelectEvent = typeof eventsTable.$inferSelect;
export type TSelectEventDelivery = typeof eventDeliveriesTable.$inferSelect;

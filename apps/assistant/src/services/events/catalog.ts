import type { TBehaviorTraceContext } from "@bellaclaw/behavior-logs";
import {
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
} from "@bellaclaw/database";
import {
  SCommandRun,
  SCommandState,
  SListOperations,
  SListSnapshot,
  type TOption,
} from "@bellaclaw/shared";
import { z } from "zod";
import { SThinkingLevel } from "../ai/model-preferences";
import { EAiProvider } from "../ai/types";
import { EAuthorizationDecision, SAuthorizationState } from "../authorization/schema";
import { EAutomationRunMode, EAutomationRunOutcome } from "../automation/runner";
import { EIdentityLinkOwner } from "../identity/schema";
import { EMessagePlatform, SAttachmentRef } from "../messaging/types";
import { EConfigKey } from "../settings/schema";

export enum EEventKind {
  Event = "event",
  Command = "command",
}

export enum ERejectionCode {
  Invalid = "invalid",
  Failed = "failed",
}

// text: shown to people, as it was sent; modelText: what the model replays; researchRunId: the
// research run whose answer it is
const STranscript = z
  .object({
    text: z.string(),
    modelText: z.string(),
    notice: z.string(),
    researchRunId: z.string().optional(),
  })
  .strict();

export type TDeliveryTranscript = z.infer<typeof STranscript>;

// a message shown in history and never replayed to the model; request: the command it answers,
// stored before it; command: the command run it belongs to
const SDisplay = z
  .object({
    text: z.string(),
    request: z
      .object({
        text: z.string(),
        receivedAt: z.number().int(),
        clientMessageId: z.string().optional(),
      })
      .strict()
      .optional(),
    command: SCommandRun.optional(),
  })
  .strict();

export type TDisplay = z.infer<typeof SDisplay>;

// a message's conversation, its owner, and the channel and address it came from and its reply
// goes to. Only channel drivers and Outbound read the address
const SMessageAddress = {
  conversationKey: z.string(),
  ownerKey: z.string(),
  channel: z.enum(EMessagePlatform),
  replyAddress: z.string(),
};

// kind: the conversation's kind, set by Authorization; a plain chat runs the plain agent and has
// no memory
const SMessageOrigin = {
  ...SMessageAddress,
  kind: z.enum(EConversationKind),
};

export type TMessageOrigin = z.infer<z.ZodObject<typeof SMessageOrigin>>;

// a provider, one of its models and an effort the model supports: a plain chat's message carries
// it for that turn only, an agent stores it
export const SModelChoice = z
  .object({ provider: z.enum(EAiProvider), model: z.string().min(1), effort: SThinkingLevel })
  .strict();

export type TModelChoice = z.infer<typeof SModelChoice>;

const SInboundContent = {
  content: z.string(),
  attachments: z.array(SAttachmentRef),
  receivedAt: z.number().int(),
  // the id the sending client gave the message, stored on its transcript row
  clientMessageId: z.string().optional(),
  // a plain chat's message only: the model its turn runs on instead of the owner's settings
  model: SModelChoice.optional(),
};

const SMessageReceived = z.object({ ...SMessageAddress, ...SInboundContent }).strict();

const SInboundMessage = z.object({ ...SMessageOrigin, ...SInboundContent }).strict();

const SMessageRejected = z
  .object({
    chatId: z.string(),
    decision: z.enum([EAuthorizationDecision.FailedAttempt, EAuthorizationDecision.Locked]),
    failedAttempts: z.number().int(),
  })
  .strict();

const STurnStarted = z.object({ ...SMessageOrigin, userMessageId: z.number().int() }).strict();

const STurnCompleted = z.object({ ...SMessageOrigin, userMessageId: z.number().int() }).strict();

const STurnFailed = z
  .object({ ...SMessageOrigin, reason: z.enum(["interrupted", "no_final_response", "error"]) })
  .strict();

// transcript and display: what Conversation stores once the reply is sent. A reply with neither
// is stored already, as a turn's. A confidential reply carries a secret or a one-time link and is
// marked confidential: its text is never stored, and a command's has a display, the redacted card
const SReplyReady = z
  .object({
    ...SMessageOrigin,
    text: z.string(),
    transcript: STranscript.optional(),
    display: SDisplay.optional(),
    confidential: z.literal(true).optional(),
  })
  .strict();

// command: the command run the notice belongs to
const SNoticeReady = z
  .object({ chatId: z.string(), text: z.string(), command: SCommandRun.optional() })
  .strict();

const SDeliveryReady = z
  .object({ chatId: z.string(), text: z.string(), transcript: STranscript })
  .strict();

// channel: where the message went, stored on its transcript rows
const SMessageSent = z
  .object({
    chatId: z.string(),
    channel: z.enum(EMessagePlatform),
    sourceType: z.string(),
    chars: z.number().int(),
    sentAt: z.number().int(),
    transcript: STranscript.optional(),
    display: SDisplay.optional(),
  })
  .strict();

const SJobContent = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), text: z.string() }).strict(),
  z.object({ kind: z.literal("generated"), promptData: z.string(), fallback: z.string() }).strict(),
  z.object({ kind: z.literal("task"), prompt: z.string(), fallback: z.string() }).strict(),
  z.object({ kind: z.literal("automations") }).strict(),
]);

const SCronFired = z
  .object({
    jobId: z.number().int(),
    name: z.string(),
    scope: z.string(),
    jobType: z.enum(ECronJobType),
    pattern: z.string().optional(),
    content: SJobContent,
    automationIds: z.array(z.number().int()),
    nextRunAt: z.number().int(),
    timezone: z.string().optional(),
    createdByName: z.string().optional(),
    targetConversationKey: z.string().optional(),
    nagEveryMinutes: z.number().int().positive().optional(),
  })
  .strict();

export type TCronFiredPayload = z.infer<typeof SCronFired>;

const SCronTaskStarted = z.object({ jobId: z.number().int() }).strict();

// a cron job with dates as epoch ms
const SCronJobRecord = z
  .object({
    id: z.number().int(),
    name: z.string(),
    scope: z.string(),
    createdBy: z.string(),
    createdByName: z.string().optional(),
    type: z.enum(ECronJobType),
    pattern: z.string().optional(),
    content: SJobContent,
    automationIds: z.array(z.number().int()),
    nextRunAt: z.number().int(),
    lastRunAt: z.number().int().optional(),
    createdAt: z.number().int(),
    status: z.enum(ECronJobStatus),
    finishedAt: z.number().int().optional(),
    finishedReason: z.enum(ECronFinishedReason).optional(),
    timezone: z.string().optional(),
    targetConversationKey: z.string().optional(),
    nagEveryMinutes: z.number().int().positive().optional(),
    title: z.string().optional(),
    firstFiredAt: z.number().int().optional(),
    snoozed: z.boolean(),
  })
  .strict();

export type TCronJobRecord = z.infer<typeof SCronJobRecord>;

const SCronJobFields = {
  name: z.string(),
  scope: z.string(),
  createdBy: z.string(),
  createdByName: z.string().optional(),
  content: SJobContent,
  automationIds: z.array(z.number().int()),
  overwrite: z.boolean().optional(),
  timezone: z.string().optional(),
  targetConversationKey: z.string().optional(),
};

const SCronJobScheduleRequested = z.union([
  z.object({ ...SCronJobFields, pattern: z.string() }).strict(),
  z
    .object({
      ...SCronJobFields,
      fireAt: z.number().int(),
      nagEveryMinutes: z.number().int().positive().optional(),
      title: z.string().optional(),
    })
    .strict(),
]);

const SCronJobChanged = z.object({ job: SCronJobRecord }).strict();

// done: the user did a nagging reminder's action, so it completes with a receipt instead of
// being cancelled
const SCronJobCancelRequested = z
  .object({
    name: z.string(),
    scope: z.string(),
    createdBy: z.string(),
    done: z.boolean().optional(),
  })
  .strict();

// hides a due nagging reminder's card in the app until its next fire
const SCronJobSnoozeRequested = z.object({ id: z.number().int(), scope: z.string() }).strict();

const SCronAutomationDetached = z
  .object({
    automationId: z.number().int(),
    updatedJobs: z.array(z.string()),
    cancelledJobs: z.array(z.string()),
  })
  .strict();

const SAutomationDeleteRequested = z.object({ scope: z.string(), name: z.string() }).strict();

const SAutomationDeleted = z
  .object({ scope: z.string(), automationId: z.number().int(), name: z.string() })
  .strict();

const SAutomationRunReport = z
  .object({
    name: z.string(),
    instructions: z.string().optional(),
    outcome: z.enum(EAutomationRunOutcome),
    text: z.string().optional(),
    data: z.unknown(),
    error: z.string().optional(),
    fetches: z.array(
      z
        .object({
          url: z.string(),
          status: z.number().int().optional(),
          bytes: z.number().int(),
          error: z.string().optional(),
        })
        .strict(),
    ),
    logs: z.array(z.string()),
    durationMs: z.number(),
    /** True only when this run's failure paused the automation. */
    paused: z.boolean(),
  })
  .strict();

export type TAutomationRunReport = z.infer<typeof SAutomationRunReport>;

const SAutomationRunRequested = z
  .object({
    scope: z.string(),
    automationId: z.number().int(),
    mode: z.enum([EAutomationRunMode.Manual, EAutomationRunMode.Cron]),
    timezone: z.string(),
  })
  .strict();

const SAutomationRunCompleted = z.object({ report: SAutomationRunReport }).strict();

const SAutomationPreviewRequested = z
  .object({
    scope: z.string(),
    name: z.string(),
    instructions: z.string().optional(),
    source: z.string(),
    config: z.record(z.string(), z.unknown()),
    allowedOrigins: z.array(z.string()),
    outputCapBytes: z.number().int().optional(),
    timezone: z.string(),
  })
  .strict();

// previewId: only a successful preview leaves a draft that can be saved
const SAutomationPreviewed = z
  .object({
    previewId: z.number().int().optional(),
    name: z.string(),
    allowedOrigins: z.array(z.string()),
    config: z.unknown(),
    outputCapBytes: z.number().int(),
    report: SAutomationRunReport,
  })
  .strict();

const SAutomationSaveRequested = z
  .object({ scope: z.string(), previewId: z.number().int() })
  .strict();

// the saved-automation fields the agents may see, without the script source
const SAutomationSummary = z
  .object({
    name: z.string(),
    status: z.enum(EAutomationStatus),
    failureCount: z.number().int(),
    lastError: z.string().optional(),
    allowedOrigins: z.array(z.string()),
    instructions: z.string().optional(),
    outputCapBytes: z.number().int(),
  })
  .strict();

const SAutomationChanged = z.object({ automation: SAutomationSummary }).strict();

const SAutomationStatusSetRequested = z
  .object({ scope: z.string(), name: z.string(), status: z.enum(EAutomationStatus) })
  .strict();

const SMcpAuthConnected = z.object({ chatId: z.string(), profileId: z.string() }).strict();

const SAiAuthLoginNeeded = z.object({ problems: z.array(z.string()) }).strict();

const SAiAuthLoginCompleted = z
  .object({ chatId: z.string(), providerId: z.string(), selected: z.boolean() })
  .strict();

const SAiAuthLoginFailed = z
  .object({ chatId: z.string(), providerId: z.string(), error: z.string() })
  .strict();

const SMcpAuthProfile = z.object({ chatId: z.string(), profileId: z.string() }).strict();

const SMcpAuthLinkCreated = z
  .object({ chatId: z.string(), profileId: z.string(), url: z.string() })
  .strict();

const SMcpAuthDisconnected = z
  .object({ chatId: z.string(), profileId: z.string(), disconnected: z.boolean() })
  .strict();

const SMcpAuthTokenSaveRequested = z
  .object({ chatId: z.string(), profileId: z.string(), token: z.string() })
  .strict();

const SAiAuthLoginRequested = z
  .object({ chatId: z.string(), providerId: z.enum(EAiProvider) })
  .strict();

const SAiAuthLoginStarted = z
  .object({ chatId: z.string(), providerId: z.string(), instructions: z.string() })
  .strict();

const SAiAuthLogoutRequested = z.object({ providerId: z.enum(EAiProvider) }).strict();

const SAiAuthDiagnoseRequested = z.object({ chatId: z.string(), providerId: z.string() }).strict();

// problem: the reply for the failed turn, when the provider needs a new login
const SAiAuthDiagnosed = z.object({ problem: z.string().optional() }).strict();

// the conversation is the event key; ownerKey: whose settings and facts the drain uses
const SMemoryFactsRefreshRequested = z.object({ ownerKey: z.string() }).strict();

const SMemoryFactsRefreshed = z.object({}).strict();

// chatId: the owner the fact is stored under; conversationKey: the transcript holding its source
const SMemoryFactRememberRequested = z
  .object({
    chatId: z.string(),
    conversationKey: z.string(),
    text: z.string(),
    sourceMessage: z.string(),
    essential: z.boolean(),
    supersedesFactIds: z.array(z.number().int()),
  })
  .strict();

const SMemoryFactRemembered = z.object({ chatId: z.string(), factId: z.number().int() }).strict();

const SMemoryFacts = z.object({ chatId: z.string(), factIds: z.array(z.number().int()) }).strict();

const SSettingsUpdateRequested = z
  .object({
    ownerKey: z.string(),
    updates: z.array(z.object({ key: z.enum(EConfigKey), value: z.string() }).strict()),
  })
  .strict();

const SSettingsChanged = z
  .object({ ownerKey: z.string(), record: z.record(z.enum(EConfigKey), z.string()) })
  .strict();

const SCalendarAccess = z.enum(["read", "write"]);

const SCalendarSourceAddRequested = z
  .object({ chatId: z.string(), calendarId: z.string(), access: SCalendarAccess })
  .strict();

const SCalendarSourceAdded = z
  .object({
    chatId: z.string(),
    calendarId: z.string(),
    access: SCalendarAccess,
    summary: z.string().optional(),
  })
  .strict();

const SCalendarSource = z.object({ chatId: z.string(), calendarId: z.string() }).strict();

const SCalendarTransparency = z.enum(["opaque", "transparent"]);

const SCalendarEventCreateRequested = z
  .object({
    chatId: z.string(),
    summary: z.string(),
    description: z.string().optional(),
    location: z.string().optional(),
    start: z.string(),
    end: z.string().optional(),
    timezone: z.string(),
    transparency: SCalendarTransparency.optional(),
    recurrence: z.array(z.string()).optional(),
  })
  .strict();

const SCalendarRecurrenceScope = z.enum(["occurrence", "following", "series"]);

const SCalendarEventUpdateRequested = z
  .object({
    chatId: z.string(),
    eventId: z.string(),
    scope: SCalendarRecurrenceScope,
    patch: z
      .object({
        summary: z.string().optional(),
        description: z.string().optional(),
        location: z.string().optional(),
        start: z.string().optional(),
        end: z.string().optional(),
        timezone: z.string().optional(),
        transparency: SCalendarTransparency.optional(),
        recurrence: z.array(z.string()).optional(),
      })
      .strict(),
  })
  .strict();

const SCalendarEventTarget = z
  .object({ chatId: z.string(), eventId: z.string(), scope: SCalendarRecurrenceScope })
  .strict();

// event: the mapped calendar event the tool returns
const SCalendarEventChanged = z
  .object({ chatId: z.string(), event: z.record(z.string(), z.unknown()) })
  .strict();

const SConversationMessageDeleteRequested = z
  .object({ chatId: z.string(), messageId: z.number().int() })
  .strict();

// messageIds: every removed row, the message and the tool rows that went with it
const SConversationMessageDeleted = z
  .object({ chatId: z.string(), messageIds: z.array(z.number().int()) })
  .strict();

const SIdentityLinkRequested = z
  .object({
    accountId: z.string().min(1),
    channel: z.enum(EMessagePlatform),
    address: z.string().min(1),
  })
  .strict();

// an address linked to an account. chatKey: the address's own chat, its conversation and owner
// key before the link; conversationKey and ownerKey: the account's Bella conversation and owner
const SIdentityLinkKeys = {
  accountId: z.string(),
  channel: z.enum(EMessagePlatform),
  address: z.string(),
  chatKey: z.string(),
  conversationKey: z.string(),
  ownerKey: z.string(),
};

const SIdentityLinkStarted = z.object(SIdentityLinkKeys).strict();

// owner: the service that settled, or moved its rows
const SIdentityLinkProgress = z
  .object({ ...SIdentityLinkKeys, owner: z.enum(EIdentityLinkOwner) })
  .strict();

const SIdentityLinked = z.object({ ...SIdentityLinkKeys, linkedAt: z.number().int() }).strict();

export type TIdentityLinkKeys = z.infer<typeof SIdentityLinkStarted>;

// the summary of a linked address's chat fused with its account's Bella conversation's, before
// the chat's rows move there; summarizedThroughId: the fused summary's mark, summaryTimestamp:
// epoch ms
const SConversationSummariesFused = z
  .object({
    chatKey: z.string(),
    conversationKey: z.string(),
    summary: z.string().min(1),
    summarizedThroughId: z.number().int(),
    summaryTimestamp: z.number().int(),
  })
  .strict();

export type TFusedSummary = z.infer<typeof SConversationSummariesFused>;

// a conversation's transcript changed: rows appended, deleted or merged in; ownerKey: the
// conversation's owner in the registry; revision: the conversation's new revision, committed with
// the change; rewriteRevision: the revision of its latest change that was not an append, so a
// client synced at or above it fetches by cursor and one below it reloads; messageId: the
// assistant row a reply, delivery or notice appended, the one the app is notified of
const SConversationChanged = z
  .object({
    conversationKey: z.string(),
    ownerKey: z.string(),
    revision: z.number().int(),
    rewriteRevision: z.number().int(),
    messageId: z.number().int().optional(),
  })
  .strict();

// a plain chat for the owner, an account's owner key; Conversation builds its key
const SConversationCreateRequested = z.object({ ownerKey: z.string() }).strict();

// createdAt: epoch ms
const SConversationCreated = z
  .object({
    conversationKey: z.string(),
    ownerKey: z.string(),
    kind: z.enum(EConversationKind),
    createdAt: z.number().int(),
  })
  .strict();

// a plain chat or an agent of the owner, with its transcript, summary and registry entry
const SConversationDeleteRequested = z
  .object({ conversationKey: z.string(), ownerKey: z.string() })
  .strict();

const SConversationDeleted = z
  .object({ conversationKey: z.string(), ownerKey: z.string() })
  .strict();

// a dedicated agent of the owner, an account's owner key; Conversation builds its key and answers
// conversation.created. name and instructions: not blank; description: one line of what the agent
// is for; model: when none is given, the owner's Main model, with Main's effort for it, else Medium
// when the model lists it, else its first
const SAgentCreateRequested = z
  .object({
    ownerKey: z.string(),
    name: z.string().trim().min(1),
    icon: z.enum(EAgentIcon),
    instructions: z.string().trim().min(1),
    description: z
      .string()
      .trim()
      .min(1)
      .regex(/^[^\r\n]*$/),
    model: SModelChoice.optional(),
  })
  .strict();

// the given settings of an agent of the owner; those left out stay
const SAgentUpdateRequested = z
  .object({
    conversationKey: z.string(),
    ownerKey: z.string(),
    name: z.string().trim().min(1).optional(),
    icon: z.enum(EAgentIcon).optional(),
    instructions: z.string().trim().min(1).optional(),
    description: z
      .string()
      .trim()
      .min(1)
      .regex(/^[^\r\n]*$/)
      .optional(),
    model: SModelChoice.optional(),
  })
  .strict();

const SAgentUpdated = z.object({ conversationKey: z.string(), ownerKey: z.string() }).strict();

// the device of an app session of the account, by the id the edge made for the session; the token
// or endpoint and the keys replace any it had. Its kind is which it carries: fcmToken, the Android
// app's FCM registration token, or endpoint, a browser's Web Push endpoint. publicKey and
// authSecret: base64url (RFC 8291)
const SAppDeviceRegisterRequested = z.union([
  z
    .object({
      deviceId: z.string(),
      accountId: z.string(),
      fcmToken: z.string(),
      publicKey: z.string(),
      authSecret: z.string(),
    })
    .strict(),
  z
    .object({
      deviceId: z.string(),
      accountId: z.string(),
      endpoint: z.string(),
      publicKey: z.string(),
      authSecret: z.string(),
    })
    .strict(),
]);

// registeredAt: epoch ms
const SAppDeviceRegistered = z
  .object({ deviceId: z.string(), accountId: z.string(), registeredAt: z.number().int() })
  .strict();

// a device the account holds; another account's device is left alone
const SAppDevice = z.object({ deviceId: z.string(), accountId: z.string() }).strict();

// the owner's list changes, applied in order, all or none
const SListsUpdateRequested = z
  .object({ ownerKey: z.string(), operations: SListOperations })
  .strict();

// lists: the lists the command changed, after the change, without the deleted ones
const SListsChanged = z
  .object({
    ownerKey: z.string(),
    lists: z.array(SListSnapshot),
    deletedListIds: z.array(z.string()),
  })
  .strict();

// the first change that left a list with items, every one done; total: its items; finishedAt:
// epoch ms
const SListFinished = z
  .object({
    ownerKey: z.string(),
    listId: z.string(),
    name: z.string(),
    total: z.number().int(),
    finishedAt: z.number().int(),
  })
  .strict();

// a connector the assistant adds for the owner, pending until the user approves; id and url are
// checked by Connectors, which rejects a bad one as invalid
const SConnectorAddRequested = z
  .object({
    ownerKey: z.string(),
    id: z.string(),
    kind: z.enum(EConnectorKind),
    url: z.string(),
    description: z.string(),
    plainChats: z.boolean(),
  })
  .strict();

// the owner's stored connector's changeable fields, in any status
const SConnectorUpdateRequested = z
  .object({
    ownerKey: z.string(),
    id: z.string(),
    description: z.string().optional(),
    plainChats: z.boolean().optional(),
  })
  .strict();

// removes the owner's stored connector: a pending add at once, an active one once the user approves
const SConnectorRemoveRequested = z.object({ ownerKey: z.string(), id: z.string() }).strict();

// the user's decision on the owner's pending add or removal; code: the approval code the user sent,
// for an approve
const SConnectorResolveRequested = z
  .object({
    ownerKey: z.string(),
    id: z.string(),
    decision: z.enum(["approve", "reject"]),
    code: z.string().optional(),
  })
  .strict();

// a stored connector after a change; approvalCode: the code of its pending add or removal, empty
// while active; dates as epoch ms
const SConnectorState = z
  .object({
    kind: z.enum(EConnectorKind),
    url: z.string(),
    description: z.string(),
    plainChats: z.boolean(),
    status: z.enum(EConnectorStatus),
    approvalCode: z.string(),
    createdAt: z.number().int(),
    updatedAt: z.number().int(),
  })
  .strict();

// connector: the owner's stored connector after the command, null when its row is gone
const SConnectorsChanged = z
  .object({ ownerKey: z.string(), connectorId: z.string(), connector: SConnectorState.nullable() })
  .strict();

// a contact's name, or the name a link code is for: not blank
const SContactName = z.string().regex(/\S/);

// a one-time link code for the owner; name: the owner's name for the person the code is for
const SContactCodeCreateRequested = z.object({ ownerKey: z.string(), name: SContactName }).strict();

// expiresAt: epoch ms
const SContactCodeCreated = z
  .object({ ownerKey: z.string(), code: z.string(), expiresAt: z.number().int() })
  .strict();

// redeems a code another owner generated; name: the redeemer's name for that owner
const SContactLinkRequested = z
  .object({ ownerKey: z.string(), code: z.string(), name: SContactName })
  .strict();

// the owner's contact's new name and aliases; an omitted field stays
const SContactUpdateRequested = z
  .object({
    ownerKey: z.string(),
    contactId: z.string(),
    name: SContactName.optional(),
    aliases: z.array(z.string()).optional(),
  })
  .strict();

// a contact of the owner after the change; dates as epoch ms
const SContactsChanged = z
  .object({
    ownerKey: z.string(),
    contact: z
      .object({
        id: z.string(),
        targetOwnerKey: z.string(),
        name: z.string(),
        aliases: z.array(z.string()),
        knownAs: z.string(),
        createdAt: z.number().int(),
        updatedAt: z.number().int(),
      })
      .strict(),
  })
  .strict();

// Bella's mailbox for the owner: her address, the owner's own addresses, and where she logs in;
// user: the login of both IMAP and SMTP
const SMailboxSettings = {
  address: z.email(),
  ownerAddresses: z.array(z.email()),
  imapHost: z.string().min(1),
  imapPort: z.int().min(1).max(65_535),
  smtpHost: z.string().min(1),
  smtpPort: z.int().min(1).max(65_535),
  user: z.string().min(1),
};

const SEmailMailboxSetRequested = z.object({ ownerKey: z.string(), ...SMailboxSettings }).strict();

// the password of the owner's mailbox, saved only once it logs in over IMAP and SMTP
const SEmailAuthSaveRequested = z.object({ ownerKey: z.string(), password: z.string() }).strict();

// the owner's mailbox after a change, without its password or cursor
const SEmailMailboxChanged = z
  .object({
    ownerKey: z.string(),
    mailbox: z
      .object({
        id: z.string(),
        ...SMailboxSettings,
        status: z.enum(EMailboxStatus),
      })
      .strict(),
  })
  .strict();

// an address of a mail; name: its display name, when it has one
const SMailAddress = z.object({ name: z.string().optional(), address: z.string().min(1) }).strict();

// a mail for Bella to send from the owner's mailbox, sent once; text: the plain-text body, before
// the AI footer; inReplyTo and references: the Message-IDs a reply threads under
const SEmailSendRequested = z
  .object({
    ownerKey: z.string(),
    to: z.array(SMailAddress).min(1),
    cc: z.array(SMailAddress),
    subject: z.string(),
    text: z.string(),
    inReplyTo: z.string().optional(),
    references: z.array(z.string()),
  })
  .strict();

// the SMTP server accepted the mail; recipients: the addresses of to and cc; refused: those of
// them the server refused while it took the mail for the others
const SEmailSent = z
  .object({
    ownerKey: z.string(),
    messageId: z.string(),
    recipients: z.array(z.string()),
    refused: z.array(z.string()),
  })
  .strict();

// save a person in the owner's address book for mail (a known address takes the new name), or
// delete one by address
const SEmailContactUpdateRequested = z.discriminatedUnion("op", [
  z
    .object({
      ownerKey: z.string(),
      op: z.literal("save"),
      name: z.string().trim().min(1),
      address: z.email(),
    })
    .strict(),
  z.object({ ownerKey: z.string(), op: z.literal("delete"), address: z.email() }).strict(),
]);

// the owner's whole address book for mail after a change, by name
const SEmailContactsChanged = z
  .object({
    ownerKey: z.string(),
    contacts: z.array(z.object({ name: z.string(), address: z.string() }).strict()),
  })
  .strict();

// a mail of the owner's to Bella, which she takes as a task: where it is, never what it says
const SEmailTaskReceived = z
  .object({
    mailboxId: z.string(),
    folder: z.string(),
    uidValidity: z.number().int(),
    uid: z.number().int(),
  })
  .strict();

// the checkpoint saved before a mail's task run, so a redelivered task never runs twice
const SEmailTaskStarted = z.object({ mailboxId: z.string(), uid: z.number().int() }).strict();

// a background research run for the chat; topic: what it is about, in a few words; task: what to
// find out
const SResearchStartRequested = z
  .object({
    ownerKey: z.string(),
    conversationKey: z.string(),
    topic: z.string(),
    task: z.string(),
  })
  .strict();

// the run's row is saved as running; on the run's own lane (research|<runId>)
const SResearchStarted = z
  .object({
    runId: z.string(),
    ownerKey: z.string(),
    conversationKey: z.string(),
    topic: z.string(),
    task: z.string(),
  })
  .strict();

// checkpoint: the agent run of research.started began
const SResearchRunStarted = z.object({ runId: z.string() }).strict();

// cancels the chat's running research run. notice: the cancel also posts a notice to the chat,
// for a requester that does not answer in it (the app's research pill)
const SResearchCancelRequested = z
  .object({ ownerKey: z.string(), conversationKey: z.string(), notice: z.boolean() })
  .strict();

// the run's row changed: its state or its steps
const SResearchChanged = z
  .object({ ownerKey: z.string(), conversationKey: z.string(), runId: z.string() })
  .strict();

// the app's Update button: starts an update of the server, unless the button's last run is still
// running
const SServerUpdateRequested = z.object({}).strict();

// a status line of the button's run, as the updater reported it
const SServerUpdateStepped = z
  .object({ runId: z.string(), text: z.string(), state: SCommandState, outcome: z.string() })
  .strict();

// the server's latest button run and its latest step; updatedAt: epoch ms
const SServerUpdateChanged = z
  .object({
    runId: z.string(),
    text: z.string(),
    state: SCommandState,
    outcome: z.string(),
    updatedAt: z.number().int(),
  })
  .strict();

// errorCode: the handler's stable code for an expected failure, such as job-not-found
const SCommandRejected = z
  .object({
    commandType: z.string(),
    code: z.enum(ERejectionCode),
    message: z.string(),
    errorCode: z.string().optional(),
  })
  .strict();

const SEventDeadLettered = z
  .object({
    eventId: z.string(),
    eventType: z.string(),
    consumer: z.string(),
    attempts: z.number().int(),
    error: z.string(),
  })
  .strict();

const SAppStarted = z.object({}).strict();

const STestNoted = z.object({ text: z.string(), count: z.number().int() }).strict();
const STestSecret = z.object({ secret: z.string() }).strict();
const STestRequested = z.object({ text: z.string() }).strict();

export type TEventPayloads = {
  [EEventType.MessageReceived]: z.infer<typeof SMessageReceived>;
  [EEventType.MessageAuthorized]: z.infer<typeof SInboundMessage>;
  [EEventType.MessageRejected]: z.infer<typeof SMessageRejected>;
  [EEventType.AuthorizationChanged]: z.infer<typeof SAuthorizationState>;
  [EEventType.TurnRequested]: z.infer<typeof SInboundMessage>;
  [EEventType.TurnStarted]: z.infer<typeof STurnStarted>;
  [EEventType.TurnCompleted]: z.infer<typeof STurnCompleted>;
  [EEventType.TurnFailed]: z.infer<typeof STurnFailed>;
  [EEventType.ReplyReady]: z.infer<typeof SReplyReady>;
  [EEventType.NoticeReady]: z.infer<typeof SNoticeReady>;
  [EEventType.DeliveryReady]: z.infer<typeof SDeliveryReady>;
  [EEventType.MessageSent]: z.infer<typeof SMessageSent>;
  [EEventType.CronFired]: TCronFiredPayload;
  [EEventType.CronTaskStarted]: z.infer<typeof SCronTaskStarted>;
  [EEventType.CronJobScheduleRequested]: z.infer<typeof SCronJobScheduleRequested>;
  [EEventType.CronJobScheduled]: z.infer<typeof SCronJobChanged>;
  [EEventType.CronJobCancelRequested]: z.infer<typeof SCronJobCancelRequested>;
  [EEventType.CronJobCancelled]: z.infer<typeof SCronJobChanged>;
  [EEventType.CronJobSnoozeRequested]: z.infer<typeof SCronJobSnoozeRequested>;
  [EEventType.CronJobSnoozed]: z.infer<typeof SCronJobChanged>;
  [EEventType.CronAutomationDetached]: z.infer<typeof SCronAutomationDetached>;
  [EEventType.AutomationDeleteRequested]: z.infer<typeof SAutomationDeleteRequested>;
  [EEventType.AutomationDeleted]: z.infer<typeof SAutomationDeleted>;
  [EEventType.AutomationRunRequested]: z.infer<typeof SAutomationRunRequested>;
  [EEventType.AutomationRunCompleted]: z.infer<typeof SAutomationRunCompleted>;
  [EEventType.AutomationPreviewRequested]: z.infer<typeof SAutomationPreviewRequested>;
  [EEventType.AutomationPreviewed]: z.infer<typeof SAutomationPreviewed>;
  [EEventType.AutomationSaveRequested]: z.infer<typeof SAutomationSaveRequested>;
  [EEventType.AutomationSaved]: z.infer<typeof SAutomationChanged>;
  [EEventType.AutomationStatusSetRequested]: z.infer<typeof SAutomationStatusSetRequested>;
  [EEventType.AutomationStatusChanged]: z.infer<typeof SAutomationChanged>;
  [EEventType.McpAuthConnected]: z.infer<typeof SMcpAuthConnected>;
  [EEventType.AiAuthLoginNeeded]: z.infer<typeof SAiAuthLoginNeeded>;
  [EEventType.AiAuthLoginCompleted]: z.infer<typeof SAiAuthLoginCompleted>;
  [EEventType.AiAuthLoginFailed]: z.infer<typeof SAiAuthLoginFailed>;
  [EEventType.McpAuthCredentialsChanged]: z.infer<typeof SMcpAuthProfile>;
  [EEventType.McpAuthConnectRequested]: z.infer<typeof SMcpAuthProfile>;
  [EEventType.McpAuthLinkCreated]: z.infer<typeof SMcpAuthLinkCreated>;
  [EEventType.McpAuthDisconnectRequested]: z.infer<typeof SMcpAuthProfile>;
  [EEventType.McpAuthDisconnected]: z.infer<typeof SMcpAuthDisconnected>;
  [EEventType.McpAuthTokenSaveRequested]: z.infer<typeof SMcpAuthTokenSaveRequested>;
  [EEventType.McpAuthTokenSaved]: z.infer<typeof SMcpAuthProfile>;
  [EEventType.AiAuthLoginRequested]: z.infer<typeof SAiAuthLoginRequested>;
  [EEventType.AiAuthLoginStarted]: z.infer<typeof SAiAuthLoginStarted>;
  [EEventType.AiAuthLogoutRequested]: z.infer<typeof SAiAuthLogoutRequested>;
  [EEventType.AiAuthLoggedOut]: z.infer<typeof SAiAuthLogoutRequested>;
  [EEventType.AiAuthDiagnoseRequested]: z.infer<typeof SAiAuthDiagnoseRequested>;
  [EEventType.AiAuthDiagnosed]: z.infer<typeof SAiAuthDiagnosed>;
  [EEventType.MemoryFactsRefreshRequested]: z.infer<typeof SMemoryFactsRefreshRequested>;
  [EEventType.MemoryFactsRefreshed]: z.infer<typeof SMemoryFactsRefreshed>;
  [EEventType.MemoryFactRememberRequested]: z.infer<typeof SMemoryFactRememberRequested>;
  [EEventType.MemoryFactRemembered]: z.infer<typeof SMemoryFactRemembered>;
  [EEventType.MemoryFactsForgetRequested]: z.infer<typeof SMemoryFacts>;
  [EEventType.MemoryFactsForgotten]: z.infer<typeof SMemoryFacts>;
  [EEventType.SettingsUpdateRequested]: z.infer<typeof SSettingsUpdateRequested>;
  [EEventType.SettingsChanged]: z.infer<typeof SSettingsChanged>;
  [EEventType.CalendarSourceAddRequested]: z.infer<typeof SCalendarSourceAddRequested>;
  [EEventType.CalendarSourceAdded]: z.infer<typeof SCalendarSourceAdded>;
  [EEventType.CalendarSourceRemoveRequested]: z.infer<typeof SCalendarSource>;
  [EEventType.CalendarSourceRemoved]: z.infer<typeof SCalendarSource>;
  [EEventType.CalendarEventCreateRequested]: z.infer<typeof SCalendarEventCreateRequested>;
  [EEventType.CalendarEventCreated]: z.infer<typeof SCalendarEventChanged>;
  [EEventType.CalendarEventUpdateRequested]: z.infer<typeof SCalendarEventUpdateRequested>;
  [EEventType.CalendarEventUpdated]: z.infer<typeof SCalendarEventChanged>;
  [EEventType.CalendarEventDeleteRequested]: z.infer<typeof SCalendarEventTarget>;
  [EEventType.CalendarEventDeleted]: z.infer<typeof SCalendarEventTarget>;
  [EEventType.ConversationMessageDeleteRequested]: z.infer<
    typeof SConversationMessageDeleteRequested
  >;
  [EEventType.ConversationMessageDeleted]: z.infer<typeof SConversationMessageDeleted>;
  [EEventType.IdentityLinkRequested]: z.infer<typeof SIdentityLinkRequested>;
  [EEventType.IdentityLinkStarted]: TIdentityLinkKeys;
  [EEventType.IdentityLinkSettled]: z.infer<typeof SIdentityLinkProgress>;
  [EEventType.IdentityLinkQuiet]: TIdentityLinkKeys;
  [EEventType.IdentityLinkMoved]: z.infer<typeof SIdentityLinkProgress>;
  [EEventType.IdentityLinked]: z.infer<typeof SIdentityLinked>;
  [EEventType.AppDeviceRegisterRequested]: z.infer<typeof SAppDeviceRegisterRequested>;
  [EEventType.AppDeviceRegistered]: z.infer<typeof SAppDeviceRegistered>;
  [EEventType.AppDeviceUnregisterRequested]: z.infer<typeof SAppDevice>;
  [EEventType.AppDeviceUnregistered]: z.infer<typeof SAppDevice>;
  [EEventType.ConversationSummariesFused]: TFusedSummary;
  [EEventType.ConversationChanged]: z.infer<typeof SConversationChanged>;
  [EEventType.ConversationCreateRequested]: z.infer<typeof SConversationCreateRequested>;
  [EEventType.ConversationCreated]: z.infer<typeof SConversationCreated>;
  [EEventType.ConversationDeleteRequested]: z.infer<typeof SConversationDeleteRequested>;
  [EEventType.ConversationDeleted]: z.infer<typeof SConversationDeleted>;
  [EEventType.AgentCreateRequested]: z.infer<typeof SAgentCreateRequested>;
  [EEventType.AgentUpdateRequested]: z.infer<typeof SAgentUpdateRequested>;
  [EEventType.AgentUpdated]: z.infer<typeof SAgentUpdated>;
  [EEventType.ListsUpdateRequested]: z.infer<typeof SListsUpdateRequested>;
  [EEventType.ListsChanged]: z.infer<typeof SListsChanged>;
  [EEventType.ListFinished]: z.infer<typeof SListFinished>;
  [EEventType.ConnectorAddRequested]: z.infer<typeof SConnectorAddRequested>;
  [EEventType.ConnectorUpdateRequested]: z.infer<typeof SConnectorUpdateRequested>;
  [EEventType.ConnectorRemoveRequested]: z.infer<typeof SConnectorRemoveRequested>;
  [EEventType.ConnectorResolveRequested]: z.infer<typeof SConnectorResolveRequested>;
  [EEventType.ConnectorsChanged]: z.infer<typeof SConnectorsChanged>;
  [EEventType.ContactCodeCreateRequested]: z.infer<typeof SContactCodeCreateRequested>;
  [EEventType.ContactCodeCreated]: z.infer<typeof SContactCodeCreated>;
  [EEventType.ContactLinkRequested]: z.infer<typeof SContactLinkRequested>;
  [EEventType.ContactUpdateRequested]: z.infer<typeof SContactUpdateRequested>;
  [EEventType.ContactsChanged]: z.infer<typeof SContactsChanged>;
  [EEventType.EmailMailboxSetRequested]: z.infer<typeof SEmailMailboxSetRequested>;
  [EEventType.EmailAuthSaveRequested]: z.infer<typeof SEmailAuthSaveRequested>;
  [EEventType.EmailMailboxChanged]: z.infer<typeof SEmailMailboxChanged>;
  [EEventType.EmailSendRequested]: z.infer<typeof SEmailSendRequested>;
  [EEventType.EmailSent]: z.infer<typeof SEmailSent>;
  [EEventType.EmailContactUpdateRequested]: z.infer<typeof SEmailContactUpdateRequested>;
  [EEventType.EmailContactsChanged]: z.infer<typeof SEmailContactsChanged>;
  [EEventType.EmailTaskReceived]: z.infer<typeof SEmailTaskReceived>;
  [EEventType.EmailTaskStarted]: z.infer<typeof SEmailTaskStarted>;
  [EEventType.ResearchStartRequested]: z.infer<typeof SResearchStartRequested>;
  [EEventType.ResearchStarted]: z.infer<typeof SResearchStarted>;
  [EEventType.ResearchRunStarted]: z.infer<typeof SResearchRunStarted>;
  [EEventType.ResearchCancelRequested]: z.infer<typeof SResearchCancelRequested>;
  [EEventType.ResearchChanged]: z.infer<typeof SResearchChanged>;
  [EEventType.ServerUpdateRequested]: z.infer<typeof SServerUpdateRequested>;
  [EEventType.ServerUpdateStepped]: z.infer<typeof SServerUpdateStepped>;
  [EEventType.ServerUpdateChanged]: z.infer<typeof SServerUpdateChanged>;
  [EEventType.CommandRejected]: z.infer<typeof SCommandRejected>;
  [EEventType.EventDeadLettered]: z.infer<typeof SEventDeadLettered>;
  [EEventType.AppStarted]: z.infer<typeof SAppStarted>;
  [EEventType.TestNoted]: z.infer<typeof STestNoted>;
  [EEventType.TestSecret]: z.infer<typeof STestSecret>;
  [EEventType.TestRequested]: z.infer<typeof STestRequested>;
};

// The mapped type ties each schema to its payload type, so a handler gets a typed payload
// without a cast.
export const EVENT_SCHEMAS: { [K in EEventType]: z.ZodType<TEventPayloads[K]> } = {
  [EEventType.MessageReceived]: SMessageReceived,
  [EEventType.MessageAuthorized]: SInboundMessage,
  [EEventType.MessageRejected]: SMessageRejected,
  [EEventType.AuthorizationChanged]: SAuthorizationState,
  [EEventType.TurnRequested]: SInboundMessage,
  [EEventType.TurnStarted]: STurnStarted,
  [EEventType.TurnCompleted]: STurnCompleted,
  [EEventType.TurnFailed]: STurnFailed,
  [EEventType.ReplyReady]: SReplyReady,
  [EEventType.NoticeReady]: SNoticeReady,
  [EEventType.DeliveryReady]: SDeliveryReady,
  [EEventType.MessageSent]: SMessageSent,
  [EEventType.CronFired]: SCronFired,
  [EEventType.CronTaskStarted]: SCronTaskStarted,
  [EEventType.CronJobScheduleRequested]: SCronJobScheduleRequested,
  [EEventType.CronJobScheduled]: SCronJobChanged,
  [EEventType.CronJobCancelRequested]: SCronJobCancelRequested,
  [EEventType.CronJobCancelled]: SCronJobChanged,
  [EEventType.CronJobSnoozeRequested]: SCronJobSnoozeRequested,
  [EEventType.CronJobSnoozed]: SCronJobChanged,
  [EEventType.CronAutomationDetached]: SCronAutomationDetached,
  [EEventType.AutomationDeleteRequested]: SAutomationDeleteRequested,
  [EEventType.AutomationDeleted]: SAutomationDeleted,
  [EEventType.AutomationRunRequested]: SAutomationRunRequested,
  [EEventType.AutomationRunCompleted]: SAutomationRunCompleted,
  [EEventType.AutomationPreviewRequested]: SAutomationPreviewRequested,
  [EEventType.AutomationPreviewed]: SAutomationPreviewed,
  [EEventType.AutomationSaveRequested]: SAutomationSaveRequested,
  [EEventType.AutomationSaved]: SAutomationChanged,
  [EEventType.AutomationStatusSetRequested]: SAutomationStatusSetRequested,
  [EEventType.AutomationStatusChanged]: SAutomationChanged,
  [EEventType.McpAuthConnected]: SMcpAuthConnected,
  [EEventType.AiAuthLoginNeeded]: SAiAuthLoginNeeded,
  [EEventType.AiAuthLoginCompleted]: SAiAuthLoginCompleted,
  [EEventType.AiAuthLoginFailed]: SAiAuthLoginFailed,
  [EEventType.McpAuthCredentialsChanged]: SMcpAuthProfile,
  [EEventType.McpAuthConnectRequested]: SMcpAuthProfile,
  [EEventType.McpAuthLinkCreated]: SMcpAuthLinkCreated,
  [EEventType.McpAuthDisconnectRequested]: SMcpAuthProfile,
  [EEventType.McpAuthDisconnected]: SMcpAuthDisconnected,
  [EEventType.McpAuthTokenSaveRequested]: SMcpAuthTokenSaveRequested,
  [EEventType.McpAuthTokenSaved]: SMcpAuthProfile,
  [EEventType.AiAuthLoginRequested]: SAiAuthLoginRequested,
  [EEventType.AiAuthLoginStarted]: SAiAuthLoginStarted,
  [EEventType.AiAuthLogoutRequested]: SAiAuthLogoutRequested,
  [EEventType.AiAuthLoggedOut]: SAiAuthLogoutRequested,
  [EEventType.AiAuthDiagnoseRequested]: SAiAuthDiagnoseRequested,
  [EEventType.AiAuthDiagnosed]: SAiAuthDiagnosed,
  [EEventType.MemoryFactsRefreshRequested]: SMemoryFactsRefreshRequested,
  [EEventType.MemoryFactsRefreshed]: SMemoryFactsRefreshed,
  [EEventType.MemoryFactRememberRequested]: SMemoryFactRememberRequested,
  [EEventType.MemoryFactRemembered]: SMemoryFactRemembered,
  [EEventType.MemoryFactsForgetRequested]: SMemoryFacts,
  [EEventType.MemoryFactsForgotten]: SMemoryFacts,
  [EEventType.SettingsUpdateRequested]: SSettingsUpdateRequested,
  [EEventType.SettingsChanged]: SSettingsChanged,
  [EEventType.CalendarSourceAddRequested]: SCalendarSourceAddRequested,
  [EEventType.CalendarSourceAdded]: SCalendarSourceAdded,
  [EEventType.CalendarSourceRemoveRequested]: SCalendarSource,
  [EEventType.CalendarSourceRemoved]: SCalendarSource,
  [EEventType.CalendarEventCreateRequested]: SCalendarEventCreateRequested,
  [EEventType.CalendarEventCreated]: SCalendarEventChanged,
  [EEventType.CalendarEventUpdateRequested]: SCalendarEventUpdateRequested,
  [EEventType.CalendarEventUpdated]: SCalendarEventChanged,
  [EEventType.CalendarEventDeleteRequested]: SCalendarEventTarget,
  [EEventType.CalendarEventDeleted]: SCalendarEventTarget,
  [EEventType.ConversationMessageDeleteRequested]: SConversationMessageDeleteRequested,
  [EEventType.ConversationMessageDeleted]: SConversationMessageDeleted,
  [EEventType.IdentityLinkRequested]: SIdentityLinkRequested,
  [EEventType.IdentityLinkStarted]: SIdentityLinkStarted,
  [EEventType.IdentityLinkSettled]: SIdentityLinkProgress,
  [EEventType.IdentityLinkQuiet]: SIdentityLinkStarted,
  [EEventType.IdentityLinkMoved]: SIdentityLinkProgress,
  [EEventType.IdentityLinked]: SIdentityLinked,
  [EEventType.AppDeviceRegisterRequested]: SAppDeviceRegisterRequested,
  [EEventType.AppDeviceRegistered]: SAppDeviceRegistered,
  [EEventType.AppDeviceUnregisterRequested]: SAppDevice,
  [EEventType.AppDeviceUnregistered]: SAppDevice,
  [EEventType.ConversationSummariesFused]: SConversationSummariesFused,
  [EEventType.ConversationChanged]: SConversationChanged,
  [EEventType.ConversationCreateRequested]: SConversationCreateRequested,
  [EEventType.ConversationCreated]: SConversationCreated,
  [EEventType.ConversationDeleteRequested]: SConversationDeleteRequested,
  [EEventType.ConversationDeleted]: SConversationDeleted,
  [EEventType.AgentCreateRequested]: SAgentCreateRequested,
  [EEventType.AgentUpdateRequested]: SAgentUpdateRequested,
  [EEventType.AgentUpdated]: SAgentUpdated,
  [EEventType.ListsUpdateRequested]: SListsUpdateRequested,
  [EEventType.ListsChanged]: SListsChanged,
  [EEventType.ListFinished]: SListFinished,
  [EEventType.ConnectorAddRequested]: SConnectorAddRequested,
  [EEventType.ConnectorUpdateRequested]: SConnectorUpdateRequested,
  [EEventType.ConnectorRemoveRequested]: SConnectorRemoveRequested,
  [EEventType.ConnectorResolveRequested]: SConnectorResolveRequested,
  [EEventType.ConnectorsChanged]: SConnectorsChanged,
  [EEventType.ContactCodeCreateRequested]: SContactCodeCreateRequested,
  [EEventType.ContactCodeCreated]: SContactCodeCreated,
  [EEventType.ContactLinkRequested]: SContactLinkRequested,
  [EEventType.ContactUpdateRequested]: SContactUpdateRequested,
  [EEventType.ContactsChanged]: SContactsChanged,
  [EEventType.EmailMailboxSetRequested]: SEmailMailboxSetRequested,
  [EEventType.EmailAuthSaveRequested]: SEmailAuthSaveRequested,
  [EEventType.EmailMailboxChanged]: SEmailMailboxChanged,
  [EEventType.EmailSendRequested]: SEmailSendRequested,
  [EEventType.EmailSent]: SEmailSent,
  [EEventType.EmailContactUpdateRequested]: SEmailContactUpdateRequested,
  [EEventType.EmailContactsChanged]: SEmailContactsChanged,
  [EEventType.EmailTaskReceived]: SEmailTaskReceived,
  [EEventType.EmailTaskStarted]: SEmailTaskStarted,
  [EEventType.ResearchStartRequested]: SResearchStartRequested,
  [EEventType.ResearchStarted]: SResearchStarted,
  [EEventType.ResearchRunStarted]: SResearchRunStarted,
  [EEventType.ResearchCancelRequested]: SResearchCancelRequested,
  [EEventType.ResearchChanged]: SResearchChanged,
  [EEventType.ServerUpdateRequested]: SServerUpdateRequested,
  [EEventType.ServerUpdateStepped]: SServerUpdateStepped,
  [EEventType.ServerUpdateChanged]: SServerUpdateChanged,
  [EEventType.CommandRejected]: SCommandRejected,
  [EEventType.EventDeadLettered]: SEventDeadLettered,
  [EEventType.AppStarted]: SAppStarted,
  [EEventType.TestNoted]: STestNoted,
  [EEventType.TestSecret]: STestSecret,
  [EEventType.TestRequested]: STestRequested,
};

export const EVENT_KINDS: Record<EEventType, EEventKind> = {
  [EEventType.MessageReceived]: EEventKind.Event,
  [EEventType.MessageAuthorized]: EEventKind.Event,
  [EEventType.MessageRejected]: EEventKind.Event,
  [EEventType.AuthorizationChanged]: EEventKind.Event,
  [EEventType.TurnRequested]: EEventKind.Event,
  [EEventType.TurnStarted]: EEventKind.Event,
  [EEventType.TurnCompleted]: EEventKind.Event,
  [EEventType.TurnFailed]: EEventKind.Event,
  [EEventType.ReplyReady]: EEventKind.Event,
  [EEventType.NoticeReady]: EEventKind.Event,
  [EEventType.DeliveryReady]: EEventKind.Event,
  [EEventType.MessageSent]: EEventKind.Event,
  [EEventType.CronFired]: EEventKind.Event,
  [EEventType.CronTaskStarted]: EEventKind.Event,
  [EEventType.CronJobScheduleRequested]: EEventKind.Command,
  [EEventType.CronJobScheduled]: EEventKind.Event,
  [EEventType.CronJobCancelRequested]: EEventKind.Command,
  [EEventType.CronJobCancelled]: EEventKind.Event,
  [EEventType.CronJobSnoozeRequested]: EEventKind.Command,
  [EEventType.CronJobSnoozed]: EEventKind.Event,
  [EEventType.CronAutomationDetached]: EEventKind.Event,
  [EEventType.AutomationDeleteRequested]: EEventKind.Command,
  [EEventType.AutomationDeleted]: EEventKind.Event,
  [EEventType.AutomationRunRequested]: EEventKind.Command,
  [EEventType.AutomationRunCompleted]: EEventKind.Event,
  [EEventType.AutomationPreviewRequested]: EEventKind.Command,
  [EEventType.AutomationPreviewed]: EEventKind.Event,
  [EEventType.AutomationSaveRequested]: EEventKind.Command,
  [EEventType.AutomationSaved]: EEventKind.Event,
  [EEventType.AutomationStatusSetRequested]: EEventKind.Command,
  [EEventType.AutomationStatusChanged]: EEventKind.Event,
  [EEventType.McpAuthConnected]: EEventKind.Event,
  [EEventType.AiAuthLoginNeeded]: EEventKind.Event,
  [EEventType.AiAuthLoginCompleted]: EEventKind.Event,
  [EEventType.AiAuthLoginFailed]: EEventKind.Event,
  [EEventType.McpAuthCredentialsChanged]: EEventKind.Event,
  [EEventType.McpAuthConnectRequested]: EEventKind.Command,
  [EEventType.McpAuthLinkCreated]: EEventKind.Event,
  [EEventType.McpAuthDisconnectRequested]: EEventKind.Command,
  [EEventType.McpAuthDisconnected]: EEventKind.Event,
  [EEventType.McpAuthTokenSaveRequested]: EEventKind.Command,
  [EEventType.McpAuthTokenSaved]: EEventKind.Event,
  [EEventType.AiAuthLoginRequested]: EEventKind.Command,
  [EEventType.AiAuthLoginStarted]: EEventKind.Event,
  [EEventType.AiAuthLogoutRequested]: EEventKind.Command,
  [EEventType.AiAuthLoggedOut]: EEventKind.Event,
  [EEventType.AiAuthDiagnoseRequested]: EEventKind.Command,
  [EEventType.AiAuthDiagnosed]: EEventKind.Event,
  [EEventType.MemoryFactsRefreshRequested]: EEventKind.Command,
  [EEventType.MemoryFactsRefreshed]: EEventKind.Event,
  [EEventType.MemoryFactRememberRequested]: EEventKind.Command,
  [EEventType.MemoryFactRemembered]: EEventKind.Event,
  [EEventType.MemoryFactsForgetRequested]: EEventKind.Command,
  [EEventType.MemoryFactsForgotten]: EEventKind.Event,
  [EEventType.SettingsUpdateRequested]: EEventKind.Command,
  [EEventType.SettingsChanged]: EEventKind.Event,
  [EEventType.CalendarSourceAddRequested]: EEventKind.Command,
  [EEventType.CalendarSourceAdded]: EEventKind.Event,
  [EEventType.CalendarSourceRemoveRequested]: EEventKind.Command,
  [EEventType.CalendarSourceRemoved]: EEventKind.Event,
  [EEventType.CalendarEventCreateRequested]: EEventKind.Command,
  [EEventType.CalendarEventCreated]: EEventKind.Event,
  [EEventType.CalendarEventUpdateRequested]: EEventKind.Command,
  [EEventType.CalendarEventUpdated]: EEventKind.Event,
  [EEventType.CalendarEventDeleteRequested]: EEventKind.Command,
  [EEventType.CalendarEventDeleted]: EEventKind.Event,
  [EEventType.ConversationMessageDeleteRequested]: EEventKind.Command,
  [EEventType.ConversationMessageDeleted]: EEventKind.Event,
  [EEventType.IdentityLinkRequested]: EEventKind.Command,
  [EEventType.IdentityLinkStarted]: EEventKind.Event,
  [EEventType.IdentityLinkSettled]: EEventKind.Event,
  [EEventType.IdentityLinkQuiet]: EEventKind.Event,
  [EEventType.IdentityLinkMoved]: EEventKind.Event,
  [EEventType.IdentityLinked]: EEventKind.Event,
  [EEventType.AppDeviceRegisterRequested]: EEventKind.Command,
  [EEventType.AppDeviceRegistered]: EEventKind.Event,
  [EEventType.AppDeviceUnregisterRequested]: EEventKind.Command,
  [EEventType.AppDeviceUnregistered]: EEventKind.Event,
  [EEventType.ConversationSummariesFused]: EEventKind.Event,
  [EEventType.ConversationChanged]: EEventKind.Event,
  [EEventType.ConversationCreateRequested]: EEventKind.Command,
  [EEventType.ConversationCreated]: EEventKind.Event,
  [EEventType.ConversationDeleteRequested]: EEventKind.Command,
  [EEventType.ConversationDeleted]: EEventKind.Event,
  [EEventType.AgentCreateRequested]: EEventKind.Command,
  [EEventType.AgentUpdateRequested]: EEventKind.Command,
  [EEventType.AgentUpdated]: EEventKind.Event,
  [EEventType.ListsUpdateRequested]: EEventKind.Command,
  [EEventType.ListsChanged]: EEventKind.Event,
  [EEventType.ListFinished]: EEventKind.Event,
  [EEventType.ConnectorAddRequested]: EEventKind.Command,
  [EEventType.ConnectorUpdateRequested]: EEventKind.Command,
  [EEventType.ConnectorRemoveRequested]: EEventKind.Command,
  [EEventType.ConnectorResolveRequested]: EEventKind.Command,
  [EEventType.ConnectorsChanged]: EEventKind.Event,
  [EEventType.ContactCodeCreateRequested]: EEventKind.Command,
  [EEventType.ContactCodeCreated]: EEventKind.Event,
  [EEventType.ContactLinkRequested]: EEventKind.Command,
  [EEventType.ContactUpdateRequested]: EEventKind.Command,
  [EEventType.ContactsChanged]: EEventKind.Event,
  [EEventType.EmailMailboxSetRequested]: EEventKind.Command,
  [EEventType.EmailAuthSaveRequested]: EEventKind.Command,
  [EEventType.EmailMailboxChanged]: EEventKind.Event,
  [EEventType.EmailSendRequested]: EEventKind.Command,
  [EEventType.EmailSent]: EEventKind.Event,
  [EEventType.EmailContactUpdateRequested]: EEventKind.Command,
  [EEventType.EmailContactsChanged]: EEventKind.Event,
  [EEventType.EmailTaskReceived]: EEventKind.Event,
  [EEventType.EmailTaskStarted]: EEventKind.Event,
  [EEventType.ResearchStartRequested]: EEventKind.Command,
  [EEventType.ResearchStarted]: EEventKind.Event,
  [EEventType.ResearchRunStarted]: EEventKind.Event,
  [EEventType.ResearchCancelRequested]: EEventKind.Command,
  [EEventType.ResearchChanged]: EEventKind.Event,
  [EEventType.ServerUpdateRequested]: EEventKind.Command,
  [EEventType.ServerUpdateStepped]: EEventKind.Event,
  [EEventType.ServerUpdateChanged]: EEventKind.Event,
  [EEventType.CommandRejected]: EEventKind.Event,
  [EEventType.EventDeadLettered]: EEventKind.Event,
  [EEventType.AppStarted]: EEventKind.Event,
  [EEventType.TestNoted]: EEventKind.Event,
  [EEventType.TestSecret]: EEventKind.Event,
  [EEventType.TestRequested]: EEventKind.Command,
};

// payload set to NULL once no delivery of the event is pending
export const EVENT_SCRUBBED: ReadonlySet<EEventType> = new Set([
  EEventType.MessageReceived,
  EEventType.MessageAuthorized,
  EEventType.McpAuthTokenSaveRequested,
  EEventType.EmailAuthSaveRequested,
  EEventType.EmailSendRequested,
  EEventType.AppDeviceRegisterRequested,
  EEventType.TestSecret,
]);

export type TEvent<T extends EEventType = EEventType> = {
  id: string;
  seq: number;
  type: T;
  kind: EEventKind;
  source: string;
  key: string;
  occurredAt: number;
  trace: TBehaviorTraceContext;
  causationId: TOption<string>;
  dedupeKey: TOption<string>;
  payload: TEventPayloads[T];
};

---
name: architecture
description: BellaClaw's event-driven architecture in apps/assistant. Use before adding or changing an event, command, consumer or handler, a database write, or a call from one service to another.
---

# architecture

Services in `apps/assistant/src/services` talk through one durable event log, the **bus**
(`events/index.ts`). The catalog of every message type is `events/catalog.ts`. A service writes
only its own tables and reaches another service with a message: a **fact** it publishes, or a
**command** it requests. The direct calls that remain are the allow-list below.

## Facts and commands

- A **fact** (`EEventKind.Event`) says what happened, past tense: `turn.completed`,
  `settings.changed`. Any number of consumers, including none.
- A **command** (`EEventKind.Command`) asks one owner to act, named `<noun>.<verb>.requested`:
  `settings.update.requested`. Exactly one durable consumer. It answers with an **outcome** fact
  (`settings.changed`) or `command.rejected` (`code` `invalid` or `failed`, an optional stable
  `errorCode`).
- Enum members are PascalCase (`EEventType.SettingsUpdateRequested`). A consumer name is the
  owner in kebab case (`settings`, `ai-auth`, `outbound`).
- Payloads are strict zod schemas of JSON-safe values: dates as epoch ms.
- `EVENT_SCRUBBED` types lose their payload once no delivery is pending, so one that ends dead
  cannot be redriven. Use it for secrets.

## Lanes and ordering

- A **lane** is one queue per consumer and event `key`. All subscriptions of one consumer share
  its lanes, so they run serially per key, in log order. Different keys and different consumers
  overlap.
- Keys: the canonical chat id (`signal:+100`), `scope|jobName` for a cron job, or `global`.
- A retry holds its lane during the backoff. Order wins over throughput.
- A follow-up keeps its cause's key unless `emit` or `request` passes one. Pass the chat id when
  the follow-up belongs on the chat's lane, as a notice from a cron or global event does.

## Delivery

- **Durable** subscriptions get a delivery row: at-least-once, retried per `backoffMs`
  (`backoffMs.length + 1` attempts), replayed on boot. **Live** ones are in memory only: caches,
  typing, closing sessions, anything that must not replay.
- Each boot costs a pending delivery one attempt, so a handler that kills the process ends dead.
  A command pending at boot is dead as `abandoned`: its requester is gone, and a repeated request
  revives it.
- A dead delivery appends `event.dead_lettered`; a dead command also appends `command.rejected`.
  Notices turns a dead fact into a chat notice, except for outbound types, `message.sent`, dead
  letters, `conversation.changed` (the push), commands and the `conversation-title` consumer. `apps/assistant/scripts/redrive-events.ts` lists dead rows and sets chosen ones back
  to pending for the next boot.
- Boot deletes events older than 30 days whose deliveries are all done, with their delivery rows.
  Error text in `lastError` and `command.rejected` passes through `sanitizeErrorMessage`.
- An effect outside the database is uncertain after a crash. Save a checkpoint fact with
  `ctx.transact` before it (`turn.started`, `cron.task.started`), or after it with the result
  that a later commit applies (`conversation.summaries.fused`), and look for it with
  `ctx.findCaused` on redelivery, so a model run never repeats.

## Database rules

`DatabaseConnector.run` is one queue for the whole connection and is not re-entrant.

1. **A state change that causes a message**: `EventBus.instance.transact((tx, emit) => ...)`
   where `DatabaseConnector.instance.run` would go. Pass `tx` to store helpers, which take the
   handle as their first argument.
2. **A message with no state change**: `EventBus.instance.publish(draft)`, outside every run
   callback and transaction body. Inside one it deadlocks.
3. **Inside a handler**: `ctx.complete` or `ctx.transact`. Handlers run on lanes, outside any run
   callback.

Model, embedding, network, sandbox and `request` calls stay outside `transact` and `complete`.

## The bus API

```ts
bus.subscribe({
  consumer: "settings",
  type: EEventType.SettingsUpdateRequested,
  mode: ESubscriptionMode.Durable,
  backoffMs: [], // one attempt
  handler: async (event, ctx) => {
    // rows + follow-ups + the ack, in one transaction
    await ctx.complete(async (tx, emit) => {
      const record = await this.writeMany(tx, event.payload.ownerKey, event.payload.updates);
      // emit(type, payload, step, key)
      emit(EEventType.SettingsChanged, { ownerKey: event.payload.ownerKey, record }, undefined, undefined);
    });
  },
});
```

- `emit(type, payload, step, key)`: the follow-up inherits trace, `causationId` and a dedupe key
  `cause:consumer:type:step`, so a redelivery cannot publish it twice. Give each follow-up of one
  type its own `step` (a fan-out uses the chat id). `key` undefined keeps the cause's key.
- `ctx.complete`: rows, follow-ups and the ack commit together. A handler that returns without it
  is acked anyway.
- `ctx.transact`: rows and follow-ups without the ack, for a checkpoint.
- `ctx.request(type, payload, { outcome, step, key, timeoutMs })`: publish a command and await its
  outcome. Throws `CommandRejectedError` (with `code` and `errorCode`) or `CommandTimeoutError`
  (60 s default). Tools get it as `context.events`.
- `ctx.waitFor(causationId, type, timeoutMs)`: await a fact caused by an event already known, such
  as `cron.automation.detached` after an automation delete.
- `ctx.lastAttempt`: a failure of this attempt ends the delivery dead. A handler that must never
  leave a dead letter, as the push, logs and returns instead of throwing then.
- A command handler that fails emits `command.rejected` with `commandFailed(event.type, error)`
  inside `ctx.complete`, so the requester fails at once.
- Outside a handler, `EventBus.instance.transact` gets `emit(draft)` with a whole `TEventDraft`.

## Waits

`request` and `waitFor` hold the caller's lane. The allowed waits form an acyclic graph, kept in
`ALLOWED_WAITS` in `events/boundaries.test.ts`:

- `conversation` → `cron`, `automations`, `settings`, `memory`, `calendar`, `ai-auth`, `identity`, `lists`, `connectors`, `contacts`, `conversation-agent`, `email`:
  a turn of an address held while the address or its account is being linked, on a hold lane of
  its own (`link-hold|<chat key>`), bounded from the hold, then forwarded to the account's lane;
  a turn's create-assistant and update-assistant waiting on the agents' own consumer,
  `conversation-agent`
- `scheduling` → `automations`, `memory`, `identity`: a cron fire held while its address or its
  account is being linked, bounded from the fire's time like a held message
- `commands` → `mcp-auth`, `ai-auth`, `calendar`, `connectors`, `contacts`, `email`
- `ai-auth` → `settings`
- `email-task` → `email`, `calendar`, `memory`, `cron`, `lists`: a mail's task run, its sends and
  the commands of the specialists it delegates to
- `authorization` → `identity`: a message held while its address or its account is being linked.
  It waits on Identity's read model (`waitWhileLinking`), bounded from the message's arrival
- `internal-api` → `settings`, `conversation`, `conversation-agent`, `identity`, `app`, `lists`, `research`, `server-update`, `cron`, `memory`. An HTTP request is on no lane: it publishes the
  command (a settings update, a message delete, a plain chat's create, a plain chat's or an agent's delete, an agent's create or change, a link, a
  device's register or unregister, a list change or a fact's forget on the owner's lane, a research cancel on the
  Bella conversation's lane, a server update on `global`, a reminder's done or snooze on the
  job's scope) and awaits the outcome
  through live subscriptions. An app send publishes
  `message.received` (channel `app`, the client's message id as the dedupe key) and waits for
  nothing. Its stream (`/internal/stream`) forwards what `AppStream.listen` hears.

A new wait is a new edge there; the test fails on a cycle.

## Direct calls that stay

A call across services is allowed only when it changes no state:

- Infrastructure: `DatabaseConnector`, `EventBus`, `AppLogger`, `startSpan`.
- Cached read models: `SettingsService.getAll` (fed by `settings.changed`),
  `AuthorizationService.listAuthorizedChatIds` (fed by `authorization.changed`) and
  `matchesActivationToken` (the configured code, for the gateway's registration) and `isActivated`
  (whether an account may update the server),
  `IdentityService.resolve`, `linkedAccount`, `link`, `account`,
  `waitWhileLinking` and `listNoticeRecipients`
  (loaded from `identity_links`, fed by `identity.link.started` and `identity.linked`),
  `AppChannel.hasDevice`, `listDeviceIds` and `listDeviceAccounts` (loaded from `app_devices`, fed
  by `app.device.registered` and `app.device.unregistered`): Outbound reads which account has a
  device to pick the main channel, Notices adds those accounts to a global notice's audience, and
  the internal API lists an account's devices to unregister each.
- Drivers: `LlmClient`, `EmbeddingClient`, `aiModels`, the Discord and Signal clients, `GoogleCalendarClient`.
- The stateless engine: `AgentHarness.runMain`, `runPlain`, `runScheduledTask`, `runEmailTask`,
  `compactConversation`.
- Live state an event cannot carry: `ConnectorService.open`, `ConnectorRunRegistry`, `AppStream.listen`
  (the gateway's open streams), `AppStream.step` (a reply turn's tool calls as they run, which
  the turn sends straight to the open streams; its reply row stores them),
  `AppChannel.openEdgeConnection`, `reportPresence` and `hasOpenStream` (which accounts have an open stream at the gateway, in memory only),
  `MessageHandler.stop` (a running turn's abort controller, for `!stop`).
- Bytes an event must not carry: the internal API hands an app upload to `AppChannel.store` and
  reads it back with `open`; `findAttachments` checks a send's named images.
- Reads, including reads that prepare a command (`AutomationService.resolveNames`,
  `CronScheduler.get`), `ConversationStore.findMessage` (the row a push carries),
  `ServerUpdate.latest` (the app's Server row),
  `ConversationStore.load` (an asked assistant's history, which the ask tool reads and never
  writes), dry runs, status slash commands, and pure functions such as
  `parseCanonicalChatKey` and `IdentityService.accountIdOf`, `plainConversationKey` and
  `isPlainConversation`, `ConnectorService.listStored` (an owner's stored connectors, which
  `!connector list` and list-connectors show) and `ConnectorService.probe` (one credential-free
  open of a server once `!connector approve` names its add).

Every other cross-service interaction is a message. The exact import list, with a reason per pair,
is `ALLOWED` in `events/boundaries.test.ts`.

Conversation also owns the plain chats of the app: `conversation.create.requested` (an owner key)
lists a new one under the account, with a key Identity builds (`plain:<accountId>:<id>`), and
answers `conversation.created`; `conversation.delete.requested` on the chat's lane removes its
transcript, summary and registry entry and answers `conversation.deleted` (or `command.rejected`
with `conversation-not-found`). The delete emits `conversation.deleted`, which `app-stream` turns
into `deleted`. A turn or a reply that reaches a deleted plain chat's lane stores nothing.
`message.authorized` and the turn facts carry the conversation's `kind`, which Authorization sets:
Bella for a channel message, the registry's kind for an app message. A plain chat's message also carries the app's `model`
(provider, model, effort), which the internal API checks against the server's catalog and the
provider's API key or login, and the turn lays over the owner's settings; its persona is the
account's plain-chat setting (`ai.plainChats.*`), which AgentHarness adds to the plain agent's prompt, with Bella's persona resolved by `injectConfig` exactly as in the Bella prompt; a failed plain-chat
turn answers the failure reply without `ai.auth.diagnose`, which would switch the owner's provider; Commands passes its `!` messages to the turn, and Memory
neither distils its turns nor drains it at boot.

Conversation's durable consumer `conversation-title` takes each `turn.completed` of a listed plain chat
whose title is still null, on a lane of its own per chat key, so the call never holds the chat's next
turn: it reads that turn's message and reply, calls the account's Utility model outside any
transaction, and in one `ctx.complete` writes `conversations.title` and emits `conversation.changed`.
A deleted chat gets no row; a failed or empty answer is logged and acked, so it leaves no dead letter,
and the chat's next completed turn tries again. The backoff retries a database failure in reading the
exchange or storing the title; a crash redelivers at boot. A dead title delivery gets no notice: the
reply was already sent.

Conversation's live consumer `conversation-steer` offers each `turn.requested` to its lane's running turn (`TurnSteering`) when it has the turn's `channel` and `replyAddress`. That turn stores the message as a user row and answers it in its one reply; the lane skips the message's own request (in memory: a restart in between runs it again).

Table owners: `memories`, `conversation_summaries`, `conversations` → Conversation · `facts`,
`fact_distillation_state` → Memory · `cron_engine_jobs` → Cron · `automations`,
`automation_drafts` → Automations · `user_configs` → Settings · `calendars` → Calendar ·
`message_authorizations` → Authorization · `identity_links` → Identity · `app_media`,
`app_devices` → App channel · `lists`, `list_items`, `list_members` → Lists · `connectors` → Connectors · `contacts`,
`contact_link_codes` → Contacts · `mailboxes`, `email_contacts` → Email · `server_update` → ServerUpdate ·
`events`, `event_deliveries` → EventBus.

Every change of a transcript (`memories`), and a plain chat's title, raises the conversation's
revision in `conversations` and emits `conversation.changed` with it and the owner key, in the same
transaction. A change that is not an append
(a delete, or rows moved in by a merge) also sets `rewriteRevision` to that revision, and the fact
carries it: a client synced at or above it fetches by cursor, below it reloads. A change that appended
the assistant row of a reply (a turn's last row), a delivery or a notice also carries that row's
`messageId`. Conversation writes the rows
of a sent reply, notice or delivery from `message.sent`; a reply with neither `transcript` nor
`display` is not stored. Commands marks a confidential reply with `confidential: true`: its text
is never stored, and its `display` is a redacted card, the `!name` request and the outcome.

The live consumer `app-stream` turns `conversation.changed`, `conversation.deleted` and
`turn.requested`, `turn.started`, `turn.completed`, `turn.failed` and `event.dead_lettered` of an
account's conversations into nudges, deletes and typing for the gateway's one stream, tagged with the account id.
It turns `lists.changed` of an account's owner key into `lists`, which names no conversation: the
app reads the account's lists again, as it does on every connect.
It turns `research.changed` of an account's owner key into `research`, tagged with the
conversation: the app reads `GET /api/conversations/:conversationKey/research` again, which the
gateway answers from `findLatestResearch`.
It turns `contacts.changed` of an account's owner key, and `identity.link.moved` by Contacts, into
`contacts`: the app reads `GET /api/mentions` again, which the internal API answers from
`ContactsService.list`.
It turns `server.update.changed` into `server` for every account: the app reads `GET /api/server` again.
It turns a `reply.ready` marked `confidential` whose channel is the app into a `reply` with its text,
and a command's run and request `clientMessageId`, which the gateway sends to that account's app
sessions only: the only copy of the secret, lost when no stream is open.
Typing goes on at `turn.requested` and again at `turn.started`, which carries the keys the turn
runs under: a turn queued behind another starts after that one's typing off. Nothing replays: the
app compares revisions on every connect. Its handlers do not await before sending, so a
conversation's events reach the stream in log order.

The app is a channel with nothing to send: Outbound reports `message.sent` at once, so the
transcript row is the delivery. A reply goes back to its origin. A delivery or notice has none and
goes to the main channel, decided at each attempt: the app while the account has a registered
device, else Identity's destination (the oldest active link, else the app; an unlinked chat's own
address).

The App channel owns the app's devices: its durable consumer `app` answers
`app.device.register.requested` with `app.device.registered` (insert or replace by the device id,
which the gateway makes per app session) and `app.device.unregister.requested` with `app.device.unregistered`, or `command.rejected` with
`device-not-found` for a device the account does not hold; both on the `global` lane. A device is
the Android app's FCM token or a PWA's Web Push endpoint, which the internal API and the gateway
accept only on the allowlist `isWebPushEndpoint` in `@bellaclaw/shared` (https on the default port, no credentials, on
`fcm.googleapis.com`, `*.push.apple.com` or `updates.push.services.mozilla.com`). The register
command carries the key material and is in `EVENT_SCRUBBED`. Its live consumer `app-cache` feeds
the device read model. Who owns a conversation is one rule, `findOwnedConversation` in
`@bellaclaw/database`: the registry's owner, or, before its first row, the account whose Bella
conversation it is. The gateway's reads, the internal API's send and Authorization's gate for an
app message all use it.

The same consumer `app` pushes: on `conversation.changed` with a `messageId` whose row went out on
the `app` channel, for an account with no open stream, it encrypts the payload (`SAppPush`) for each
of the account's devices (RFC 8291, `app/web-push.ts`) and sends it, outside any transaction, on
the conversation's lane: to FCM HTTP v1 for an FCM token (`app/fcm.ts`), or POSTed with a VAPID
JWT to a Web Push endpoint, following no redirect (`app/web-push.ts`). A token FCM reports as
unregistered, or an endpoint answering 404 or 410, becomes an `app.device.unregister.requested` on
`global`, emitted with `ctx.transact`, never requested. When every device it pushed to, of either
kind, was unregistered that way, the same transaction emits a `reply.ready` of the row's text, with neither
transcript nor display, to Identity's destination when that is not the app; a finished list's card
never falls back. Any other failure is retried per its backoff; on `ctx.lastAttempt` it is logged
and acked. FCM is off without `BELLACLAW_FCM_CREDENTIALS_PATH` (or its file); Web Push is off
without `BELLACLAW_GATEWAY_PUBLIC_URL` or a usable VAPID key (`.secrets/vapid-key.json`, or
`BELLACLAW_VAPID_KEY_PATH`; created when the assistant starts with a public URL and no file); a
device whose kind is off is skipped.

Lists owns an owner's named to-do lists: its durable consumer `lists` answers
`lists.update.requested` (an owner key and up to 50 operations, applied in order, all or none) with
`lists.changed` (the touched lists after the change, the deleted ids), or `command.rejected` with
`list-not-found` or `item-not-found` for a list or item the owner cannot access; on
`identity.link.quiet` it moves the address's lists, ids kept, and its memberships to the account
(one that would duplicate or equal the owner is dropped). A list is shared with the owner's
contacts (`shareWith` on create, `share_list`, `unshare_list`; `contact-not-found` otherwise): a
`list_members` row per member, with `sharedByName` (the contact's `knownAs`, fixed at share time).
A member changes items; delete, rename, `set_expiry` and sharing are the owner's only
(`list-owner-only`). The snapshot is per viewer: `sharedWith` (the owner's contact names) and
`sharedBy`. `lists.changed` goes to every person who can access a touched list, each with their
own key and view, the requester's first (the request settles on it); a member who lost a list by
unshare or delete gets its id in `deletedListIds`. Item positions stay
dense from 0; deleting a list deletes its items first. A list's optional `expiresAt` (epoch ms, set
on create or by `set_expiry`, null clears it) is kept after it passes: GET /api/lists leaves expired lists out and list-lists marks them `expired`. `listLists` in `@bellaclaw/database` is the read the assistant and the gateway share. The first
change that leaves a list with items, every one done (`lists.finishedAt` marks it), emits `list.finished` in the same transaction; Conversation forwards it from the owner's lane
to an account's Bella conversation lane and stores an app-channel display row with `listFinished`
(name, total) that history carries, sent to no channel and never replayed. Each person who can
access the list gets one `list.finished` with their key; an address gets none. The operation and
snapshot schemas and the codes live in `@bellaclaw/shared`, which the gateway validates the app's changes with.

Research owns `research_runs`: `research.cancel.requested` answers `research.changed`, or
`command.rejected` with `research-not-running`; its `notice` (true only from the app's pill) adds
`The research on <topic> was cancelled.` to the chat in the same commit.

ServerUpdate owns `server_update`, one row: the app's Update button run. Its durable consumer
`server-update` answers `server.update.requested` with `server.update.changed` (a fresh `running`
run answers itself; one not stepped for 30 minutes counts as dead). Notices turns the updater's
app-sourced notices into `server.update.stepped`, which it saves and answers with
`server.update.changed`.

Connectors owns an owner's added MCP and UTCP servers: its durable consumer `connectors` answers
`connector.add.requested`, `connector.update.requested`, `connector.remove.requested` and
`connector.resolve.requested` on the owner's lane with `connectors.changed` (the row, or null once
it is deleted), or `command.rejected` with `connector-exists`, `connector-not-found` or
`connector-not-pending` or `connector-code-mismatch`. An add waits in `pending_add` and a removal
in `pending_removal` until `!connector approve|reject`, a chat command only the user sends,
requests the resolve. An approve names the row's `approvalCode`, random and new for each pending
add or removal, so a row added again under the same id does not take it; it probes a pending add
first, and only then does anything contact the server. Only `!connector plain` sets plainChats on a stored row. On
`identity.link.quiet` it moves the address's rows to the account. `mcp-auth` deletes the owner's
credentials for a connector on `connectors.changed` with null.

Contacts owns the people an owner can address. Its durable consumer `contacts` answers, on the
owner's lane, `contact.code.create.requested` (`!link me NAME`) with `contact.code.created`, a
one-time code valid 10 minutes; `contact.link.requested` (`!link CODE NAME`) with
`contacts.changed`, a contact of the redeemer pointing at the code's generator (one-way: the code
is the generator's consent); `contact.update.requested` (update-contact) with `contacts.changed`.
Rejections: `link-code-invalid`, `link-code-own`, `contact-name-taken`, `contact-not-found`. On
`identity.link.quiet` it moves the address's contacts, the contacts pointing at it and its codes to
the account. AgentHarness puts `ContactsService.list` into the prompts of Main, Scheduling and Lists.

Email owns Bella's own mailbox of each owner: one `mailboxes` row per owner key, its password in
`.secrets/email-credentials.json` keyed by the row's id. Its durable consumer `email` answers, on
the owner's lane, `email.mailbox.set.requested` (the set-up-email tool) and
`email.auth.save.requested` (`!email-auth`, in `EVENT_SCRUBBED`) with `email.mailbox.changed`. A
new host, port or user is a new row id: the password is deleted and the inbox cursor cleared. A
new row also gets the owner's main chat a code-written `notice.ready`, in the same transaction,
naming the address, servers, ports and login and asking for `!email-auth`. A
password is saved only after it logs in over IMAP and SMTP, over TLS only; the first login sets the
cursor to UIDNEXT - 1. On
`identity.link.quiet` the address's row moves to an account that has none, id kept; otherwise it
is dropped with its password. The address's `email_contacts` move too, merged by address (the
account's entry wins).
The Email specialist's tools read mail through `EmailService.listMail`, `searchMail` and
`readMail`: one IMAP connection per call, folders opened read-only, so nothing is marked read. A
mail reference is `mailboxId:folder:uidValidity:uid`; one that no longer resolves is
`mail-not-found`. `email.send.requested` (in `EVENT_SCRUBBED`) is sent once over SMTP and answers
`email.sent`, or `command.rejected` with `send-uncertain` when the connection broke after the send
began; a request that times out is `send-uncertain` too. After the answer the handler appends the
same bytes to the Sent folder unless the provider filed them, best effort. The AI footer follows
`email.aiFooter`. `email.contact.update.requested` saves or deletes one address and answers
`email.contacts.changed`, or `email-contact-not-found`. A plain chat refuses a command marked `carriesSecret`
(`!email-auth`, `!connector-auth`) with a confidential answer.
Once the bus has started (`EmailService.startWatching`), each `connected` mailbox has one watcher
(`email/watcher.ts`): a long-lived IMAP connection to INBOX, opened read-only, that catches up
from the cursor on every connect and on each new mail, and reconnects after a backoff. The live
consumer `email-watch` restarts a mailbox's watcher on `email.mailbox.changed` and stops a dropped
one's on `identity.link.moved`. A refused login sets the status `login_failed` (the mail tools
refuse it as `mailbox-not-connected`), emits `email.mailbox.changed` and one notice to send
`!email-auth` again. A mail is the owner's when its one From address is one of the owner's and not Bella's own, one
DKIM signature of that domain or a parent verifies and covers all Bella reads (`mailauth`, checked
by the watcher itself): no `l=` body limit, and each of From, To, Cc, Subject, Reply-To, Date and
Content-Disposition at most once in the raw header block and, when present, in that signature's
`h=`; Bella's address is in To or Cc; and Auto-Submitted is absent or `no`. For the owner's mail the
watcher emits `email.task.received` (the mail's location only, dedupe key
`email-task:<owner key>:<signature id>`, so a mail delivered again is skipped, on the owner's lane)
in the transaction that moves the cursor; a mail
claiming an owner address that fails the check gets the owner a notice instead; any other mail
only moves the cursor. The durable consumer `email-task` reads the mail and its images, saves the
checkpoint `email.task.started`, runs `EAgentName.EmailTask` with the images as bytes, delivers its
text to the owner's main chat as `delivery.ready` with the mail's reference in `modelText`, then
marks the mail read. A redelivery after the checkpoint sends the interrupted notice instead.

A reminder for a contact (`recipient` on schedule-once and schedule-recurring) is a cron job in the
contact's `targetOwnerKey` scope with `createdBy` the sender; an own job has `createdBy` = `scope`.
Active names are unique per (name, scope, createdBy). Its `createdByName` (the sender contact's
`knownAs`, fixed at creation, kept by every update) rides on `cron.fired`, and Scheduling prefixes the
delivered text with `<createdByName>: `; the stored content stays the sender's words. Cron rejects a
task or automations on it. Cancel and update take a job id; the caller sees the
jobs of its scope and the ones it created (`CronScheduler.get`, `list`).

A nagging reminder is an own one-time job with `nagEveryMinutes` and a `title` that fires again
every interval until it is stopped. Cron owns its schedule, its done
(`cron.job.cancel.requested` with `done`) and its snooze (`cron.job.snooze.requested`).
Conversation turns a done `cron.job.cancelled` into a `reminderDone` receipt row on the lane of
the chat the job delivers to, as it does `list.finished`. App-stream sends `reminders` on a
nagging fire and on each job fact of a fired nagging job.

## Adding a fact or command

1. **Catalog**: add the `EEventType` member in `packages/database/src/enums.ts`; in
   `events/catalog.ts` add an `S*` strict schema and the entries in `TEventPayloads`,
   `EVENT_SCHEMAS` and `EVENT_KINDS`; add it to `EVENT_SCRUBBED` if it carries a secret. A command
   also gets its outcome fact.
2. **Consumer**: subscribe in the owning service's `setup()`. If the service is new, call its
   `setup()` in `src/index.ts` before `EventBus.instance.start()`, and add the same call to the
   registration in `events/boundaries.test.ts`.
3. **Producer**: emit it under the database rules, or `request` it from a handler or tool. A new
   wait adds its edge to `ALLOWED_WAITS`.
4. **Tests**: next to the handler, cover the outcome, each rejection code, and that rows and the
   ack commit together. Use `testEventRequester` or `withEventContext` from `events/test-utils.ts`
   for a handler context.
5. **Boundaries**: run `bun test --cwd apps/assistant src/services/events`. It checks that every
   command has exactly one durable consumer, that waits stay acyclic, and that cross-service
   imports are type-only, infrastructure, or in `ALLOWED`. A new pure-helper import goes into
   `ALLOWED` with its reason; a new write across services becomes a command instead.

Crash recovery is proven end to end by `src/index.test.ts`, which kills `src/fixtures/crash.ts`
at named points and boots it again.

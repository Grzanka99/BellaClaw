# Gateway

The gateway serves the PWA, the installable web app for phones, at `/`, and the API both the PWA
and the Android app use. Each user has an account and sees only the chats linked to it. The
gateway is meant to be reachable from the internet behind a TLS reverse proxy.

It lives in the `@bellaclaw/gateway` workspace (`apps/gateway`). The log viewer is a separate
app and stays private; see [Behavior Logs](behavior-logs.md).

## Setup

Set both variables in `.env`; the other gateway variables have defaults (see
[Configuration](configuration.md#gateway)):

```dotenv
BELLACLAW_GATEWAY_PUBLIC_URL=https://bella.example.com
BELLACLAW_GATEWAY_SECRET=
```

Generate the secret with:

```bash
openssl rand -base64 32
```

The assistant and the gateway read the same two values. Without either of them, `!app` replies
that the gateway is not configured, and the gateway process logs one line and exits with code
`0`. Without the secret, the assistant does not start its internal listener.

The gateway also reads `TURSO_CONNECTION_URL` and `TURSO_AUTH_TOKEN` from `.env`.

### Compose

Compose starts the `gateway` service with the other services, so `bun run server:init` and
`bun run server:update` cover it. It:

- publishes `127.0.0.1:8988`, for the reverse proxy on the same host
- reaches the assistant's internal listener at `http://bellaclaw:3081` on the Compose network
- keeps its own database in the `dashboard-data` volume
- restarts only on failure, so an unconfigured gateway stays stopped
- is recreated by a [self-update](deployment.md#self-update)
- receives only the Turso credentials, the public URL and the secret from `.env`

The assistant publishes no port for the internal listener.

### Reverse Proxy

Bun serves plain HTTP. Terminate TLS in a reverse proxy and forward `443` to `127.0.0.1:8988`.

- The PWA's session cookie is `Secure`, so `BELLACLAW_GATEWAY_PUBLIC_URL` must be HTTPS, or
  `http://localhost` in development.
- Changes from the browser are accepted only when its `Origin` matches the public URL. Use the
  exact origin users open. Requests of the app are exempt; see [The App](#the-app). The PWA's
  are not.
- Set the proxy's read timeout to at least 255 seconds. A model change waits while the assistant
  verifies the model with the provider, which can take minutes.
- Do not buffer `text/event-stream`: the app's live stream sends each event at once and a
  `ping` every 25 seconds. Caddy streams it as is.

Example for Caddy:

```text
bella.example.com {
	reverse_proxy 127.0.0.1:8988 {
		transport http {
			read_timeout 255s
		}
	}
}
```

## Linking a Chat

1. Send `!app` in the chat.
2. BellaClaw replies with `BELLACLAW_GATEWAY_PUBLIC_URL/app?token=…`. The link works once and
   expires after 10 minutes.
3. Open it in the PWA or the app, then create an account or log in. The chat is linked to that
   account.

An account is created from a link, or in the app with the activation code.

One account can hold many chats. A chat belongs to one account at a time; the latest redeemed link
wins.

If you forget the password, send `!app` in a linked chat: its link signs in to the chat's account
without the password.

## The App

The Android app talks only to the gateway and uses the same `/api` routes as the PWA.

Its requests carry `Authorization: Bearer <token>`, or, to start a session,
`X-BellaClaw-Client: app`. They never use a cookie and need no `Origin`. Register, login and
link login then answer with the account and `token`, the bearer token of a new app session. An app
session has no idle expiry. `POST /api/logout` with the token ends it, and a new password set
through a login link ends it too.

Device, for notifications:

- Each app session has its own device id, a random value the gateway makes with the session.
  The app never chooses or sees it.
- `PUT /api/device`: registers the session's device for the signed-in account and answers
  `{ ok: true }`. A bearer session sends `{ fcmToken, publicKey, authSecret }`, `fcmToken` being its
  FCM registration token (at most 4096 characters). A PWA session sends
  `{ endpoint, publicKey, authSecret }`, a browser's push subscription with its `p256dh` and `auth`
  as the keys; the endpoint must be an `https` URL without a port on `fcm.googleapis.com`, a host
  ending in `.push.apple.com` or `updates.push.services.mozilla.com`. Each kind gets 400 for the
  other body, and the PWA for any other endpoint, before anything reaches the assistant.
  `publicKey` (the P-256 public key, 65 bytes uncompressed, a point on the curve) and `authSecret`
  (16 bytes) are the RFC 8291 key material, base64url. Registering again replaces the token or
  endpoint and keys, as after a refreshed FCM token.
- `DELETE /api/device`: unregisters it and answers `{ ok: true }`; 404 when it is not registered.
- The gateway never logs an endpoint, a token or a key.
- Logout unregisters the session's device before it ends the session; when the assistant cannot
  be reached, logout answers 502 and the session stays, so the app can try again. A new password
  set through a login link first unregisters every device of the account; when the assistant
  cannot, it answers 502 and changes nothing. Once the sessions have ended it removes the
  account's devices again, for one that registered in between.
- While the account has a registered device, the app is its main channel: reminders, scheduled
  task results and notices are stored in the Bella conversation and sent nowhere else. Without
  one they go to the oldest linked chat, and to the app when there is none. A reply always goes
  back to the channel its message came from.

Notifications (FCM for an Android device when the assistant has an FCM credential, Web Push for a
browser when it has a gateway public URL; see [Configuration](configuration.md#push)):

- One push per new message for the app, to every registered device of the account, while the
  account has no app stream open: a reply to a message sent from the app, in the Bella
  conversation, a plain chat or an agent's chat (command and failure replies included), a reminder, scheduled
  task result or notice that went to the app, and a finished list's card. Never for a reply to a Signal or Discord message, a
  confidential reply (a login link) or the user's own message.
- An FCM data-only message with Android priority `HIGH`. Its only data field, `ciphertext`, is
  the payload encrypted for that one device with RFC 8291 (`aes128gcm`, one record), base64url.
  Nothing else in the message is readable.
- A Web Push message (RFC 8030) is that encrypted body, POSTed to the browser's endpoint with
  `Content-Encoding: aes128gcm`, `TTL: 86400`, `Urgency: high` and a VAPID `Authorization` (RFC 8292): a JWT for
  the endpoint's origin whose `sub` is the gateway's public URL. The send follows no redirect.
- The VAPID public key, for a browser's subscribe: `GET /internal/push/vapid-public-key` on the
  internal listener answers `{ publicKey }`, an uncompressed P-256 point, base64url; 503 while
  Web Push is off.
- The payload, once decrypted, is UTF-8 JSON (`SAppPush` in `@bellaclaw/shared`):
  `{ conversationKey, kind, title, messageId, revision, text, truncated }`. `kind` is the
  conversation's kind as the conversation list names it (`bella`, `plain` or `agent`), so an app
  started by the push picks the notification channel and the chat to open without a fetch.
  `title` is the conversation's title as the list has it, an agent's name or a plain chat's
  title, absent while there is none. `messageId` is the row's `id` in
  history and `revision` the conversation's revision with it. `text` is the row's text; when the
  whole payload would exceed 2,800 bytes, `text` is its longest start that fits, cut between
  Unicode code points, and `truncated` is `true`. The app then fetches history as on a
  `changed` (with `after`, or a reload below `rewriteRevision`) and finds the rest in row
  `messageId`.
- A failed push is tried four times, 5, 30 and 120 seconds apart, then dropped; the message is
  stored and readable either way. A device whose token FCM reports as unregistered (404
  `UNREGISTERED`), or whose endpoint the push service answers 404 or 410 for, is unregistered at
  once.

Ways in:

- **Activation code**: `POST /api/register` with `username`, `password` and `activationCode`
  (`BELLACLAW_ACTIVATION_TOKEN`). The assistant checks the code; the gateway never holds it. The
  account has no chat until one is linked. Without a configured code, registration by code answers
  `403`. After five wrong codes, registration by code is closed for everyone for 15 minutes.
- **Password**: `POST /api/login`.
- **`!app`**: BellaClaw replies with `BELLACLAW_GATEWAY_PUBLIC_URL/app?token=…`, which works
  once and expires after 10 minutes. The page is the PWA, which takes the token out of the address
  bar at once and asks to confirm the link. It also offers "Open in app", an Android intent link
  that opens `bellaclaw://login?server=<gateway URL>&token=<token>` in the package
  `one.scary.bellaclaw` only, and that deep link as a code to copy. The app checks the token with `POST /api/link/check`. A linked chat logs in with
  `POST /api/link/login`, optionally setting a new password. An unlinked chat registers with
  `POST /api/register` and `token`, or is linked with `POST /api/login` and `token`, or with
  `POST /api/link` when signed in.

Conversations:

- `GET /api/conversations`: the account's Bella conversation first (`kind: "bella"`), then its
  plain chats (`kind: "plain"`) and agents (`kind: "agent"`), the latest active first: by their
  newest row, else their creation. Each has `conversationKey`, `kind`, `revision` and
  `rewriteRevision`; `lastMessage`, the newest row the app shows (as in history), once there is
  one; a plain chat also has `createdAt` (epoch ms) and, once written, `title`. An agent has
  `createdAt`, its name as `title`, and `agent: { icon, instructions, description, model }`,
  `model` being `{ provider, model, effort }`. The list is how the app reads an agent's settings.
  An account with no message yet has revision 0. After a completed turn of an untitled plain chat,
  the account's Utility model writes its title (one line, at most 60 characters) from that turn's
  message and reply. The title raises the chat's revision, so the stream sends `changed` and the
  app reads the list again. A failed title call leaves the chat untitled, without a notice, until
  its next completed turn.
- `POST /api/conversations`: creates a plain chat and answers `{ conversationKey, createdAt }`.
  The chat is listed at once, empty, at revision 0. The assistant builds the key.
- `POST /api/agents` with `name`, `icon`, `instructions`, `description` and optionally `model`
  (`{ provider, model, effort }`): creates an agent and answers
  `{ conversationKey, createdAt }`, its chat's key. The agent is listed at once, empty, at
  revision 1, and the stream sends `changed`, so an open app reads the list again; an agent the
  assistant creates in a chat arrives the same way. Without `model` it stores the account's Main
  model at its creation, with Main's effort for it, else Medium when the model lists it, else the
  model's first effort.
  `name` and `instructions` are trimmed and must not be blank; `description`, one line of what
  the agent is for, is trimmed and must not be blank or hold a line break; `icon` is one of
  `bakery_dining`, `sell`, `fitness_center`, `savings`, `school`, `pets`, `music_note`,
  `lightbulb`, `code`, `flight`, `science`, `local_florist`; `model` is checked as a plain chat's
  send checks it.
  Anything else answers 400 and creates nothing.
- `PUT /api/agents/:conversationKey` with any of `name`, `icon`, `instructions`, `description`
  and `model`, at least one: changes them, checked as on create, and answers
  `{ conversationKey }`. A `model` replaces the stored one whole, its effort with it. A body with
  no field answers 400. The change raises the agent's revision, so the stream sends `changed` and
  the app reads the list again. Any conversation that is no agent of the account answers 404.
- `DELETE /api/conversations/:conversationKey`: deletes a plain chat or an agent with its history
  and summary, and answers `{ conversationKey }`. The Bella conversation cannot be deleted and answers 404 at
  once, like a conversation of another account. The delete waits behind a turn the chat is
  running.
- `GET /api/conversations/:conversationKey/messages`: the rows the app shows, oldest first, with
  `revision` and `rewriteRevision`. Messages and display rows (commands and their replies,
  notices, failure replies), never tool rows; each has `id`, `author`, `kind`, `channel`, `text`,
  `createdAt` and the app's `clientMessageId`. A user message with images also has `images`, in
  order, each `{ mediaId, mimeType }`: one with a `mediaId` downloads by it; one this conversation
  does not keep, and every image that came through Signal or Discord, is a placeholder without
  one. Its `text` is what the user typed, without the `[Image]` markers the server stores after it
  (one per image), so a message of images only has an empty `text`. A finished list's card is an
  assistant display row on the `app` channel with `listFinished: { name, total }` (absent on every
  other row), `createdAt` when the list was finished, and a plain `text` such as
  `Zakupy · 7/7 finished` for other readers; the app draws the card from `listFinished`. A list of
  the account gets it in the Bella conversation the first time a change (Bella's or the app's)
  leaves it with items, every one done, never again for that list, and it is sent to no other
  channel. A nagging reminder's done receipt is an assistant display row on the `app` channel with
  `reminderDone: { title }` (absent on every other row), `createdAt` when it was marked done, and a
  plain `text` such as `Confirm your interview · done`; the app draws the receipt from
  `reminderDone`. Without a cursor, the newest
  50 rows; `before=<id>`
  pages older rows, `nextBefore` names the next older page; `after=<id>` returns the rows after the
  newest one the app has, `nextAfter` names the next page. A client synced at or above
  `rewriteRevision` fetches with `after`; below it, a delete or a merged history changed rows it
  shows, and it reloads.
- `POST /api/conversations/:conversationKey/messages` with `clientMessageId`, `text`, optionally
  `images` (uploads to this conversation, as the upload answered them; `text` may then be empty)
  and, for a plain chat only, `model: { provider, model, effort }` (an agent's chat runs on the
  agent's model and names none): answers `{ clientMessageId }` once the
  assistant accepted the message, before the reply. The model applies to this turn of the plain
  chat only: the turn runs on its provider, Main on its model and effort, compaction on its model,
  and every other purpose, such as the connector specialist's, on that provider's saved preference for
  it, else the provider's default. The assistant answers 400 for a plain chat's send without
  `model`, for a provider it does not offer or cannot use now (its API key is missing, its login
  is not connected or expired; the error names the reason), a model that provider does not list
  or an effort the model does not support, and for a `model` sent to the
  Bella conversation, which runs on the account's model settings, or to an agent's chat. A failed turn of a plain chat
  answers the plain failure reply and leaves the account's provider as it is. A turn whose model
  the provider no longer lists when it starts, or whose effort the model no longer supports, runs
  no model, not even another one: it fails with a reply saying so. A repeated send
  with the same id is the same message and is answered the same, for as long as the assistant
  keeps the message's event: 30 days. A client that still holds a pending send after that looks
  for its `clientMessageId` in history before sending again. The reply appears in history. A
  command whose reply is confidential (`!ai-auth`, `!connector-auth`) gets no history row for the
  command or the reply: the reply arrives only as the stream's `reply` event. `!app` sent
  from the app answers with a plain stored reply. An
  image that was not uploaded by this account to this conversation, or is named with another type,
  and more than 10 images answer 400 and nothing is sent.
- `GET /api/conversations/:conversationKey/research`: `{ run }`, the latest research run of the
  conversation, by its start, or `null` before any.
- `POST /api/conversations/:conversationKey/research/cancel`: the assistant cancels the
  conversation's running research run on its lane and posts a notice in the chat; answers
  `{ run }` read after it, as the read answers. With no run running it answers
  `409 { error, code: "research-not-running" }`.
- `GET /api/reminders`: `{ reminders }`, the account's due nagging reminders, by first fire. A
  nagging reminder fires again every interval until it is stopped; it is due from its first fire
  until then, and not listed before. Each is `{ id, conversationKey, title, nextRunAt,
  firstFiredAt, snoozed }`: `id` the job's id, `conversationKey` the chat it delivers to (its
  agent's chat while that agent is listed, else the Bella conversation), `title` its short title,
  `nextRunAt` and `firstFiredAt` epoch ms, and `snoozed` true while its card is hidden until the
  next fire.
- `POST /api/reminders/:id/done`: stops the reminder, leaves its done receipt in its chat, and
  answers `{ reminders }` read after it, as the read answers.
- `POST /api/reminders/:id/snooze`: hides the reminder's card until its next fire, which clears
  it; the schedule stays. Answers `{ reminders }` read after it. An update of a reminder in chat
  replaces its id, so an action names an id from the latest read; any id that is no due reminder
  of the account answers `404 { "error": "Not found" }`, for done and snooze alike.
- `GET /api/models`: every provider a plain chat's or an agent's `model` may name, in the assistant's order, as
  `{ providers: [{ id, usable, reason?, models: [{ id, name, supportedEfforts }] }] }`. A provider
  that cannot be used now is listed with its models, `usable: false` and `reason`, the error a send
  to it answers. A send's `model` comes from this list: a usable provider, one of its models and
  one of that model's efforts.

Images:

- `POST /api/conversations/:conversationKey/media` with the image's bytes as the body and its type
  as `Content-Type` (`image/jpeg`, `image/png`, `image/webp` or `image/gif`): the gateway streams
  the bytes to the assistant, which checks the type, the size and that the bytes really are that
  format before it stores anything, and answers `{ id, mimeType }` for a send. A file over 5 MB
  answers 413, another type or content 415. Only this route takes a body over 64 KiB.
- `GET /api/conversations/:conversationKey/media/:mediaId`: the image's bytes with its type, for any
  session of the account. An image this conversation does not keep answers
  `410 { "error": "Gone" }`.
- The assistant keeps an image until the cleanup that deletes the files of images older than three
  compactions of the conversation, until its message is deleted, or until its plain chat is
  deleted. An image sent with a command is deleted at once: a command takes none. An image
  uploaded and never sent stays until its plain chat or agent is deleted; in the Bella
  conversation it stays. Images that came through Signal or Discord are never stored, and history
  shows them as placeholders.

Live stream, while the app is in the foreground:

- `GET /api/stream`: server-sent events of the signed-in account only, data as JSON. `check`:
  compare revisions now and stop showing typing; `changed`: `conversationKey`, `revision` and
  `rewriteRevision` of a conversation whose transcript changed; `typing`: `conversationKey` and
  `typing`, on when a turn of the conversation is requested and again when it starts running, and
  off when it completes, fails or is dropped, whatever channel its message came from; `deleted`:
  `conversationKey` of a plain chat or an agent that is gone; `reply`: `conversationKey` and `text` of a
  confidential reply (provider sign-in instructions, a connector sign-in link) to a message sent from
  the app, sent to app sessions' streams only. The app shows a `reply` once in its conversation as a
  message that is not in history: it is never stored or pushed, and is gone after a reload. It
  reaches only a stream open when it is ready; the user asks again for one that was missed.
  `step`: `conversationKey` and a tool call of the running reply turn as it starts, completes or
  fails; `lists` and `contacts`: the account's lists or contacts changed, and the app reads them
  again; `research`: `conversationKey` of a conversation whose research run changed;
  `reminders`: the account's due reminders changed (one fired, was snoozed or stopped, or was
  replaced by an update), and the app reads them again; `server`:
  the server's update changed, sent to every account, and the app reads `GET /api/server` again.
  A `ping` event every 25 seconds keeps an idle stream open; the app, Android and the PWA alike,
  answers it, and the opening `check`, with `POST /api/stream/ack`. After a `changed` the app fetches
  history. The stream belongs to the session that opened it: once that session ends (logout, a
  new password, expiry) the stream closes at its next event or ping. An account holds four
  streams at most: a fifth ends its oldest.
- The stream opens with `check`, so the app compares revisions for whatever changed while it was
  away. During a running turn `check` is followed by `typing` and the latest state of each of the
  turn's tool calls so far; nothing else replays. Within one conversation the live events come in
  the order they happened: a `changed` after typing goes off already includes the reply.
- The gateway holds one stream from the assistant for every account (`GET /internal/stream`,
  lines of JSON with the account id). When it drops, the gateway sends `check` to every open
  stream, connects again after 2 seconds, and sends `check` again once it is back.
- While that stream is open, the gateway tells the assistant which accounts have an app stream
  open (`POST /internal/presence` with `{ accountIds }`, the whole set): on each connection, and
  when an account's first app stream starts counting or its last one stops. A failed report is
  sent again after 2 seconds until one succeeds. Every stream is an app session's, the PWA's
  included, and counts only for 40 seconds after its last ack (`POST /api/stream/ack` acks the
  stream of the request's session): a phone that lost its network sends no close, and an app build
  that never acks counts as absent. The assistant keeps it in memory: when the stream drops, or the
  assistant restarts, every account reads closed until the next report.

A conversation of another account answers `404 { "error": "Not found" }`, exactly like one that
does not exist, for reading, sending, deleting, uploading, downloading, changing an agent and
reading or cancelling research. The gateway checks ownership in the assistant's conversation
registry (`findOwnedConversation` in `@bellaclaw/database`); the assistant checks it again on a
send, a delete, an agent's change and a research cancel.

A plain chat is a side conversation of the app: web tools and connector tools (the connectors that set
`plainChats: true`; `vault` and `logs` stay closed), no memory, reminders, schedules, calendars, automations or settings, and `!` messages
are plain text there. Its persona is the account's setting for all plain chats: Bella's persona,
Bella's persona followed by the chats text, the chats text alone, or none when Bella's persona is
off and the chats text is empty. The Bella conversation always speaks with Bella's persona.

An agent's chat is a conversation of its own that runs as the Bella conversation does, with
Bella's persona, memory and tools, plus the agent's name and instructions, on the agent's model.
It lives in the app only. Every turn of the Bella conversation or of an agent's chat knows the
account's other agents by name and description, and an agent's chat knows Bella too.

Personality:

- `GET /api/personality`: `{ bellaPersona, plainChatsUseBellaPersona, plainChatsPersona }`.
- `PUT /api/personality` with any of those fields, at least one: changes them and answers the new
  settings. `bellaPersona` must not be blank, and its `{{config.<key>}}` placeholders must name
  settings and still resolve, nested ones included, with the account's settings after the change;
  any other text, `{{commands}}` included, stays as written. A change to any setting that leaves
  them unresolvable is refused. `plainChatsPersona` may be empty. An invalid change answers 400 and changes nothing. Values are
  trimmed.

A change of the model or the personality runs the same checks and provider verification as asking
BellaClaw in chat.

Server, for the Settings row that updates the server as `!update` does
(see [Self-Update](deployment.md#self-update)):

- `GET /api/server`: `{ canUpdate, commit?, update? }`. `canUpdate` is true when an activated chat
  may send `!update`, which for an account means `BELLACLAW_ACTIVATION_TOKEN` is set; without it
  the answer is `{ canUpdate: false }` and the app shows no row. `commit` is the running commit,
  7 characters. `update` is the latest run the Update button
  started, for the whole server, absent before the first: `{ runId, text, state, outcome,
  updatedAt }`, `text` its latest step, `state` `running` until the run ends and then `done` or
  `failed`, `outcome` the step in a few words, `updatedAt` epoch ms. It survives the restart the
  update causes, so an app opened afterwards shows the outcome.
- `POST /api/server/update`: starts an update and answers as `GET` does, its `update` the new run
  at `Checking for an update.` (`running`, `checking`). While the button's run is `running`, it
  starts nothing and answers that run, unless that run has been quiet for 30 minutes. Without the updater the run fails at once (`failed`,
  `unavailable`). 403 when `canUpdate` is false.
- The updater's steps of a button run go only to this row, never to a chat, and each one sends
  `server` on the stream. A `!update` from a chat does not show here.

## The PWA

The PWA, the installable web app for phones, holds an app session in a cookie instead of a bearer
token. It is an app session like the Android app's, with its own device id: its stream gets
`reply`, counts toward presence and ends the session's older stream, and a new password set
through a login link ends it.

- Every request of the PWA carries `X-BellaClaw-Client: pwa`, the stream and images included, which
  it reads with `fetch`. The header names the carrier, and a browser cannot add it across sites
  without a preflight, which the gateway does not answer.
- Register, login and link login with the header answer with the account, without
  `token`, and set the cookie `__Host-bellaclaw_app` (`HttpOnly; Secure; SameSite=Strict;
  Path=/`). No script reads it.
- The session ends 90 days after its last request. Each request moves the end, and the cookie's
  `Max-Age` with it.
- A write needs `Origin` equal to the public URL.
- Every `/api` request of the PWA, reads included, whose `Sec-Fetch-Site` is present and not
  `same-origin` answers 403.
- `POST /api/logout` unregisters the session's device as the app's logout does, ends the session,
  clears the cookie and answers `Clear-Site-Data: "cache", "storage"`.
- `/api/me`, register, login and link login answer the PWA with `vapidPublicKey` too, the
  assistant's VAPID public key for the browser's subscribe, read from the assistant on each answer;
  absent while Web Push is off or the assistant cannot be reached. The page reads `/api/me` on
  every start, so it needs no request of its own. The app's answers never carry it.
- An expired PWA session is deleted and its device unregistered where the gateway meets it: a
  request with a PWA cookie and no live session, and every new session (register, login, link
  login), which sweeps all expired PWA sessions. A session whose device the assistant cannot
  unregister stays until the next sweep. A browser that never comes back, while no one signs in,
  keeps its device until then.

One session serves a request, never a mix:

1. A bearer token or `X-BellaClaw-Client: app`: the app's session. Cookies are ignored.
2. Else `X-BellaClaw-Client: pwa`: the PWA's cookie.
3. Else no session: the cookie is ignored, and register, login and link login answer
   `400 { "error": "Unknown client" }`.

A request that starts a session gets one of the same kind.

### Serving

The gateway bundles the PWA in memory when it starts (`src/clients.ts`). `bun run dev` bundles
again on every page load.

| Path | Answer |
| --- | --- |
| `/api/…` | The API |
| Anything else, `/app` included | The PWA: its page, or one of its files |
| A missing path whose last segment has a file extension | 404 |

- Bundled assets carry a content hash in their names and are cached for good
  (`Cache-Control: public, max-age=31536000, immutable`).
- The pages, the service worker `/sw.js`, the icons under `/icons/` and the fonts under `/fonts/`
  keep their names and answer `Cache-Control: no-cache`. The manifest's icons and the CSS's fonts
  use these fixed paths. Bun would inline a font from the CSS as a `data:` URL, which the CSP
  refuses.
- Every PWA answer, the page, assets, manifest, icons, fonts and service worker included, carries:

  ```text
  default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; font-src 'self';
  connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none';
  frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types bellaclaw-sw
  ```

  The page's one Trusted Types policy, `bellaclaw-sw`, makes only the service worker's URL. The
  PWA has no inline script or style and builds no markup from strings; a test fails when its
  source has `innerHTML`, `eval`, a `style` attribute or the like.

### Service Worker

The page registers `/sw.js` with `updateViaCache: "none"`. The worker:

- precaches the build's files and the page at `/`, in a cache named after the build;
- answers the PWA's page loads with its build's cached page, and every other same-origin request
  outside `/api` from the app's caches, this build's before the others, falling back to the network
  when the cache was cleared;
- deletes no cache when it activates or an install fails: a page loaded from the old build during
  the switch still gets its files. It deletes the app's other caches when it answers a page load
  from its own cache and no newer worker is installing or waiting;
- leaves `/api` and other origins to the network, uncached;
- shows a notification for every push (a browser may stop a worker's push subscription when one
  shows none). The payload is checked against `SAppPush`: the title is BellaClaw for the Bella
  conversation, the payload's `title` (the bot's name) for an agent's chat and Chats for a plain
  chat, the body is the text without Markdown marks, and the
  tag is the chat, so a chat holds one notification, which a new push replaces and announces again.
  A payload it cannot read shows "New message" under BellaClaw. Nothing of the payload is markup;
- on a notification's click, opens its chat: in an open PWA window, which it focuses and tells
  the chat by `postMessage`, or in a new window at `/?chat=<id>`, a path of its own origin, which
  the page replaces with `/` and puts the chat in front with the drawer closed;
- on `pushsubscriptionchange`, registers the new subscription with `PUT /api/device` (subscribing
  again with the old one's key when the browser gave none). That is the worker's one `/api`
  request, its own, never a page's fetch it answers.

A new build installs a new worker, which waits. The page then shows "A new version is ready" with
Reload, which lets the new worker take over and loads the page again.

Sign-out unsubscribes the browser from push and closes its notifications, clears the page's
`localStorage` and the worker's caches itself too, for a browser that ignores `Clear-Site-Data`,
then loads the page again. A session the server ends (a 401) does the same, except while a login
link waits: then the site data is cleared and the page stays, for the link's signed-out step. A 401
on a signed-out page's first `/api/me` only shows sign-in. The PWA keeps only the
theme mode, whether the install offers and the notification ask were dismissed, and per chat the id
of the research run whose Done pill was dismissed last in `localStorage`; nothing else about the
account or its chats.

### Notifications

No push reaches a browser while the account has an app stream that counts toward presence, the
PWA's included: the assistant skips the push then, as for the Android app. The page also closes the notifications of
the chat it shows. The Android app additionally drops a push for the chat on its screen; the
worker shows every push, which Safari requires.

- Only a tap subscribes, as the browser prompts only then. The ask shows under a chat's bar after
  a reply arrived on this page, never on its first load, while notifications are off and the
  browser never asked. Turn on prompts, subscribes with the VAPID key and registers the
  subscription. Not now hides the ask for good.
- A turn-on that fails leaves notifications Off and shows why, under the Settings row and in the
  ask, which then stays. The text names the step that failed (finding the service worker,
  subscribing, registering with the server) and gives the browser's own error, or the server's. Turn-on looks the service worker up without waiting for one to activate, and a
  subscribe the browser has not answered in 15 s fails as subscribing. A subscription that arrives
  later is registered at the next session start, which registers whatever subscription it finds.
  A tap tries again.
- Settings has a Notifications row: On or Off, which a tap turns the other way (Off unsubscribes
  and unregisters the device); Blocked in the browser's site settings; or Not available here,
  without push in the browser, without a VAPID key, or after the gateway refused the endpoint.
- On iPhone outside the Home Screen, where Safari has no push, the ask's Turn on and the row open
  the Add to Home Screen steps instead.
- Every session start with the permission granted registers the subscription again, as the
  Android app does its FCM token; a subscription made with another VAPID key is replaced first.

The account's models and personality live in memory only: read from `/api/model` and
`/api/personality` when a session starts, and dropped when it ends.

### Reading a Chat

The PWA reads chats as the Android app does: the drawer lists them, an item opens its chat, and
after sign-in the BellaClaw chat is in front. Back closes the drawer, then goes from a plain chat to
BellaClaw.

- The live stream is read with `fetch` and a stream reader, not `EventSource`, so it carries the
  header. While the page is in the foreground it stays open, and on `check` or a reconnect the PWA
  reads the chats, their rows and the lists again. It answers each `check` and `ping` with
  `POST /api/stream/ack`, as the Android app does, so an open page counts toward presence and gets
  no push.
- An image is fetched with the header and shown from a `blob:` URL. The URL is revoked when its row
  or the image viewer goes. No `<img>` points at `/api`.
- Message text is parsed into nodes, never markup. A link gets an `href` only when it is `http:` or
  `https:`, and opens in a new tab with `rel="noopener noreferrer"`.
- Messages, images, what was read and the lists swiped away live in memory only. The first chat
  list a page reads counts as seen, so nothing is unread after a load: a chat turns unread when it
  changes while the page is open and its screen is not. A swiped finished list comes back after a
  reload.
- While the server cannot be reached and the session is not known yet, the page shows the network
  error.

### Writing in a Chat

The PWA writes as the Android app does: the composer, the `!` commands palette, `@` mentions of the
account's contacts, up to 10 images per message, New chat in the drawer, and a plain chat's model
picker.

- Picked images come from a plain file input that accepts several JPEG, PNG, WebP and GIF files, or
  from a paste into the composer. The composer is a `contenteditable`: iOS offers Paste for a copied
  photo only in rich text. Pasted text goes in plain.
  The page refuses another type or one over 5 MB before any request, and drops those past 10 for
  the message. It shows each picked image from a `blob:` URL revoked when it goes, and uploads the
  bytes with `fetch` to `POST /api/conversations/:key/media`, one after another in pick order,
  never a form post. The upload's bytes stay in memory, so
  the stored row shows without a download.
- A send shows at once as Sending…, then Not sent with the server's text for a 400, 413 or 415. A
  tap sends it again with the same client message id; an image already uploaded is not uploaded
  again.
- A new chat is created by its first send. Until then it makes no request.
- Drafts, picked images, pending sends, each plain chat's model and the model used last live in
  memory only, and go with a reload. Nothing of them is stored in the browser.
- Back closes an open sheet first: the model picker, the role editor on Models and the Add to Home
  Screen sheet each push a history entry of their own on the screen's.
- The chat screen fits the visual viewport, so the composer stays above the keyboard on iPhone too,
  and the conversation keeps its bottom row in view when the viewport or the composer changes.

### Lists

The list pill in the BellaClaw chat opens the lists screen on its list, as in the Android app:
tick, add, edit in place, swipe to delete and drag to reorder an item, rename or delete the list,
and switch lists with the chips.

- A change shows at once and goes to `POST /api/lists/changes`, one request at a time, reads
  included. The answer replaces the lists. A refused or failed change is undone, its error shows
  under the progress, and the lists are read again. `check` and `lists` on the stream read them
  again too.
- Dragging uses pointer events on the row's handle, which has `touch-action: none`, so the page
  never scrolls under a drag.
- The menu and its dialogs are a history entry, so Back closes them first.
- The screen fits the visual viewport, as the chat does, so on iPhone the keyboard leaves the top
  bar in place, and a focused row the keyboard would cover scrolls into view. Personality,
  sign-in, registration and the login-link screen fit it too.
- The screen closes when no list is left to show.
- Lists live in memory only, like messages.

### Research

The research pill in the BellaClaw chat sits under the list pill, and in a bot's chat under its
bar, as in the Android app; each chat shows its own run, a plain chat none: a strip
while a research runs, a tap unwraps it into a card with its steps and Cancel research, and once
the run completes a Done pill whose tap scrolls to the answer and that × or a swipe dismisses.

- A chat's run is read from `GET /api/conversations/:conversationKey/research` with its
  conversation's key once the list names it, on `check` (every such chat) and on a `research` of
  that conversation from the stream. A run that completed without its answer row is read again
  when its conversation changes. Cancel posts
  `POST /api/conversations/:conversationKey/research/cancel` and shows Stopping… until the run
  ends; a refused cancel reads the run again.
- Per chat, the id of the run whose Done pill was dismissed last is kept in `localStorage`, so that
  pill stays away after a reload; a newer run shows. Sign-out clears it with the rest.

## Facts

`GET /api/facts`: the live facts BellaClaw remembers about the account (none forgotten or
replaced), as `{ nodes, links }`, nodes by id.

- A node is `{ id, text, createdAt, essential, x, y, z }`. `createdAt` is epoch ms. `essential` is
  true for a fact the assistant keeps in mind in every turn, false for one it recalls only when a
  message is about it. A fact not classified yet is essential, as the assistant treats it.
- `x`, `y`, `z` place the fact in the cloud, whatever the number of facts: an upright ellipsoid
  centred on the origin, 1.5 times as high as it is wide and deep, every fact within
  `x² + (y / 1.5)² + z² < 1`; a single fact sits at the origin. The facts fill it evenly out to its
  edge, so no lone fact sets the scale. A client only rotates, projects and scales. Linked facts sit
  close together, and no two facts share a spot. The same facts always get the same places; one
  fact more or less moves the others little.
- A link is `{ source, target }`, fact ids with `source < target`: a fact and one of its three
  nearest neighbours by embedding similarity, within the assistant's memory search cutoff. One per
  pair.
- The links and places take seconds for thousands of facts; the gateway computes them off its
  event loop.

`DELETE /api/facts/:factId`: the assistant forgets the fact, as the forget-memory tool does
(`memory.facts.forget.requested` on the account's owner lane), and answers `{ factId }`. Other
facts' links and places may change with it: read `GET /api/facts` again.

- `400 { "error": "Invalid fact id" }`: the id is not a positive integer.
- `404 { "error": "Not found" }`: the id is no live fact of the account: another account's, one
  already forgotten, or one replaced meanwhile.
- `400 { error }` with the assistant's message: the forget failed, or waited 240 seconds behind the
  memory's work. Then the forget stays queued and still runs.
- `502`: the assistant cannot be reached.

## Deleting a Message

`DELETE /api/messages/:messageId`: the gateway asks the assistant to delete the message. The
assistant publishes `conversation.message.delete.requested`, and the conversation service answers
with `conversation.message.deleted`.

Deleting a message also removes:

- the tool rows that produced it, when it is an assistant reply
- facts distilled from it

It does not change:

- the compaction summary, which may still describe older conversation
- stored image files

## Security

Exposed:

- The gateway on `127.0.0.1:8988`, published to the internet only through the reverse proxy.

Not exposed:

- The assistant's internal listener (`BELLACLAW_INTERNAL_API_PORT`, default `3081`). In Compose it
  is only on the Compose network. Outside Compose it binds `127.0.0.1`.
- The log viewer.

The gateway reads message history, the conversation registry and facts directly from the
assistant's libSQL/Turso database and never writes to it. Every change goes through the internal listener, which has a few fixed
endpoints and requires `Authorization: Bearer BELLACLAW_GATEWAY_SECRET`.

The secret also signs link tokens. Anyone who has it can create links for any chat and call the
internal listener. Rotating it invalidates unused links.

State:

| Data | Location |
| --- | --- |
| Accounts, password hashes, app sessions (the app's and the PWA's, each with its device id), chat links, used link tokens | Gateway SQLite file, `BELLACLAW_GATEWAY_DB_PATH` |
| Messages, facts, settings | Assistant database |
| App devices: FCM token or Web Push endpoint, and RFC 8291 key material | Assistant database, `app_devices` |
| FCM service-account key | Assistant only, `BELLACLAW_FCM_CREDENTIALS_PATH` |
| VAPID key pair | Assistant only, `BELLACLAW_VAPID_KEY_PATH` |
| Images uploaded from the app | Assistant's data volume, `BELLACLAW_APP_MEDIA_DIR`, listed in the assistant database |

PWA sessions last 90 days from the last request; the app's bearer sessions last until logout. An
expired PWA session is deleted, with its device, when the gateway next meets it (see
[The PWA](#the-pwa)). Only a hash of each session token is stored. After five failed logins, a
username is locked for 15 minutes.

Every answer carries `Cross-Origin-Opener-Policy: same-origin`,
`Cross-Origin-Resource-Policy: same-origin`, a `Permissions-Policy` that turns off camera,
microphone, geolocation and the other powerful features no page uses, `X-Content-Type-Options:
nosniff`, `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer`. With an HTTPS public URL it
also carries `Strict-Transport-Security: max-age=63072000`. Every `/api` answer
also carries `Cache-Control: no-store` and `Content-Security-Policy: default-src 'none';
frame-ancestors 'none'; sandbox`, so an API address opened as a page runs nothing. Every PWA
answer carries the PWA's own policy; see [Serving](#serving).

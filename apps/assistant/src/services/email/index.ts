import {
  EEventType,
  EMailboxStatus,
  emailContactsTable,
  mailboxesTable,
} from "@bellaclaw/database";
import { AsyncQueue, createLogger, type TOption } from "@bellaclaw/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { FetchMessageObject, ImapFlow } from "imapflow";
import { AgentHarness } from "../ai/agent-harness";
import type { TAgentRunResult } from "../ai/agent-harness/types";
import { DatabaseConnector, type TDatabaseHandle } from "../database";
import { commandFailed, ESubscriptionMode, EventBus, type TEventContext } from "../events";
import type { TEvent, TEventPayloads } from "../events/catalog";
import { IdentityService } from "../identity";
import { EIdentityLinkOwner } from "../identity/schema";
import { SettingsService } from "../settings";
import { EConfigKey } from "../settings/schema";
import { EmailCredentialStore } from "./credentials";
import { checkLogin, messageOf, type TMailboxLogin } from "./login";
import {
  addressesOf,
  EMAIL_CONTACT_NOT_FOUND,
  listMail,
  MAILBOX_NOT_CONNECTED,
  MailError,
  markRead,
  readMail,
  readTaskMail,
  searchMail,
  type TMail,
  type TMailPage,
  type TMailQuery,
  type TTaskMail,
} from "./mail";
import { checkOwnerMail, isAutoSubmitted } from "./owner-mail";
import { composeMail, saveSentCopy, sendMail } from "./send";
import { failedTaskNotice, interruptedTaskNotice, taskDelivery, taskPrompt } from "./task";
import { MailboxWatcher } from "./watcher";

export {
  formatAddresses,
  MAILBOX_NOT_CONNECTED,
  MailError,
  SEND_UNCERTAIN,
  type TMailAddress,
  type TMailPage,
  type TMailSummary,
} from "./mail";

type TMailbox = typeof mailboxesTable.$inferSelect;

// an entry of the owner's address book for mail
type TEmailContact = { name: string; address: string };

// the line the send consumer appends to a mail while email.aiFooter is on
export const AI_FOOTER = "This email was written by an AI assistant.";

// the inbox the watcher takes the owner's mail from
const INBOX = "INBOX";

function changed(mailbox: TMailbox): TEventPayloads[EEventType.EmailMailboxChanged] {
  return {
    ownerKey: mailbox.ownerKey,
    mailbox: {
      id: mailbox.id,
      address: mailbox.address,
      ownerAddresses: mailbox.ownerAddresses,
      imapHost: mailbox.imapHost,
      imapPort: mailbox.imapPort,
      smtpHost: mailbox.smtpHost,
      smtpPort: mailbox.smtpPort,
      user: mailbox.user,
      status: mailbox.status,
    },
  };
}

// Bella's own mailbox of each owner: its settings, its password and the login that proves it
export class EmailService {
  private static _instance: TOption<EmailService>;
  private credentials = new EmailCredentialStore();
  private logger = createLogger("EMAIL");
  private ai = AgentHarness.instance;
  // the running inbox watchers, by mailbox id; empty until startWatching
  private watchers = new Map<string, MailboxWatcher>();
  private watching = false;
  // NOTE: one start or stop of watchers at a time, so two never race over the same mailbox
  private watcherChanges = new AsyncQueue();
  // how long after SMTP accepts a mail the Sent folder is checked for the provider's own copy
  private sentCopyDelayMs = 5_000;

  private constructor() {}

  public static get instance() {
    if (!EmailService._instance) {
      EmailService._instance = new EmailService();
    }

    return EmailService._instance;
  }

  public setup(): void {
    const bus = EventBus.instance;

    // NOTE: a new host, port or user is a new mailbox: a new id, no password, no cursor, so a
    // password never reaches a server it was not entered for. The address and the owner's
    // addresses change in place. A new mailbox gets the owner a notice written here, not by the
    // model, naming the servers the password will go to; a change in place of the address or the
    // owner's addresses gets one naming them, as they decide whose mail runs as a task
    bus.subscribe({
      consumer: "email",
      type: EEventType.EmailMailboxSetRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: async (event, ctx) => {
        const { ownerKey, ...settings } = event.payload;
        const resolved = await IdentityService.instance.resolve(ownerKey);
        const replaced = await this.answer(event, ctx, () =>
          ctx.complete(async (tx, emit) => {
            const where = eq(mailboxesTable.ownerKey, ownerKey);
            const existing = await tx.select().from(mailboxesTable).where(where).get();
            const now = new Date();

            if (
              existing !== undefined &&
              existing.imapHost === settings.imapHost &&
              existing.imapPort === settings.imapPort &&
              existing.smtpHost === settings.smtpHost &&
              existing.smtpPort === settings.smtpPort &&
              existing.user === settings.user
            ) {
              const { address, ownerAddresses } = settings;
              await tx
                .update(mailboxesTable)
                .set({ address, ownerAddresses, updatedAt: now })
                .where(where);
              emit(
                EEventType.EmailMailboxChanged,
                changed({ ...existing, address, ownerAddresses, updatedAt: now }),
                undefined,
                undefined,
              );

              if (
                resolved !== undefined &&
                (existing.address !== address ||
                  existing.ownerAddresses.join(", ") !== ownerAddresses.join(", "))
              ) {
                const chatId = resolved.conversationKey;
                let tasks = "I take no mail as your tasks.";

                if (ownerAddresses.length > 0) {
                  tasks = `I take mail from ${ownerAddresses.join(", ")} as your tasks.`;
                }

                emit(
                  EEventType.NoticeReady,
                  {
                    chatId,
                    text: `My mailbox address is now ${address}. ${tasks} If you did not ask for this, tell me in chat.`,
                  },
                  undefined,
                  chatId,
                );
              }

              return undefined;
            }

            const mailbox: TMailbox = {
              id: Bun.randomUUIDv7(),
              ownerKey,
              ...settings,
              status: EMailboxStatus.AwaitingPassword,
              uidValidity: null,
              lastUid: null,
              createdAt: now,
              updatedAt: now,
            };
            await tx.delete(mailboxesTable).where(where);
            await tx.insert(mailboxesTable).values(mailbox);
            emit(EEventType.EmailMailboxChanged, changed(mailbox), undefined, undefined);

            if (resolved !== undefined) {
              const chatId = resolved.conversationKey;
              emit(
                EEventType.NoticeReady,
                {
                  chatId,
                  text: `My mailbox ${mailbox.address} is now set to IMAP ${mailbox.imapHost}:${mailbox.imapPort} and SMTP ${mailbox.smtpHost}:${mailbox.smtpPort}, login ${mailbox.user}. Send !email-auth PASSWORD to connect it. If you do not recognise these servers, send nothing.`,
                },
                undefined,
                chatId,
              );
            }

            return existing?.id;
          }),
        );

        if (replaced !== undefined) {
          await this.credentials.delete(replaced);
        }
      },
    });
    // NOTE: logs in before it saves, so a wrong password is never stored. The first login sets
    // the inbox cursor to UIDNEXT - 1: only mail arriving after it counts. A later login keeps
    // the cursor unless the inbox's UIDVALIDITY changed
    bus.subscribe({
      consumer: "email",
      type: EEventType.EmailAuthSaveRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: (event, ctx) =>
        this.answer(event, ctx, async () => {
          const { ownerKey, password } = event.payload;
          const mailbox = await this.mailbox(ownerKey);

          if (mailbox === undefined) {
            throw new Error("No mailbox is set up yet");
          }

          const inbox = await checkLogin({ ...mailbox, password });

          await this.credentials.save(mailbox.id, password);
          await ctx.complete(async (tx, emit) => {
            let { uidValidity, lastUid } = mailbox;

            if (lastUid === null || uidValidity !== inbox.uidValidity) {
              uidValidity = inbox.uidValidity;
              lastUid = inbox.uidNext - 1;
            }

            const updatedAt = new Date();
            const status = EMailboxStatus.Connected;
            await tx
              .update(mailboxesTable)
              .set({ status, uidValidity, lastUid, updatedAt })
              .where(eq(mailboxesTable.id, mailbox.id));
            emit(
              EEventType.EmailMailboxChanged,
              changed({ ...mailbox, status, uidValidity, lastUid, updatedAt }),
              undefined,
              undefined,
            );
          });
        }),
    });
    // NOTE: one attempt, never repeated: a send that may have reached the server is answered with
    // SEND_UNCERTAIN, and a pending send dies as abandoned at boot. The Sent copy is made after
    // the answer, so the requester never waits for it, and never fails or repeats the send
    bus.subscribe({
      consumer: "email",
      type: EEventType.EmailSendRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: async (event, ctx) => {
        const { ownerKey, to, cc, subject, text, inReplyTo, references } = event.payload;
        const sent = await this.answer(event, ctx, async () => {
          const { mailbox, login } = await this.connected(ownerKey);
          const settings = await SettingsService.instance.getAll(ownerKey);
          let body = text;

          if (settings[EConfigKey.EmailAiFooter] === "true") {
            body = `${text}\n\n-- \n${AI_FOOTER}\n`;
          }

          const mail = await composeMail({
            from: {
              name: settings[EConfigKey.AiInstructionsAssistantName],
              address: mailbox.address,
            },
            to,
            cc,
            subject,
            text: body,
            inReplyTo,
            references,
          });
          const recipients = [...to, ...cc].map(({ address }) => address);
          const refused = await sendMail(
            login,
            { from: mailbox.address, to: recipients },
            mail.raw,
          );
          await ctx.complete(async (_tx, emit) => {
            emit(
              EEventType.EmailSent,
              { ownerKey, messageId: mail.messageId, recipients, refused },
              undefined,
              undefined,
            );
          });
          return { login, mail };
        });

        if (sent === undefined) {
          return;
        }

        await Bun.sleep(this.sentCopyDelayMs);

        try {
          await saveSentCopy(sent.login, sent.mail);
        } catch (error) {
          this.logger.warning(`The Sent copy of a mail was not saved: ${messageOf(error)}`);
        }
      },
    });
    // NOTE: an address is kept lowercase, one entry per address; saving a known address renames it
    bus.subscribe({
      consumer: "email",
      type: EEventType.EmailContactUpdateRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: (event, ctx) =>
        this.answer(event, ctx, () =>
          ctx.complete(async (tx, emit) => {
            const { ownerKey } = event.payload;
            const address = event.payload.address.toLowerCase();

            if (event.payload.op === "save") {
              const { name } = event.payload;
              const now = new Date();
              await tx
                .insert(emailContactsTable)
                .values({
                  id: Bun.randomUUIDv7(),
                  ownerKey,
                  name,
                  address,
                  createdAt: now,
                  updatedAt: now,
                })
                .onConflictDoUpdate({
                  target: [emailContactsTable.ownerKey, emailContactsTable.address],
                  set: { name, updatedAt: now },
                });
            } else {
              const deleted = await tx
                .delete(emailContactsTable)
                .where(
                  and(
                    eq(emailContactsTable.ownerKey, ownerKey),
                    eq(emailContactsTable.address, address),
                  ),
                )
                .returning({ id: emailContactsTable.id });

              if (deleted.length === 0) {
                throw new MailError(EMAIL_CONTACT_NOT_FOUND, `No email contact ${address}`);
              }
            }

            const contacts = await this.listContacts(tx, ownerKey);
            emit(EEventType.EmailContactsChanged, { ownerKey, contacts }, undefined, undefined);
          }),
        ),
    });
    // NOTE: the address's mailbox moves to the account with its id, so its password follows.
    // Where the account has a mailbox already, the account's stays and the address's goes with its
    // password. The password is deleted after the commit: a crash in between leaves it under an
    // id no row has. The address's email contacts move too
    bus.subscribe({
      consumer: "email",
      type: EEventType.IdentityLinkQuiet,
      mode: ESubscriptionMode.Durable,
      backoffMs: [1_000, 5_000],
      handler: async (event, ctx) => {
        const { chatKey, ownerKey } = event.payload;
        const dropped = await ctx.complete(async (tx, emit) => {
          const addressMailbox = await tx
            .select({ id: mailboxesTable.id })
            .from(mailboxesTable)
            .where(eq(mailboxesTable.ownerKey, chatKey))
            .get();
          const accountMailbox = await tx
            .select({ id: mailboxesTable.id })
            .from(mailboxesTable)
            .where(eq(mailboxesTable.ownerKey, ownerKey))
            .get();
          let droppedId: TOption<string>;

          if (addressMailbox !== undefined && accountMailbox === undefined) {
            await tx
              .update(mailboxesTable)
              .set({ ownerKey })
              .where(eq(mailboxesTable.id, addressMailbox.id));
          } else if (addressMailbox !== undefined) {
            await tx.delete(mailboxesTable).where(eq(mailboxesTable.id, addressMailbox.id));
            droppedId = addressMailbox.id;
          }

          // NOTE: merged by address: where the account knows an address, its entry stays
          await tx
            .delete(emailContactsTable)
            .where(
              and(
                eq(emailContactsTable.ownerKey, chatKey),
                inArray(
                  emailContactsTable.address,
                  tx
                    .select({ address: emailContactsTable.address })
                    .from(emailContactsTable)
                    .where(eq(emailContactsTable.ownerKey, ownerKey)),
                ),
              ),
            );
          await tx
            .update(emailContactsTable)
            .set({ ownerKey })
            .where(eq(emailContactsTable.ownerKey, chatKey));
          emit(
            EEventType.IdentityLinkMoved,
            { ...event.payload, owner: EIdentityLinkOwner.Email },
            undefined,
            undefined,
          );
          return droppedId;
        });

        if (dropped !== undefined) {
          await this.credentials.delete(dropped);
        }
      },
    });
    // NOTE: the watchers follow the mailboxes: a changed mailbox's watcher starts again, as its
    // password may have changed; a dropped one's stops; a moved one's keeps running
    bus.subscribe({
      consumer: "email-watch",
      type: EEventType.EmailMailboxChanged,
      mode: ESubscriptionMode.Live,
      backoffMs: [],
      handler: (event) => this.syncWatchers(event.payload.mailbox.id),
    });
    bus.subscribe({
      consumer: "email-watch",
      type: EEventType.IdentityLinkMoved,
      mode: ESubscriptionMode.Live,
      backoffMs: [],
      handler: async (event) => {
        if (event.payload.owner === EIdentityLinkOwner.Email) {
          await this.syncWatchers(undefined);
        }
      },
    });
    // NOTE: a consumer of its own, since a task run waits for its sends on the email consumer.
    // Retried while the mail cannot be read; after the checkpoint a run never repeats
    bus.subscribe({
      consumer: "email-task",
      type: EEventType.EmailTaskReceived,
      mode: ESubscriptionMode.Durable,
      backoffMs: [5_000, 30_000, 120_000],
      handler: (event, ctx) => this.runTask(event, ctx),
    });
  }

  // starts a watcher for each connected mailbox; called once the bus has started
  public startWatching(): Promise<void> {
    this.watching = true;
    return this.syncWatchers(undefined);
  }

  // stops every watcher, for shutdown
  public stopWatching(): Promise<void> {
    return this.watcherChanges.enqueue(async () => {
      this.watching = false;
      await Promise.all([...this.watchers.values()].map((watcher) => watcher.stop()));
      this.watchers.clear();
    });
  }

  // a watcher for each connected mailbox with a password, and none for any other; restarted: a
  // mailbox whose watcher starts again
  private syncWatchers(restarted: TOption<string>): Promise<void> {
    return this.watcherChanges.enqueue(async () => {
      if (!this.watching) {
        return;
      }

      try {
        if (restarted !== undefined) {
          await this.watchers.get(restarted)?.stop();
          this.watchers.delete(restarted);
        }

        const connected = await DatabaseConnector.instance.run((db) =>
          db
            .select()
            .from(mailboxesTable)
            .where(eq(mailboxesTable.status, EMailboxStatus.Connected)),
        );
        const ids = new Set(connected.map(({ id }) => id));

        for (const [id, watcher] of this.watchers) {
          if (!ids.has(id)) {
            await watcher.stop();
            this.watchers.delete(id);
          }
        }

        for (const mailbox of connected) {
          const password = await this.credentials.read(mailbox.id);

          if (this.watchers.has(mailbox.id) || password === undefined) {
            continue;
          }

          const { id } = mailbox;
          this.watchers.set(
            id,
            new MailboxWatcher(
              id,
              { ...mailbox, password },
              {
                catchUp: (imap) => this.catchUp(id, imap),
                loginRefused: () => this.loginRefused(id),
              },
            ),
          );
        }
      } catch (error) {
        this.logger.error(`The mailbox watchers were not updated: ${messageOf(error)}`);
      }
    });
  }

  // takes the inbox's mail above the cursor, oldest first
  private async catchUp(mailboxId: string, imap: ImapFlow): Promise<void> {
    const mailbox = await this.mailboxById(mailboxId);
    const inbox = imap.mailbox;

    if (
      mailbox === undefined ||
      mailbox.status !== EMailboxStatus.Connected ||
      mailbox.lastUid === null ||
      inbox === false
    ) {
      return;
    }

    const uidValidity = Number(inbox.uidValidity);
    let cursor = mailbox.lastUid;

    // NOTE: a new UIDVALIDITY renumbered the inbox: the cursor starts again at its end, as the
    // first login set it
    if (uidValidity !== mailbox.uidValidity) {
      cursor = inbox.uidNext - 1;
      await DatabaseConnector.instance.run((db) =>
        db
          .update(mailboxesTable)
          .set({ uidValidity, lastUid: cursor, updatedAt: new Date() })
          .where(eq(mailboxesTable.id, mailboxId)),
      );
    }

    if (inbox.exists === 0) {
      return;
    }

    // NOTE: n:* also returns the newest mail when its UID is below n, so the filter is explicit
    const fresh = (
      await imap.fetchAll(
        `${cursor + 1}:*`,
        { uid: true, envelope: true, headers: ["auto-submitted"] },
        { uid: true },
      )
    )
      .filter(({ uid }) => uid > cursor)
      .sort((a, b) => a.uid - b.uid);

    for (const message of fresh) {
      if (!(await this.take(mailbox, uidValidity, cursor, imap, message))) {
        return;
      }

      cursor = message.uid;
    }
  }

  // decides whose one new mail is and moves the cursor past it: the owner's becomes
  // email.task.received, once however often it is delivered; one claiming the owner's address and
  // failing the check sends the owner a notice; any other, an automatic answer among them, leaves no
  // trace. False when the mailbox changed meanwhile, and nothing moved
  private async take(
    mailbox: TMailbox,
    uidValidity: number,
    previous: number,
    imap: ImapFlow,
    message: FetchMessageObject,
  ): Promise<boolean> {
    // NOTE: Bella's own mail is never a task, even with her address among the owner's
    const owners = mailbox.ownerAddresses
      .map((address) => address.toLowerCase())
      .filter((address) => address !== mailbox.address.toLowerCase());
    const claimed = addressesOf(message.envelope?.from).find(({ address }) =>
      owners.includes(address.toLowerCase()),
    );
    let refusal: TOption<string>;
    let signatureId: TOption<string>;
    let conversationKey: TOption<string>;

    // NOTE: an automatic answer, such as the owner's out-of-office one, is no one's
    if (claimed !== undefined && !isAutoSubmitted(message.headers)) {
      const fetched = await imap.fetchOne(String(message.uid), { source: true }, { uid: true });

      // NOTE: a mail deleted since the list was read is no one's
      if (fetched !== false && fetched.source !== undefined) {
        ({ refusal, signatureId } = await checkOwnerMail({
          address: mailbox.address,
          ownerAddresses: mailbox.ownerAddresses,
          to: addressesOf(message.envelope?.to),
          cc: addressesOf(message.envelope?.cc),
          source: fetched.source,
        }));
      }

      conversationKey = (await IdentityService.instance.resolve(mailbox.ownerKey))?.conversationKey;
    }

    const location = `${mailbox.id}:${uidValidity}:${message.uid}`;
    const trace = {
      turnId: `email:${crypto.randomUUID()}`,
      chatId: conversationKey,
      platform: undefined,
    };

    return EventBus.instance.transact(async (tx, emit) => {
      const [moved] = await tx
        .update(mailboxesTable)
        .set({ lastUid: message.uid, updatedAt: new Date() })
        .where(
          and(
            eq(mailboxesTable.id, mailbox.id),
            eq(mailboxesTable.status, EMailboxStatus.Connected),
            eq(mailboxesTable.uidValidity, uidValidity),
            eq(mailboxesTable.lastUid, previous),
          ),
        )
        .returning({ ownerKey: mailboxesTable.ownerKey });

      if (moved === undefined) {
        return false;
      }

      // NOTE: a mail delivered again carries the same signature, and the bus drops its second task
      if (signatureId !== undefined) {
        emit({
          type: EEventType.EmailTaskReceived,
          source: "email",
          key: moved.ownerKey,
          trace,
          payload: { mailboxId: mailbox.id, folder: INBOX, uidValidity, uid: message.uid },
          causationId: undefined,
          dedupeKey: `email-task:${moved.ownerKey}:${signatureId}`,
        });
      }

      if (refusal !== undefined && claimed !== undefined && conversationKey !== undefined) {
        emit({
          type: EEventType.NoticeReady,
          source: "email",
          key: conversationKey,
          trace,
          payload: {
            chatId: conversationKey,
            text: `A mail from ${claimed.address} to my mailbox was not taken as a task: ${refusal}.`,
          },
          causationId: undefined,
          dedupeKey: `${location}:refused`,
        });
      }

      return true;
    });
  }

  // the server refused the saved password: the mailbox is login_failed until !email-auth, and the
  // owner hears it once
  private async loginRefused(mailboxId: string): Promise<void> {
    const mailbox = await this.mailboxById(mailboxId);

    if (mailbox === undefined) {
      return;
    }

    const resolved = await IdentityService.instance.resolve(mailbox.ownerKey);
    const trace = {
      turnId: `email:${crypto.randomUUID()}`,
      chatId: resolved?.conversationKey,
      platform: undefined,
    };

    await EventBus.instance.transact(async (tx, emit) => {
      const [failed] = await tx
        .update(mailboxesTable)
        .set({ status: EMailboxStatus.LoginFailed, updatedAt: new Date() })
        .where(
          and(
            eq(mailboxesTable.id, mailboxId),
            eq(mailboxesTable.status, EMailboxStatus.Connected),
          ),
        )
        .returning();

      if (failed === undefined) {
        return;
      }

      emit({
        type: EEventType.EmailMailboxChanged,
        source: "email",
        key: failed.ownerKey,
        trace,
        payload: changed(failed),
        causationId: undefined,
        dedupeKey: undefined,
      });

      if (resolved !== undefined) {
        const chatId = resolved.conversationKey;
        emit({
          type: EEventType.NoticeReady,
          source: "email",
          key: chatId,
          trace,
          payload: {
            chatId,
            text: `My mailbox ${failed.address} refused its saved password, so I no longer see new mail there. Send !email-auth PASSWORD with the current password to connect it again.`,
          },
          causationId: undefined,
          dedupeKey: undefined,
        });
      }
    });
  }

  // the task of one mail of the owner's: run once, its result delivered to the owner's main chat,
  // the mail marked read once the run finished
  private async runTask(event: TEvent<EEventType.EmailTaskReceived>, ctx: TEventContext) {
    const { mailboxId, folder, uidValidity, uid } = event.payload;
    const reference = `${mailboxId}:${folder}:${uidValidity}:${uid}`;
    const mailbox = await this.mailboxById(mailboxId);

    if (mailbox === undefined) {
      this.logger.warning(`runTask: the mailbox of ${reference} is gone, the task is dropped`);
      return;
    }

    const { ownerKey } = mailbox;
    const resolved = await IdentityService.instance.resolve(ownerKey);

    if (resolved === undefined) {
      this.logger.warning(`runTask: no chat of the owner of ${reference}, the task is dropped`);
      return;
    }

    const { conversationKey, destination } = resolved;
    const { login } = await this.connected(ownerKey);
    let mail: TTaskMail;

    try {
      mail = await readTaskMail(login, mailboxId, reference);
    } catch (error) {
      if (error instanceof MailError) {
        this.logger.warning(`runTask: ${reference} is gone, the task is dropped`);
        return;
      }

      throw error;
    }

    // an earlier attempt began the run and the process died: the model never runs twice
    if ((await ctx.findCaused(EEventType.EmailTaskStarted, undefined)) !== undefined) {
      await ctx.complete(async (_tx, emit) => {
        emit(
          EEventType.NoticeReady,
          { chatId: conversationKey, text: interruptedTaskNotice(mail) },
          undefined,
          conversationKey,
        );
      });
      return;
    }

    await ctx.transact(async (_tx, emit) => {
      emit(EEventType.EmailTaskStarted, { mailboxId, uid }, undefined, undefined);
    });

    const settings = await SettingsService.instance.getAll(ownerKey);
    const timezone = settings[EConfigKey.AiInstructionsTimezone];
    const now = new Date();
    let result: TOption<TAgentRunResult>;

    try {
      result = await this.ai.runEmailTask({
        prompt: taskPrompt(mail),
        imageBytes: mail.images,
        conversationKey,
        ownerKey,
        settings,
        currentTimeContext: [
          "The mail's task started at:",
          `UTC: ${now.toISOString()}`,
          `Timezone: ${timezone}`,
          `Local: ${now.toLocaleString("sv-SE-u-nu-latn", { timeZone: timezone, hourCycle: "h23" })}`,
          `Weekday: ${now.toLocaleString("en-US-u-nu-latn", { timeZone: timezone, weekday: "long" })}`,
        ].join("\n"),
        platform: destination.channel,
        trace: { ...event.trace, chatId: conversationKey },
        events: ctx,
        signal: undefined,
      });
    } catch (error) {
      this.logger.error(`runTask: the run of ${reference} failed: ${messageOf(error)}`);
    }

    let text = result?.text?.trim();

    // NOTE: the context-window stop's text is a canned "too large" reply, not a result
    if (result?.stopReason === "context-window") {
      text = undefined;
    }

    if (result === undefined || text === undefined || text.length === 0) {
      await ctx.complete(async (_tx, emit) => {
        emit(
          EEventType.NoticeReady,
          { chatId: conversationKey, text: failedTaskNotice(mail) },
          undefined,
          conversationKey,
        );
      });
      return;
    }

    const transcript = taskDelivery(mail, text, result.toolCallCount);
    await ctx.complete(async (_tx, emit) => {
      emit(
        EEventType.DeliveryReady,
        { chatId: conversationKey, text: transcript.text, transcript },
        undefined,
        // the chat lane, so the transcript append orders with the chat's turns
        conversationKey,
      );
    });

    try {
      await markRead(login, folder, uidValidity, uid);
    } catch (error) {
      this.logger.warning(`runTask: ${reference} was not marked read: ${messageOf(error)}`);
    }
  }

  // the owner's mailbox and its login, or MAILBOX_NOT_CONNECTED until a password is saved
  private async connected(ownerKey: string): Promise<{ mailbox: TMailbox; login: TMailboxLogin }> {
    const mailbox = await this.mailbox(ownerKey);
    let password: TOption<string>;

    if (mailbox !== undefined && mailbox.status === EMailboxStatus.Connected) {
      password = await this.credentials.read(mailbox.id);
    }

    if (mailbox === undefined || password === undefined) {
      throw new MailError(
        MAILBOX_NOT_CONNECTED,
        "Your mailbox is not connected yet. Tell the user to finish its setup: the mailbox settings, then the password with !email-auth PASSWORD",
      );
    }

    return { mailbox, login: { ...mailbox, password } };
  }

  // a page of a folder's mail, newest first; reading marks nothing read
  public async listMail(
    ownerKey: string,
    folder: string,
    page: number,
    pageSize: number,
  ): Promise<TMailPage> {
    const { mailbox, login } = await this.connected(ownerKey);
    return listMail(login, mailbox.id, folder, page, pageSize);
  }

  // a page of a folder's mail that matches the query, newest first
  public async searchMail(
    ownerKey: string,
    folder: string,
    query: TMailQuery,
    page: number,
    pageSize: number,
  ): Promise<TMailPage> {
    const { mailbox, login } = await this.connected(ownerKey);
    return searchMail(login, mailbox.id, folder, query, page, pageSize);
  }

  // the mail a reference names, left unread
  public async readMail(ownerKey: string, reference: string): Promise<TMail> {
    const { mailbox, login } = await this.connected(ownerKey);
    return readMail(login, mailbox.id, reference);
  }

  // the owner's address book for mail, by name
  public async contacts(ownerKey: string): Promise<TEmailContact[]> {
    return DatabaseConnector.instance.run((db) => this.listContacts(db, ownerKey));
  }

  private listContacts(tx: TDatabaseHandle, ownerKey: string): Promise<TEmailContact[]> {
    return tx
      .select({ name: emailContactsTable.name, address: emailContactsTable.address })
      .from(emailContactsTable)
      .where(eq(emailContactsTable.ownerKey, ownerKey))
      .orderBy(asc(emailContactsTable.name), asc(emailContactsTable.address));
  }

  private async mailboxById(id: string): Promise<TOption<TMailbox>> {
    return DatabaseConnector.instance.run((db) =>
      db.select().from(mailboxesTable).where(eq(mailboxesTable.id, id)).get(),
    );
  }

  // the owner's mailbox, if one is set up
  public async mailbox(ownerKey: string): Promise<TOption<TMailbox>> {
    return DatabaseConnector.instance.run((db) =>
      db.select().from(mailboxesTable).where(eq(mailboxesTable.ownerKey, ownerKey)).get(),
    );
  }

  // runs a mailbox command and returns what it returns; on a failure, command.rejected with
  // commandFailed and, for a MailError, its code
  private async answer<T extends EEventType, R>(
    event: TEvent<T>,
    ctx: TEventContext,
    work: () => Promise<R>,
  ): Promise<TOption<R>> {
    try {
      return await work();
    } catch (error) {
      await ctx.complete(async (_tx, emit) => {
        let errorCode: TOption<string>;

        if (error instanceof MailError) {
          errorCode = error.code;
        }

        emit(
          EEventType.CommandRejected,
          { ...commandFailed(event.type, error), errorCode },
          undefined,
          undefined,
        );
      });
      return undefined;
    }
  }
}

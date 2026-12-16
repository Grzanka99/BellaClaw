import {
  EEventType,
  EMailboxStatus,
  emailContactsTable,
  mailboxesTable,
} from "@bellaclaw/database";
import { createLogger, type TOption } from "@bellaclaw/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import { DatabaseConnector, type TDatabaseHandle } from "../database";
import { commandFailed, ESubscriptionMode, EventBus, type TEventContext } from "../events";
import type { TEvent, TEventPayloads } from "../events/catalog";
import { EIdentityLinkOwner } from "../identity/schema";
import { SettingsService } from "../settings";
import { EConfigKey } from "../settings/schema";
import { EmailCredentialStore } from "./credentials";
import { checkLogin, messageOf, type TMailboxLogin } from "./login";
import {
  EMAIL_CONTACT_NOT_FOUND,
  listMail,
  MAILBOX_NOT_CONNECTED,
  MailError,
  readMail,
  searchMail,
  type TMail,
  type TMailPage,
  type TMailQuery,
} from "./mail";
import { composeMail, saveSentCopy, sendMail } from "./send";

export {
  EMAIL_CONTACT_NOT_FOUND,
  FOLDER_NOT_FOUND,
  MAIL_NOT_FOUND,
  MAILBOX_NOT_CONNECTED,
  MailError,
  SEND_UNCERTAIN,
  type TMail,
  type TMailAddress,
  type TMailPage,
  type TMailSummary,
} from "./mail";

export type TMailbox = typeof mailboxesTable.$inferSelect;

// an entry of the owner's address book for mail
export type TEmailContact = { name: string; address: string };

// the line the send consumer appends to a mail while email.aiFooter is on
export const AI_FOOTER = "This email was written by an AI assistant.";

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
    // addresses change in place
    bus.subscribe({
      consumer: "email",
      type: EEventType.EmailMailboxSetRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: async (event, ctx) => {
        const { ownerKey, ...settings } = event.payload;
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

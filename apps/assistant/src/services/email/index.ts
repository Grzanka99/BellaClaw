import { EEventType, EMailboxStatus, mailboxesTable } from "@bellaclaw/database";
import type { TOption } from "@bellaclaw/shared";
import { eq } from "drizzle-orm";
import { DatabaseConnector } from "../database";
import { commandFailed, ESubscriptionMode, EventBus, type TEventContext } from "../events";
import { ERejectionCode, type TEvent, type TEventPayloads } from "../events/catalog";
import { EIdentityLinkOwner } from "../identity/schema";
import { EmailCredentialStore } from "./credentials";
import { checkLogin } from "./login";

// the rejection codes of a password save: the owner has no mailbox; the login over IMAP or SMTP
// failed
export const EMAIL_NOT_SET_UP = "email-not-set-up";
export const EMAIL_LOGIN_FAILED = "email-login-failed";

export type TMailbox = typeof mailboxesTable.$inferSelect;

// a command the owner's mailbox cannot take; nothing was changed
class EmailRejection extends Error {
  public constructor(
    public readonly errorCode: string,
    message: string,
  ) {
    super(message);
  }
}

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
      createdAt: mailbox.createdAt.getTime(),
      updatedAt: mailbox.updatedAt.getTime(),
    },
  };
}

// Bella's own mailbox of each owner: its settings, its password and the login that proves it
export class EmailService {
  private static _instance: TOption<EmailService>;
  private credentials = new EmailCredentialStore();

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
            throw new EmailRejection(EMAIL_NOT_SET_UP, "No mailbox is set up yet");
          }

          let inbox: Awaited<ReturnType<typeof checkLogin>>;

          try {
            inbox = await checkLogin({ ...mailbox, password });
          } catch (error) {
            let message = String(error);

            if (error instanceof Error) {
              message = error.message;
            }

            throw new EmailRejection(EMAIL_LOGIN_FAILED, message);
          }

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
    // NOTE: the address's mailbox moves to the account with its id, so its password follows.
    // Where the account has a mailbox already, the account's stays and the address's goes with its
    // password. The password is deleted after the commit: a crash in between leaves it under an
    // id no row has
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

  // the owner's mailbox, if one is set up
  public async mailbox(ownerKey: string): Promise<TOption<TMailbox>> {
    return DatabaseConnector.instance.run((db) =>
      db.select().from(mailboxesTable).where(eq(mailboxesTable.ownerKey, ownerKey)).get(),
    );
  }

  // runs a mailbox command and returns what it returns; on a failure, command.rejected with the
  // rejection's code, or with commandFailed for any other error
  private async answer<T extends EEventType, R>(
    event: TEvent<T>,
    ctx: TEventContext,
    work: () => Promise<R>,
  ): Promise<TOption<R>> {
    try {
      return await work();
    } catch (error) {
      await ctx.complete(async (_tx, emit) => {
        if (error instanceof EmailRejection) {
          emit(
            EEventType.CommandRejected,
            {
              commandType: event.type,
              code: ERejectionCode.Invalid,
              message: error.message,
              errorCode: error.errorCode,
            },
            undefined,
            undefined,
          );
          return;
        }

        emit(EEventType.CommandRejected, commandFailed(event.type, error), undefined, undefined);
      });
      return undefined;
    }
  }
}

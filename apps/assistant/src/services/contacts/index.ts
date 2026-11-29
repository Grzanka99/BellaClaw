import { contactLinkCodesTable, contactsTable, EEventType } from "@bellaclaw/database";
import {
  CONTACT_NAME_TAKEN,
  CONTACT_NOT_FOUND,
  LINK_CODE_INVALID,
  LINK_CODE_OWN,
  type TOption,
} from "@bellaclaw/shared";
import { and, asc, eq, inArray, lt } from "drizzle-orm";
import { DatabaseConnector, type TDatabaseTransaction } from "../database";
import {
  commandFailed,
  ESubscriptionMode,
  EventBus,
  type TDerivedEmit,
  type TEventContext,
} from "../events";
import { ERejectionCode, type TEvent } from "../events/catalog";
import { EIdentityLinkOwner } from "../identity/schema";

// no I, L, O, 0 or 1: a code is typed by hand
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;
const CODE_TTL_MS = 10 * 60_000;

export type TContact = typeof contactsTable.$inferSelect;

// a command naming a code, a name or a contact it cannot take; it rolls the change back
class ContactsRejection extends Error {
  public constructor(
    public readonly errorCode: string,
    message: string,
  ) {
    super(message);
  }
}

// a cryptographically random code of CODE_LENGTH letters from CODE_ALPHABET
function createLinkCode(): string {
  // NOTE: bytes at or above the largest multiple of the alphabet's length are dropped, so every
  // letter is equally likely
  const limit = 256 - (256 % CODE_ALPHABET.length);
  let code = "";

  while (code.length < CODE_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(CODE_LENGTH * 2))) {
      if (byte < limit && code.length < CODE_LENGTH) {
        code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
      }
    }
  }

  return code;
}

export class ContactsService {
  private static _instance: TOption<ContactsService>;

  private constructor() {}

  public static get instance() {
    if (!ContactsService._instance) {
      ContactsService._instance = new ContactsService();
    }

    return ContactsService._instance;
  }

  public setup(): void {
    const bus = EventBus.instance;

    bus.subscribe({
      consumer: "contacts",
      type: EEventType.ContactCodeCreateRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: (event, ctx) =>
        this.answer(event, ctx, async (tx, emit) => {
          const { ownerKey } = event.payload;
          const name = event.payload.name.trim();
          const now = Date.now();
          const code = createLinkCode();
          const expiresAt = now + CODE_TTL_MS;
          await tx
            .delete(contactLinkCodesTable)
            .where(lt(contactLinkCodesTable.expiresAt, new Date(now)));
          await tx
            .insert(contactLinkCodesTable)
            .values({ code, ownerKey, name, expiresAt: new Date(expiresAt) });
          emit(EEventType.ContactCodeCreated, { ownerKey, code, expiresAt }, undefined, undefined);
        }),
    });
    // NOTE: the code is the generator's consent: only the redeemer gets a contact
    bus.subscribe({
      consumer: "contacts",
      type: EEventType.ContactLinkRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: (event, ctx) =>
        this.answer(event, ctx, async (tx, emit) => {
          const { ownerKey } = event.payload;
          const name = event.payload.name.trim();
          const code = event.payload.code.trim().toUpperCase();
          const row = await tx
            .select()
            .from(contactLinkCodesTable)
            .where(eq(contactLinkCodesTable.code, code))
            .get();

          if (row === undefined || row.expiresAt.getTime() < Date.now()) {
            throw new ContactsRejection(LINK_CODE_INVALID, "The code is unknown, expired or used");
          }

          if (row.ownerKey === ownerKey) {
            throw new ContactsRejection(LINK_CODE_OWN, "The code is the owner's own");
          }

          await this.checkName(tx, ownerKey, name, row.ownerKey);
          const now = new Date();
          const [contact] = await tx
            .insert(contactsTable)
            .values({
              id: Bun.randomUUIDv7(),
              ownerKey,
              targetOwnerKey: row.ownerKey,
              name,
              aliases: [],
              knownAs: row.name,
              createdAt: now,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: [contactsTable.ownerKey, contactsTable.targetOwnerKey],
              set: { name, knownAs: row.name, updatedAt: now },
            })
            .returning();
          await tx.delete(contactLinkCodesTable).where(eq(contactLinkCodesTable.code, code));

          if (contact === undefined) {
            throw new Error("The contact was not stored");
          }

          emit(EEventType.ContactsChanged, this.changed(contact), undefined, undefined);
        }),
    });
    bus.subscribe({
      consumer: "contacts",
      type: EEventType.ContactUpdateRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: (event, ctx) =>
        this.answer(event, ctx, async (tx, emit) => {
          const { ownerKey, contactId } = event.payload;
          const where = and(eq(contactsTable.id, contactId), eq(contactsTable.ownerKey, ownerKey));
          const existing = await tx.select().from(contactsTable).where(where).get();

          if (existing === undefined) {
            throw new ContactsRejection(CONTACT_NOT_FOUND, `No contact ${contactId}`);
          }

          let name = existing.name;
          let aliases = existing.aliases;

          if (event.payload.name !== undefined) {
            name = event.payload.name.trim();
            await this.checkName(tx, ownerKey, name, existing.targetOwnerKey);
          }

          if (event.payload.aliases !== undefined) {
            aliases = event.payload.aliases
              .map((alias) => alias.trim())
              .filter((alias) => alias.length > 0);
          }

          const [contact] = await tx
            .update(contactsTable)
            .set({ name, aliases, updatedAt: new Date() })
            .where(where)
            .returning();

          if (contact === undefined) {
            throw new Error(`Contact ${contactId} is gone`);
          }

          emit(EEventType.ContactsChanged, this.changed(contact), undefined, undefined);
        }),
    });
    // NOTE: the address's contacts, the contacts pointing at it and its pending codes go to the
    // account. Where the account already has a contact for the same person, the account's stays;
    // a contact that would point at its own owner goes
    bus.subscribe({
      consumer: "contacts",
      type: EEventType.IdentityLinkQuiet,
      mode: ESubscriptionMode.Durable,
      backoffMs: [1_000, 5_000],
      handler: async (event, ctx) => {
        const { chatKey, ownerKey } = event.payload;

        await ctx.complete(async (tx, emit) => {
          await tx
            .delete(contactsTable)
            .where(
              and(
                eq(contactsTable.ownerKey, chatKey),
                inArray(
                  contactsTable.targetOwnerKey,
                  tx
                    .select({ targetOwnerKey: contactsTable.targetOwnerKey })
                    .from(contactsTable)
                    .where(eq(contactsTable.ownerKey, ownerKey)),
                ),
              ),
            );
          await tx
            .update(contactsTable)
            .set({ ownerKey })
            .where(eq(contactsTable.ownerKey, chatKey));
          await tx
            .delete(contactsTable)
            .where(
              and(
                eq(contactsTable.targetOwnerKey, chatKey),
                inArray(
                  contactsTable.ownerKey,
                  tx
                    .select({ ownerKey: contactsTable.ownerKey })
                    .from(contactsTable)
                    .where(eq(contactsTable.targetOwnerKey, ownerKey)),
                ),
              ),
            );
          await tx
            .update(contactsTable)
            .set({ targetOwnerKey: ownerKey })
            .where(eq(contactsTable.targetOwnerKey, chatKey));
          await tx
            .delete(contactsTable)
            .where(
              and(eq(contactsTable.ownerKey, ownerKey), eq(contactsTable.targetOwnerKey, ownerKey)),
            );
          await tx
            .update(contactLinkCodesTable)
            .set({ ownerKey })
            .where(eq(contactLinkCodesTable.ownerKey, chatKey));
          emit(
            EEventType.IdentityLinkMoved,
            { ...event.payload, owner: EIdentityLinkOwner.Contacts },
            undefined,
            undefined,
          );
        });
      },
    });
  }

  // the owner's contacts, oldest first
  public async list(ownerKey: string): Promise<TContact[]> {
    return DatabaseConnector.instance.run((db) =>
      db
        .select()
        .from(contactsTable)
        .where(eq(contactsTable.ownerKey, ownerKey))
        .orderBy(asc(contactsTable.createdAt)),
    );
  }

  // runs a contact command: its rows, outcome and ack together, or command.rejected with the
  // rejection's code, or with commandFailed for any other error
  private async answer<T extends EEventType>(
    event: TEvent<T>,
    ctx: TEventContext,
    work: (tx: TDatabaseTransaction, emit: TDerivedEmit) => Promise<void>,
  ): Promise<void> {
    try {
      await ctx.complete(work);
    } catch (error) {
      await ctx.complete(async (_tx, emit) => {
        if (error instanceof ContactsRejection) {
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
    }
  }

  // throws CONTACT_NAME_TAKEN when the owner calls a contact other than the one for
  // targetOwnerKey by the name, without regard to case
  private async checkName(
    tx: TDatabaseTransaction,
    ownerKey: string,
    name: string,
    targetOwnerKey: string,
  ): Promise<void> {
    const contacts = await tx
      .select({ name: contactsTable.name, targetOwnerKey: contactsTable.targetOwnerKey })
      .from(contactsTable)
      .where(eq(contactsTable.ownerKey, ownerKey));
    const taken = contacts.some(
      (contact) =>
        contact.targetOwnerKey !== targetOwnerKey &&
        contact.name.toLowerCase() === name.toLowerCase(),
    );

    if (taken) {
      throw new ContactsRejection(CONTACT_NAME_TAKEN, `Another contact is called ${name}`);
    }
  }

  private changed(contact: TContact) {
    return {
      ownerKey: contact.ownerKey,
      contact: {
        id: contact.id,
        targetOwnerKey: contact.targetOwnerKey,
        name: contact.name,
        aliases: contact.aliases,
        knownAs: contact.knownAs,
        createdAt: contact.createdAt.getTime(),
        updatedAt: contact.updatedAt.getTime(),
      },
    };
  }
}

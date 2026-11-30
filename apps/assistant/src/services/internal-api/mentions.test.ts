import { afterEach, beforeEach, expect, test } from "bun:test";
import { contactsTable } from "@bellaclaw/database";
import { gatewayAccountMentionsPath } from "@bellaclaw/shared";
import { DatabaseConnector } from "../database";
import { EventBus } from "../events";
import { IdentityService } from "../identity";
import { setupInternalApi } from ".";
import { internalRequest, resetServices } from "./test-utils";

const ACCOUNT_ID = "acct-mentions";
const OWNER_KEY = `account:${ACCOUNT_ID}`;

resetServices([EventBus, IdentityService]);

async function clearContacts() {
  await DatabaseConnector.instance.database.delete(contactsTable);
}

async function storeContact(
  id: string,
  ownerKey: string,
  name: string,
  aliases: string[],
  createdAt: number,
) {
  await DatabaseConnector.instance.database.insert(contactsTable).values({
    id,
    ownerKey,
    targetOwnerKey: `account:target-${id}`,
    name,
    aliases,
    knownAs: "Me",
    createdAt: new Date(createdAt),
    updatedAt: new Date(createdAt),
  });
}

beforeEach(async () => {
  await clearContacts();
  setupInternalApi();
  await IdentityService.instance.setup();
  await EventBus.instance.start();
});

afterEach(clearContacts);

test("the account's mentions are its own contacts, oldest first", async () => {
  await storeContact("c2", OWNER_KEY, "Ola Nowak", ["Olka"], 2_000);
  await storeContact("c1", OWNER_KEY, "Wiktoria", [], 1_000);
  await storeContact("c3", "account:someone-else", "Marek", [], 1_000);

  const response = await internalRequest("GET", gatewayAccountMentionsPath(ACCOUNT_ID));

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    mentions: [
      { kind: "contact", id: "c1", name: "Wiktoria", aliases: [] },
      { kind: "contact", id: "c2", name: "Ola Nowak", aliases: ["Olka"] },
    ],
  });
});

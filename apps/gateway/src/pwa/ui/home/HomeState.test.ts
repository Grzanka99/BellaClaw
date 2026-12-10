import { afterEach, describe, expect, test } from "bun:test";
import { memoriesTable } from "@bellaclaw/database";
import { eq } from "drizzle-orm";
import { createAssistantDatabase, registerApp } from "../../../test-utils";
import { BELLACLAW_CHAT_ID } from "../../model/Chat";
import { createPwaTest, PASSWORD } from "../../test-utils";
import { cardShrink, HomeState } from "./HomeState";

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) {
    await cleanup();
  }
});

// the PWA signed in as ada, whose conversations live in the assistant's database
async function signedIn() {
  const database = await createAssistantDatabase();
  cleanups.push(database.remove);
  const pwa = createPwaTest(database.reader);
  const ada = await registerApp(pwa.gateway.sendApp, pwa.gateway.store, "ada");
  const app = pwa.start();
  await app.accounts.signIn("ada", PASSWORD);
  const owner = `account:${ada.publicId}`;

  // a row of chatId, written at createdAt (epoch ms)
  async function addRow(chatId: string, author: "user" | "assistant", text: string, at: number) {
    const row = await database.insertRow(chatId, author, "message", text);
    await database.db
      .update(memoriesTable)
      .set({ createdAt: new Date(at) })
      .where(eq(memoriesTable.id, row.id));
  }

  return { pwa, ...app, database, owner, bella: `bella:${ada.publicId}`, ada, addRow };
}

describe("HomeViewModelTest", () => {
  test("lists BellaClaw apart from the plain chats, the latest active first", async () => {
    const { chats, database, owner, bella, ada, addRow } = await signedIn();
    const a = `plain:${ada.publicId}:a`;
    const b = `plain:${ada.publicId}:b`;
    await database.createPlain(a, owner);
    await database.createPlain(b, owner);
    await addRow(b, "user", "Hello", 2_000);
    await addRow(a, "assistant", "^\\d{2}-\\d{3}$", 3_000);
    await addRow(bella, "assistant", "Reminder set for 18:00.", 4_000);
    const home = new HomeState(chats);

    await home.refresh();
    const state = home.uiState.value;

    expect(state.bellaClaw.id).toBe(BELLACLAW_CHAT_ID);
    expect(state.chats.map((chat) => chat.id)).toEqual([a, b]);
    expect(state.chats.map((chat) => chat.title)).toEqual([undefined, undefined]);
  });

  test("BellaClaw's card shows its newest message", async () => {
    const { chats, bella, addRow } = await signedIn();
    await addRow(bella, "user", "Remind me at six", 2_000);
    await addRow(bella, "assistant", "Reminder set for 18:00.", 3_000);
    const home = new HomeState(chats);

    await home.refresh();

    expect(home.uiState.value.bellaClaw.lastMessage).toBe("Reminder set for 18:00.");
  });

  test("the cards shrink over the range only when the list can scroll all of it", () => {
    expect(cardShrink(0, 500, 120)).toBe(0);
    expect(cardShrink(60, 500, 120)).toBe(0.5);
    expect(cardShrink(300, 500, 120)).toBe(1);
    expect(cardShrink(60, 100, 120)).toBe(0);
  });

  // the message arrives in the assistant's database; the drawer reads the list again on refresh
  test("an empty plain chat is not listed, and is listed once it has a message", async () => {
    const { chats, database, owner, ada, addRow } = await signedIn();
    const a = `plain:${ada.publicId}:a`;
    const b = `plain:${ada.publicId}:b`;
    await database.createPlain(a, owner);
    await database.createPlain(b, owner);
    await addRow(b, "user", "Match a postcode", 2_000);
    const home = new HomeState(chats);

    await home.refresh();
    expect(home.uiState.value.chats.map((chat) => chat.id)).toEqual([b]);

    await addRow(a, "user", "Hello", 3_000);
    await home.refresh();

    expect(home.uiState.value.chats.map((chat) => chat.id)).toEqual([a, b]);
  });

  test("signing out leaves no chat behind, and signing in loads them again", async () => {
    const { chats, accounts, database, owner, bella, ada, addRow } = await signedIn();
    const a = `plain:${ada.publicId}:a`;
    await database.createPlain(a, owner);
    await addRow(a, "user", "Match a postcode", 2_000);
    await addRow(bella, "assistant", "Reminder set for 18:00.", 3_000);
    const home = new HomeState(chats);
    await home.refresh();
    expect(home.uiState.value.chats.length).toBe(1);

    await accounts.signOut();

    expect(home.uiState.value.chats).toEqual([]);

    await accounts.signIn("ada", PASSWORD);
    const again = new HomeState(chats);
    await again.refresh();
    expect(again.uiState.value.chats.length).toBe(1);
  });

  test("a chat is unread when it changes after the first read, until its screen shows it", async () => {
    const { chats, database, owner, ada, addRow } = await signedIn();
    const a = `plain:${ada.publicId}:a`;
    await database.createPlain(a, owner);
    await addRow(a, "assistant", "Hello", 2_000);
    const home = new HomeState(chats);
    await home.refresh();
    expect(home.uiState.value.chats[0]?.isUnread).toBe(false);

    await addRow(a, "assistant", "Still there?", 3_000);
    await home.refresh();
    expect(home.uiState.value.chats[0]?.isUnread).toBe(true);

    const close = chats.open(a);
    for (let attempt = 0; attempt < 1_000 && home.uiState.value.chats[0]?.isUnread; attempt++) {
      await Bun.sleep(1);
    }
    close();

    expect(home.uiState.value.chats[0]?.isUnread).toBe(false);
  });
});

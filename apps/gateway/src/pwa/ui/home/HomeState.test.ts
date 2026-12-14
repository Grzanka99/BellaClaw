import { afterEach, describe, expect, test } from "bun:test";
import { conversationsTable, EAgentIcon, memoriesTable } from "@bellaclaw/database";
import type { TGatewayAgentCreate } from "@bellaclaw/shared";
import { eq } from "drizzle-orm";
import { createAssistantDatabase, registerApp } from "../../../test-utils";
import { BELLACLAW_CHAT_ID, EBotIcon } from "../../model/Chat";
import { EEffort } from "../../model/Models";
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

  // a row added after the first read is unread
  test("lists the bots apart from the plain chats, oldest first", async () => {
    const { chats, database, owner, ada, addRow } = await signedIn();
    const a = `plain:${ada.publicId}:a`;
    const cook = `agent:${ada.publicId}:cook`;
    const promo = `agent:${ada.publicId}:promo`;
    await database.createPlain(a, owner);
    await addRow(a, "user", "Match a postcode", 2_000);
    await database.createAgent(promo, owner, "Promotion detector");
    await database.db
      .update(conversationsTable)
      .set({ icon: EAgentIcon.Sell, createdAt: new Date(600) })
      .where(eq(conversationsTable.conversationKey, promo));
    await database.createAgent(cook, owner, "Cook");
    const home = new HomeState(chats);
    await home.refresh();

    await addRow(promo, "assistant", "Butter −40% until Sunday.", 3_000);
    await home.refresh();
    const state = home.uiState.value;

    expect(state.bots.map((bot) => bot.name)).toEqual(["Cook", "Promotion detector"]);
    expect(state.bots.map((bot) => bot.icon)).toEqual([EBotIcon.BakeryDining, EBotIcon.Sell]);
    expect(state.bots.map((bot) => bot.lastMessage)).toEqual([
      undefined,
      "Butter −40% until Sunday.",
    ]);
    expect(state.bots.map((bot) => bot.isUnread)).toEqual([false, true]);
    expect(state.chats.map((chat) => chat.id)).toEqual([a]);
  });

  // the assistant's create, change and delete write its database, which the list reads
  test("a bot created, changed and deleted shows in the group as soon as each answers", async () => {
    const { pwa, chats, database, owner, ada } = await signedIn();
    const key = `agent:${ada.publicId}:cook`;
    const internalApi = pwa.gateway.assistant.internalApi;
    const creates: TGatewayAgentCreate[] = [];
    internalApi.createAgent = async (_accountId, agent) => {
      creates.push(agent);
      await database.createAgent(key, owner, agent.name);
      await database.db
        .update(conversationsTable)
        .set({
          instructions: agent.instructions,
          description: agent.description,
          provider: agent.model?.provider,
          model: agent.model?.model,
          effort: agent.model?.effort,
        })
        .where(eq(conversationsTable.conversationKey, key));

      return { data: { conversationKey: key, createdAt: 500 } };
    };
    internalApi.updateAgent = async (_accountId, conversationKey, update) => {
      await database.db
        .update(conversationsTable)
        .set({ title: update.name, icon: update.icon as EAgentIcon })
        .where(eq(conversationsTable.conversationKey, conversationKey));

      return { data: { conversationKey } };
    };
    internalApi.deleteConversation = async (_accountId, conversationKey) => {
      await database.removeConversation(conversationKey);

      return { data: { conversationKey } };
    };
    const home = new HomeState(chats);
    await home.refresh();
    const model = { providerId: "openai-codex", model: "gpt-5", effort: EEffort.High };

    const created = await chats.createBot(
      "Cook",
      EBotIcon.BakeryDining,
      "Plans meals.",
      "Cook with what is in the fridge.",
      model,
    );

    expect(created).toEqual({ kind: "created", chatId: key });
    expect(home.uiState.value.bots.map((bot) => bot.id)).toEqual([key]);
    expect(creates).toEqual([
      {
        name: "Cook",
        icon: "bakery_dining",
        instructions: "Cook with what is in the fridge.",
        description: "Plans meals.",
        model: { provider: "openai-codex", model: "gpt-5", effort: "high" },
      },
    ]);

    const [bot] = chats.bots.value;
    expect(bot).toEqual({
      kind: "bot",
      id: key,
      name: "Cook",
      icon: EBotIcon.BakeryDining,
      description: "Plans meals.",
      instructions: "Cook with what is in the fridge.",
      model,
    });

    if (bot === undefined) {
      throw new Error("no bot");
    }

    expect(await chats.changeBot({ ...bot, name: "Chef", icon: EBotIcon.School })).toBeUndefined();
    expect(home.uiState.value.bots.map((it) => [it.name, it.icon])).toEqual([
      ["Chef", EBotIcon.School],
    ]);

    expect(await chats.deleteBot(key)).toBeUndefined();
    expect(home.uiState.value.bots).toEqual([]);
  });

  test("BellaClaw's card shows its newest message", async () => {
    const { chats, bella, addRow } = await signedIn();
    await addRow(bella, "user", "Remind me at six", 2_000);
    await addRow(bella, "assistant", "Reminder set for 18:00.", 3_000);
    const home = new HomeState(chats);

    await home.refresh();

    expect(home.uiState.value.bellaClaw.lastMessage).toBe("Reminder set for 18:00.");
  });

  test("the cards shrink only when the list can scroll at least the minimum", () => {
    expect(cardShrink(0, 500, 120, 120)).toBe(0);
    expect(cardShrink(60, 500, 120, 120)).toBe(0.5);
    expect(cardShrink(300, 500, 120, 120)).toBe(1);
    expect(cardShrink(60, 100, 120, 120)).toBe(0);
  });

  test("with many cards and a short list the shrink follows the scroll to the list's end", () => {
    expect(cardShrink(112, 185, 224, 120)).toBe(0.5);
    expect(cardShrink(185, 185, 224, 120)).toBeCloseTo(185 / 224);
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

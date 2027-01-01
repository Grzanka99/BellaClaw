import { afterEach, describe, expect, test } from "bun:test";
import { conversationsTable, EAgentIcon } from "@bellaclaw/database";
import type { TOption } from "@bellaclaw/shared";
import { eq } from "drizzle-orm";
import { createAssistantDatabase, registerApp } from "../../../test-utils";
import { EBotIcon } from "../../model/Chat";
import { EEffort } from "../../model/Models";
import { EServerUpdateState } from "../../model/Server";
import { EThemeMode } from "../../model/Settings";
import { createPwaTest, lastRequest, PASSWORD, serverAnswer, waitFor } from "../../test-utils";
import { BotSettingsState } from "./BotSettingsState";
import { SettingsState } from "./SettingsState";

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) {
    await cleanup();
  }
});

// The New bot screen when slug is undefined, else the settings of ada's bot agent:<ada>:<slug>, on
// the assistant's database; Main on Kimi K3.1 Pro at its default effort. fake sets up the assistant
// before ada signs in: addBot stores a bot of ada's, written at createdAt (epoch ms), its other
// settings those of the test database's agent
async function botSettings(
  slug: TOption<string>,
  fake: (assistant: {
    addBot: (slug: string, name: string, createdAt: number, icon?: EAgentIcon) => Promise<void>;
  }) => Promise<void> = async () => {},
) {
  const database = await createAssistantDatabase();
  cleanups.push(database.remove);
  const pwa = createPwaTest(database.reader);
  const ada = await registerApp(pwa.gateway.sendApp, pwa.gateway.store, "ada");
  const owner = `account:${ada.publicId}`;
  const key = (it: string) => `agent:${ada.publicId}:${it}`;
  const internalApi = pwa.gateway.assistant.internalApi;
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
  await fake({
    addBot: async (it, name, createdAt, icon = EAgentIcon.BakeryDining) => {
      await database.createAgent(key(it), owner, name);
      await database.db
        .update(conversationsTable)
        .set({ icon, createdAt: new Date(createdAt) })
        .where(eq(conversationsTable.conversationKey, key(it)));
    },
  });
  const app = pwa.start();
  await app.accounts.signIn("ada", PASSWORD);
  await app.chats.refreshList();
  let chatId: TOption<string>;

  if (slug !== undefined) {
    chatId = key(slug);
  }

  const state = new BotSettingsState({ chats: app.chats, settings: app.settings, chatId });

  return { pwa, key, state };
}

describe("SettingsViewModelTest", () => {
  test("summarises provider, main model, personality and theme once they load", async () => {
    const pwa = createPwaTest();
    const app = await pwa.startSignedIn();
    const state = new SettingsState(app.settings, app.accounts, app.push, app.server);

    app.settings.setThemeMode(EThemeMode.Dark);
    const ui = await waitFor(
      state.uiState,
      (it) => it.models.kind === "loaded" && it.personalityInChats.kind === "loaded",
    );

    expect(ui.models).toEqual({
      kind: "loaded",
      value: { provider: "opencode-go", mainModel: "Kimi K3.1 Pro" },
    });
    expect(ui.personalityInChats).toEqual({ kind: "loaded", value: true });
    expect(ui.themeMode).toBe(EThemeMode.Dark);
  });

  test("the theme applies at once and survives a restart", async () => {
    const pwa = createPwaTest();
    const app = await pwa.startSignedIn();
    const state = new SettingsState(app.settings, app.accounts, app.push, app.server);
    expect(state.uiState.value.themeMode).toBe(EThemeMode.System);

    state.selectThemeMode(EThemeMode.Dark);

    expect(state.uiState.value.themeMode).toBe(EThemeMode.Dark);
    expect(pwa.start().settings.settings.value.theme).toEqual({ mode: EThemeMode.Dark });
  });

  test("signing out drops the account's settings and keeps the theme", async () => {
    const pwa = createPwaTest();
    const app = await pwa.startSignedIn();
    const state = new SettingsState(app.settings, app.accounts, app.push, app.server);
    app.settings.setThemeMode(EThemeMode.Dark);
    await waitFor(
      state.uiState,
      (it) => it.models.kind === "loaded" && it.personalityInChats.kind === "loaded",
    );

    await state.signOut();

    const settings = app.settings.settings.value;
    expect(settings.models).toEqual({ kind: "loading" });
    expect(settings.personality).toEqual({ kind: "loading" });
    expect(settings.theme.mode).toBe(EThemeMode.Dark);
    expect(app.sessionStore.session.value).toBeUndefined();
  });

  test("shows the server's commit and its update's latest step", async () => {
    const pwa = createPwaTest();
    pwa.gateway.assistant.internalApi.getServer = async () => ({
      data: serverAnswer("Update failed: no network.", "failed"),
    });
    const app = await pwa.startSignedIn();
    const state = new SettingsState(app.settings, app.accounts, app.push, app.server);

    const ui = await waitFor(state.uiState, (it) => it.server !== undefined);

    expect(ui.server).toEqual({
      commit: "abc1234",
      update: { text: "Update failed: no network.", state: EServerUpdateState.Failed },
    });
  });

  test("hides the server row when the account may not update", async () => {
    const pwa = createPwaTest();
    pwa.gateway.assistant.internalApi.getServer = async () => ({
      data: { canUpdate: true, commit: "abc1234" },
    });
    const app = await pwa.startSignedIn();
    const state = new SettingsState(app.settings, app.accounts, app.push, app.server);
    await waitFor(state.uiState, (it) => it.server !== undefined);

    pwa.gateway.assistant.internalApi.getServer = async () => ({ data: { canUpdate: false } });
    app.server.refresh();

    await waitFor(state.uiState, (it) => it.server === undefined);
  });

  test("Update starts the server's update and shows the run, its button off while it runs", async () => {
    const pwa = createPwaTest();
    pwa.gateway.assistant.internalApi.getServer = async () => ({
      data: { canUpdate: true, commit: "abc1234" },
    });
    const app = await pwa.startSignedIn();
    const state = new SettingsState(app.settings, app.accounts, app.push, app.server);
    expect((await waitFor(state.uiState, (it) => it.server !== undefined)).server?.update).toBe(
      undefined,
    );

    state.updateServer();

    const ui = await waitFor(state.uiState, (it) => it.server?.update !== undefined);
    expect(ui.server?.update).toEqual({
      text: "Checking for an update.",
      state: EServerUpdateState.Running,
    });
    expect(lastRequest(pwa.requests, "/api/server/update")?.body).toEqual({});
  });

  test("a new bot starts from Main's model and is created once its three texts are filled", async () => {
    const { pwa, key, state } = await botSettings(undefined);
    pwa.gateway.assistant.internalApi.createAgent = async () => ({
      data: { conversationKey: key("new-1"), createdAt: 1_000 },
    });

    const empty = await waitFor(state.uiState, (it) => !it.isLoading);
    expect(empty.draft).toEqual({
      name: "",
      icon: EBotIcon.BakeryDining,
      providerId: "opencode-go",
      model: "kimi-k3.1-pro",
      effort: EEffort.Medium,
      instructions: "",
      description: "",
    });
    expect(empty.canSave).toBe(false);
    state.onNameChange("Fitness coach");
    state.onIconChange(EBotIcon.FitnessCenter);
    state.onInstructionsChange("Plan my workouts.");
    expect(state.uiState.value.canSave).toBe(false);
    state.onDescriptionChange(" Plans workouts. ");
    expect(state.uiState.value.canSave).toBe(true);
    await state.save();

    expect(state.uiState.value.createdChatId).toBe(key("new-1"));
    expect(lastRequest(pwa.requests, "/api/agents")?.body).toEqual({
      name: "Fitness coach",
      icon: "fitness_center",
      instructions: "Plan my workouts.",
      description: "Plans workouts.",
      model: { provider: "opencode-go", model: "kimi-k3.1-pro", effort: "medium" },
    });
  });

  test("a refused create keeps the draft and shows the server's text", async () => {
    const { pwa, state } = await botSettings(undefined);
    pwa.gateway.assistant.internalApi.createAgent = async () => ({
      error: "description must be one line",
      status: 400,
    });
    await waitFor(state.uiState, (it) => !it.isLoading);
    state.onNameChange("Cook");
    state.onInstructionsChange("Cook.");
    state.onDescriptionChange("Plans meals.");

    await state.save();

    const ui = state.uiState.value;
    expect(ui.saveError).toEqual({
      kind: "server",
      status: 400,
      message: "description must be one line",
    });
    expect(ui.draft.name).toBe("Cook");
    expect(ui.createdChatId).toBeUndefined();
    expect(ui.canSave).toBe(true);
  });

  test("a model without the picked effort takes medium if it lists it, else its first", async () => {
    const { state } = await botSettings(undefined);
    await waitFor(state.uiState, (it) => !it.isLoading);

    state.onModelChange("glm-5");

    const ui = state.uiState.value;
    expect(ui.draft.model).toBe("glm-5");
    expect(ui.draft.effort).toBe(EEffort.Low);
    expect(ui.efforts).toEqual([EEffort.Low, EEffort.High]);
  });

  // the test database's agent is on OpenRouter's GPT-5, which the catalog lists with low and high
  test("a bot on another provider's model offers that model's efforts", async () => {
    const { state } = await botSettings("cook", async ({ addBot }) => {
      await addBot("cook", "Cook", 1);
    });

    const ui = await waitFor(state.uiState, (it) => !it.isLoading && it.efforts.length > 0);
    expect(ui.efforts).toEqual([EEffort.Low, EEffort.High]);
  });

  test("a bot's settings save once something changed", async () => {
    const { pwa, key, state } = await botSettings("promo", async ({ addBot }) => {
      await addBot("promo", "Promotion detector", 2, EAgentIcon.Sell);
    });

    const shown = await waitFor(state.uiState, (it) => !it.isLoading);
    expect(shown.title).toBe("Promotion detector");
    expect(shown.draft.icon).toBe(EBotIcon.Sell);
    expect(shown.draft.description).toBe("Cooking without gluten.");
    expect(shown.canSave).toBe(false);
    state.onNameChange("Deals");
    state.onIconChange(EBotIcon.Savings);
    await state.save();

    expect(state.uiState.value.isSaved).toBe(true);
    expect(state.uiState.value.title).toBe("Deals");
    expect(lastRequest(pwa.requests, `/api/agents/${key("promo")}`)?.body).toEqual({
      name: "Deals",
      icon: "savings",
      instructions: "No gluten.",
      description: "Cooking without gluten.",
      model: { provider: "openrouter", model: "openai/gpt-5", effort: "low" },
    });
  });

  test("a deleted bot's settings are missing", async () => {
    const { pwa, key, state } = await botSettings("cook", async ({ addBot }) => {
      await addBot("cook", "Cook", 1);
    });
    await waitFor(state.uiState, (it) => !it.isLoading);

    await state.delete();

    expect(state.uiState.value.isMissing).toBe(true);
    expect(lastRequest(pwa.requests, `/api/conversations/${key("cook")}`)?.method).toBe("DELETE");
  });
});

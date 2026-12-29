import { afterEach, describe, expect, test } from "bun:test";
import { EMBEDDING_DIMENSIONS } from "@bellaclaw/database";
import { createAssistantDatabase, registerApp } from "../../../../test-utils";
import { createPwaTest, PASSWORD, waitFor } from "../../../test-utils";
import { MemoriesState } from "./MemoriesState";

const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    await cleanup();
  }
});

// a unit embedding along axis, tilted towards the next one
function embedding(axis: number, tilt = 0): number[] {
  const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  vector[axis] = 1;
  vector[axis + 1] = tilt;

  return vector;
}

// The PWA signed in as ada, whose facts are texts; the first is essential and linked to the
// second, the rest stand alone. ids: the facts' ids, in order; each is live for a forget
async function signedIn(texts: string[] = ["I'm vegetarian.", "I like lentil soup.", "I cycle."]) {
  const database = await createAssistantDatabase();
  cleanups.push(database.remove);
  const pwa = createPwaTest(database.reader);
  const ada = await registerApp(pwa.gateway.sendApp, pwa.gateway.store, "ada");
  const owner = `account:${ada.publicId ?? ""}`;
  const ids: number[] = [];

  for (const [index, text] of texts.entries()) {
    let vector = embedding(index * 4);

    if (index === 1) {
      vector = embedding(0, 0.2);
    }

    const id = await database.insertFact(owner, text, index === 0, vector);
    ids.push(id);
    pwa.gateway.assistant.liveFacts.add(id);
  }

  const app = pwa.start();
  await app.accounts.signIn("ada", PASSWORD);

  return { pwa, app, ids };
}

// Memories opened once its facts have loaded
async function opened(texts?: string[]) {
  const signed = await signedIn(texts);
  const state = new MemoriesState(signed.app.facts);
  await waitFor(state.uiState, (ui) => !ui.isLoading);

  return { ...signed, state };
}

// forgets the fact id from its sheet, confirming the question
async function forget(state: MemoriesState, id: number) {
  state.select(id);
  state.openForget();
  expect(state.uiState.value.isConfirmingForget).toBe(true);
  await state.confirmForget();
}

describe("MemoriesViewModelTest", () => {
  test("loads the facts with their counts", async () => {
    const { app, ids } = await signedIn();
    const state = new MemoriesState(app.facts);
    expect(state.uiState.value.isLoading).toBe(true);

    const ui = await waitFor(state.uiState, (it) => !it.isLoading);

    expect(ui.facts.map((fact) => fact.id)).toEqual(ids);
    expect(ui.facts[0]?.text).toBe("I'm vegetarian.");
    expect(ui.facts[0]?.learnedAt).toBe(1_000);
    expect(ui.essentialCount).toBe(1);
    expect(ui.links).toEqual([{ source: ids[0] ?? 0, target: ids[1] ?? 0 }]);
    expect(ui.selected).toBeUndefined();
  });

  test("a failed load shows why and Retry loads again", async () => {
    const { pwa, app } = await signedIn();
    pwa.browser.failing.push("/api/facts");
    const state = new MemoriesState(app.facts);

    const failed = await waitFor(state.uiState, (it) => it.loadError !== undefined);
    expect(failed.loadError).toEqual({ kind: "server", status: 503, message: "Unavailable" });

    state.retry();

    const ui = await waitFor(state.uiState, (it) => it.facts.length > 0);
    expect(ui.loadError).toBeUndefined();
    expect(ui.facts).toHaveLength(3);
  });

  test("no facts shows the empty state", async () => {
    const ui = (await opened([])).state.uiState.value;

    expect(ui.facts).toEqual([]);
    expect(ui.loadError).toBeUndefined();
    expect(ui.essentialCount).toBe(0);
  });

  test("a tapped fact opens its sheet and closing hides it", async () => {
    const { state, ids } = await opened();

    state.select(ids[1] ?? 0);
    expect(state.uiState.value.selected?.text).toBe("I like lentil soup.");

    state.close();
    expect(state.uiState.value.selected).toBeUndefined();
  });

  test("a confirmed forget removes the fact and its links and updates the counts", async () => {
    const { pwa, state, ids } = await opened();
    const places = state.uiState.value.facts.slice(1).map((fact) => [fact.x, fact.y, fact.z]);

    await forget(state, ids[0] ?? 0);

    const ui = state.uiState.value;
    expect(ui.facts.map((fact) => fact.id)).toEqual(ids.slice(1));
    expect(ui.facts.map((fact) => [fact.x, fact.y, fact.z])).toEqual(places);
    expect(ui.links).toEqual([]);
    expect(ui.essentialCount).toBe(0);
    expect(ui.selected).toBeUndefined();
    expect(ui.isConfirmingForget).toBe(false);
    expect(ui.isForgetting).toBe(false);
    expect(pwa.gateway.assistant.liveFacts.has(ids[0] ?? 0)).toBe(false);
  });

  test("a cancelled forget keeps the fact", async () => {
    const { state, ids } = await opened();
    state.select(ids[1] ?? 0);
    state.openForget();

    state.dismissForget();

    const ui = state.uiState.value;
    expect(ui.isConfirmingForget).toBe(false);
    expect(ui.facts).toHaveLength(3);
    expect(ui.selected?.id).toBe(ids[1] ?? 0);
  });

  test("a failed forget keeps the fact and says so", async () => {
    const { pwa, state, ids } = await opened();
    pwa.gateway.assistant.internalApi.forgetFact = async () => ({
      error: "The memory is busy",
      status: 400,
    });

    await forget(state, ids[1] ?? 0);

    const ui = state.uiState.value;
    expect(ui.isForgetFailed).toBe(true);
    expect(ui.facts).toHaveLength(3);
    expect(ui.selected?.id).toBe(ids[1] ?? 0);
    expect(ui.isForgetting).toBe(false);
  });

  test("a fact already gone counts as forgotten", async () => {
    const { pwa, state, ids } = await opened();
    pwa.gateway.assistant.liveFacts.delete(ids[2] ?? 0);

    await forget(state, ids[2] ?? 0);

    const ui = state.uiState.value;
    expect(ui.facts.map((fact) => fact.id)).toEqual(ids.slice(0, 2));
    expect(ui.isForgetFailed).toBe(false);
    expect(ui.selected).toBeUndefined();
  });
});

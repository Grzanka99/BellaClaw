import { afterEach, describe, expect, test } from "bun:test";
import { listItemsTable, listsTable } from "@bellaclaw/database";
import type { TListOperation, TOption } from "@bellaclaw/shared";
import { createAssistantDatabase, registerApp } from "../../../test-utils";
import { createPwaTest, PASSWORD, waitFor } from "../../test-utils";
import { ListsState } from "./ListsState";

const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    await cleanup();
  }
});

type TListRows = { id: string; name: string; items: [string, string, boolean][] };

const SHOPPING: TListRows = {
  id: "l1",
  name: "Shopping",
  items: [
    ["i1", "Milk", true],
    ["i2", "Bread", false],
    ["i3", "Eggs", false],
  ],
};
const PACKING: TListRows = { id: "l2", name: "Packing", items: [["i4", "Charger", false]] };

// The lists screen opened on listId, its lists read as the stream's `check` asks and kept live by
// its `lists` events. changes: every list change the assistant got; refusals: the answers of the
// next changes, which are refused instead
async function opened(listId = "l1", lists: TListRows[] = [SHOPPING, PACKING]) {
  const database = await createAssistantDatabase();
  cleanups.push(database.remove);
  const pwa = createPwaTest(database.reader);
  const ada = await registerApp(pwa.gateway.sendApp, pwa.gateway.store, "ada");
  cleanups.push(await pwa.gateway.startFollowing());
  const changes: TListOperation[] = [];
  const refusals: { status: 403 | 404; error: string }[] = [];
  pwa.gateway.assistant.internalApi.updateLists = async (_accountId, update) => {
    changes.push(...update.operations);

    return refusals.shift() ?? { data: { lists: [], deletedListIds: [] } };
  };
  const app = pwa.start();
  cleanups.push(() => {
    app.foreground.value = false;
  });
  await app.accounts.signIn("ada", PASSWORD);
  const accountId = ada.publicId ?? "";
  const owner = `account:${accountId}`;

  // the server's lists from now on, as the assistant stores them
  async function setLists(next: TListRows[]) {
    await database.db.delete(listItemsTable);
    await database.db.delete(listsTable);

    for (const list of next) {
      await database.db.insert(listsTable).values({
        id: list.id,
        ownerKey: owner,
        name: list.name,
        createdAt: new Date(1_000),
        updatedAt: new Date(1_000),
      });

      for (const [position, [id, text, done]] of list.items.entries()) {
        await database.db.insert(listItemsTable).values({
          id,
          listId: list.id,
          text,
          done,
          position,
          createdAt: new Date(1_000),
          updatedAt: new Date(1_000),
        });
      }
    }
  }

  await setLists(lists);
  app.foreground.value = true;
  const state = new ListsState({ lists: app.lists, listId });

  // the next change the assistant got
  async function takeChange(): Promise<TOption<TListOperation>> {
    for (let attempt = 0; attempt < 3_000 && changes.length === 0; attempt++) {
      await Bun.sleep(1);
    }

    return changes.shift();
  }

  // the assistant's `lists` event of ada's account
  function pushLists() {
    pwa.gateway.assistant.push({ type: "lists", accountId });
  }

  return { state, refusals, setLists, takeChange, pushLists };
}

describe("ListsViewModelTest", () => {
  test("opens on the list with a chip per list and follows the stream", async () => {
    const { state, setLists, pushLists } = await opened("l2");

    const ui = await waitFor(state.uiState, (it) => it.list !== undefined);
    expect(ui.list?.name).toBe("Packing");
    expect(ui.lists.map((list) => list.name)).toEqual(["Shopping", "Packing"]);

    await setLists([
      {
        id: "l2",
        name: "Packing",
        items: [
          ["i4", "Charger", true],
          ["i5", "Passport", false],
        ],
      },
    ]);
    pushLists();
    const changed = await waitFor(state.uiState, (it) => it.list?.items.length === 2);
    expect(changed.list?.items.map((item) => item.done)).toEqual([true, false]);
    expect(changed.lists.length).toBe(1);
  });

  test("a tick shows at once and is sent", async () => {
    const { state, setLists, takeChange } = await opened();
    const bread = (await waitFor(state.uiState, (it) => it.list !== undefined)).list?.items[1];
    expect(bread?.text).toBe("Bread");
    const ticked = structuredClone(SHOPPING);
    ticked.items[1] = ["i2", "Bread", true];
    await setLists([ticked, PACKING]);

    state.toggle(bread ?? { id: "", text: "", done: false });

    expect(state.uiState.value.list?.items[1]?.done).toBe(true);
    expect(await takeChange()).toEqual({ op: "update_item", itemId: "i2", done: true });
    const answered = await waitFor(state.uiState, (it) => it.list?.items[1]?.done === true);
    expect(answered.list?.items.filter((item) => item.done).length).toBe(2);
  });

  test("a refused change is undone and says why", async () => {
    const { state, refusals } = await opened();
    const bread = (await waitFor(state.uiState, (it) => it.list !== undefined)).list?.items[1];
    refusals.push({ status: 404, error: "No item i2" });

    state.toggle(bread ?? { id: "", text: "", done: false });

    const refused = await waitFor(state.uiState, (it) => it.error !== undefined);
    expect(refused.error).toEqual({ kind: "server", status: 404, message: "No item i2" });
    expect(refused.list?.items[1]?.done).toBe(false);
  });

  test("edits the list and its items", async () => {
    const { state, takeChange } = await opened();
    const milk = (await waitFor(state.uiState, (it) => it.list !== undefined)).list?.items[0];

    state.onAddDraftChange("  Butter ");
    state.add();
    expect(await takeChange()).toEqual({ op: "add_items", listId: "l1", items: ["Butter"] });
    expect(state.uiState.value.addDraft).toBe("");

    state.startEdit(milk ?? { id: "", text: "", done: false });
    state.onEditChange("Oat milk");
    state.commitEdit();
    expect(await takeChange()).toEqual({ op: "update_item", itemId: "i1", text: "Oat milk" });

    state.move("i3", 0);
    expect(await takeChange()).toEqual({ op: "move_item", itemId: "i3", toIndex: 0 });

    state.delete(milk ?? { id: "", text: "", done: false });
    expect(await takeChange()).toEqual({ op: "delete_item", itemId: "i1" });

    state.openRename();
    state.onRenameChange("Groceries");
    state.confirmRename();
    expect(await takeChange()).toEqual({ op: "rename_list", listId: "l1", name: "Groceries" });
    expect(state.uiState.value.dialog).toBeUndefined();
  });

  test("an item takes no change until the server gives it an id; adds go on", async () => {
    const { state, setLists, takeChange } = await opened();
    await waitFor(state.uiState, (it) => it.list !== undefined);
    const added = structuredClone(SHOPPING);
    added.items.push(["i5", "Butter", false], ["i6", "Jam", false]);
    await setLists([added, PACKING]);

    state.onAddDraftChange("Butter");
    state.add();
    state.onAddDraftChange("Jam");
    state.add();
    const butter = state.uiState.value.list?.items[3] ?? { id: "", text: "", done: false };
    state.toggle(butter);
    state.startEdit(butter);
    state.delete(butter);
    state.move(butter.id, 0);

    expect(state.uiState.value.list?.items.slice(3).map((item) => item.done)).toEqual([
      false,
      false,
    ]);
    expect(state.uiState.value.editing).toBeUndefined();
    expect(await takeChange()).toEqual({ op: "add_items", listId: "l1", items: ["Butter"] });
    expect(await takeChange()).toEqual({ op: "add_items", listId: "l1", items: ["Jam"] });
    // settled: both rows have their server ids and nothing is pending
    const answered = await waitFor(
      state.uiState,
      (it) => it.list?.items.map((item) => item.id).join() === "i1,i2,i3,i5,i6",
    );
    expect(answered.list?.items.slice(3).map((item) => item.text)).toEqual(["Butter", "Jam"]);

    state.toggle(answered.list?.items[3] ?? butter);
    expect(await takeChange()).toEqual({ op: "update_item", itemId: "i5", done: true });
  });

  test("a refused delete of the last list keeps the screen and says why", async () => {
    const { state, refusals, takeChange } = await opened("l1", [SHOPPING]);
    await waitFor(state.uiState, (it) => it.list !== undefined);
    refusals.push({ status: 403, error: "Only the list's owner can delete it" });

    state.openDelete();
    state.confirmDelete();

    expect(state.uiState.value.isGone).toBe(false);
    expect(await takeChange()).toEqual({ op: "delete_list", listId: "l1" });
    const refused = await waitFor(state.uiState, (it) => it.list !== undefined);
    expect(refused.error).toEqual({
      kind: "server",
      status: 403,
      message: "Only the list's owner can delete it",
    });
    expect(refused.isGone).toBe(false);
  });

  test("deleting the last list closes the screen", async () => {
    const { state, setLists, takeChange } = await opened("l1", [SHOPPING]);
    await waitFor(state.uiState, (it) => it.list !== undefined);
    await setLists([]);

    state.openDelete();
    state.confirmDelete();

    expect(await takeChange()).toEqual({ op: "delete_list", listId: "l1" });
    expect((await waitFor(state.uiState, (it) => it.isGone)).isGone).toBe(true);
  });
});

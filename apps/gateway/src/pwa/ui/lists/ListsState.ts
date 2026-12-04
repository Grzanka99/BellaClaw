import type { TOption } from "@bellaclaw/shared";
import type { ListsRepository } from "../../data/ListsRepository";
import { derived, MutableState, type TState } from "../../data/State";
import type { TAccountError } from "../../model/Account";
import { isUnsaved, type TTodoItem, type TTodoList } from "../../model/TodoList";

// the item itemId being edited and its text so far
export type TItemEdit = { itemId: string; text: string };

// a dialog of the screen's menu
export enum EListDialog {
  Rename = "rename",
  Delete = "delete",
}

// lists: every list shown, for the chips; empty until the lists are read. list: the list on
// screen, the one picked, else the first. isGone: the lists are read, none is left to show and no
// delete is waiting for its answer, so a refused one shows why; the screen then closes. addDraft:
// the new item's text. dialogList: the list the open dialog was opened for. renameDraft: the name
// typed in the rename dialog. error: why the last change was not made, until the next change
export type TListsUiState = {
  lists: TTodoList[];
  list: TOption<TTodoList>;
  isGone: boolean;
  addDraft: string;
  editing: TOption<TItemEdit>;
  dialog: TOption<EListDialog>;
  dialogList: TOption<TTodoList>;
  renameDraft: string;
  error: TOption<TAccountError>;
};

const EMPTY: TListsUiState = {
  lists: [],
  list: undefined,
  isGone: false,
  addDraft: "",
  editing: undefined,
  dialog: undefined,
  dialogList: undefined,
  renameDraft: "",
  error: undefined,
};

// the item being edited, the open dialog and the list it was opened for, the rename draft, and
// how many list deletes wait for their answer
type TLocal = {
  editing: TOption<TItemEdit>;
  dialog: TOption<EListDialog>;
  dialogListId: TOption<string>;
  renameDraft: string;
  deletes: number;
};

// The lists screen, opened on listId; the chips switch to another list. An item added here takes
// no tick, edit, delete or move until the server's answer gives it an id.
export class ListsState {
  readonly #lists: ListsRepository;
  readonly #selected: MutableState<string>;
  readonly #addDraft = new MutableState("");
  readonly #local = new MutableState<TLocal>({
    editing: undefined,
    dialog: undefined,
    dialogListId: undefined,
    renameDraft: "",
    deletes: 0,
  });
  readonly uiState: TState<TListsUiState>;

  constructor(options: { lists: ListsRepository; listId: string }) {
    const { lists } = options;
    this.#lists = lists;
    this.#selected = new MutableState(options.listId);
    this.uiState = derived(
      [lists.lists, lists.error, this.#selected, this.#addDraft, this.#local],
      () => {
        const shown = lists.lists.value;

        if (shown === undefined) {
          return EMPTY;
        }

        const local = this.#local.value;
        const list = shown.find((it) => it.id === this.#selected.value) ?? shown[0];
        // a dialog closes once its list is gone, so it never acts on another one
        const dialogList = shown.find((it) => it.id === local.dialogListId);
        let dialog: TOption<EListDialog>;

        if (dialogList !== undefined) {
          dialog = local.dialog;
        }

        return {
          lists: shown,
          list,
          isGone: list === undefined && local.deletes === 0,
          addDraft: this.#addDraft.value,
          editing: local.editing,
          dialog,
          dialogList,
          renameDraft: local.renameDraft,
          error: lists.error.value,
        };
      },
    );
  }

  select(listId: string) {
    this.commitEdit();
    this.#selected.value = listId;
  }

  toggle(item: TTodoItem) {
    if (isUnsaved(item)) {
      return;
    }

    this.#lists.change({ kind: "setDone", itemId: item.id, done: !item.done });
  }

  startEdit(item: TTodoItem) {
    if (isUnsaved(item)) {
      return;
    }

    this.commitEdit();
    this.#local.update((it) => ({ ...it, editing: { itemId: item.id, text: item.text } }));
  }

  onEditChange(text: string) {
    this.#local.update((state) => {
      if (state.editing === undefined) {
        return state;
      }

      return { ...state, editing: { ...state.editing, text } };
    });
  }

  // saves the edited text if it changed; a blank text keeps the item as it was
  commitEdit() {
    const edit = this.#local.value.editing;

    if (edit === undefined) {
      return;
    }

    this.#local.update((it) => ({ ...it, editing: undefined }));
    const text = edit.text.trim();
    const item = this.uiState.value.list?.items.find((it) => it.id === edit.itemId);

    if (item !== undefined && text !== "" && text !== item.text) {
      this.#lists.change({ kind: "editItem", itemId: item.id, text });
    }
  }

  onAddDraftChange(text: string) {
    this.#addDraft.value = text;
  }

  // adds the draft as the list's last item
  add() {
    const list = this.uiState.value.list;
    const text = this.#addDraft.value.trim();

    if (list === undefined || text === "") {
      return;
    }

    this.#lists.change({ kind: "addItem", listId: list.id, text });
    this.#addDraft.value = "";
  }

  delete(item: TTodoItem) {
    if (isUnsaved(item)) {
      return;
    }

    if (this.#local.value.editing?.itemId === item.id) {
      this.#local.update((it) => ({ ...it, editing: undefined }));
    }

    this.#lists.change({ kind: "deleteItem", itemId: item.id });
  }

  move(itemId: string, toIndex: number) {
    const item = this.uiState.value.list?.items.find((it) => it.id === itemId);

    if (item === undefined || isUnsaved(item)) {
      return;
    }

    this.#lists.change({ kind: "moveItem", itemId, toIndex });
  }

  openRename() {
    const list = this.uiState.value.list;

    if (list !== undefined) {
      this.#local.update((it) => ({
        ...it,
        dialog: EListDialog.Rename,
        dialogListId: list.id,
        renameDraft: list.name,
      }));
    }
  }

  onRenameChange(text: string) {
    this.#local.update((it) => ({ ...it, renameDraft: text }));
  }

  confirmRename() {
    const list = this.uiState.value.list;
    const local = this.#local.value;

    if (list === undefined || list.id !== local.dialogListId) {
      this.dismissDialog();
      return;
    }

    const name = local.renameDraft.trim();

    if (name === "") {
      return;
    }

    if (name !== list.name) {
      this.#lists.change({ kind: "renameList", listId: list.id, name });
    }

    this.dismissDialog();
  }

  openDelete() {
    const list = this.uiState.value.list;

    if (list !== undefined) {
      this.#local.update((it) => ({ ...it, dialog: EListDialog.Delete, dialogListId: list.id }));
    }
  }

  confirmDelete() {
    const listId = this.#local.value.dialogListId;

    if (listId !== undefined) {
      this.#local.update((it) => ({ ...it, deletes: it.deletes + 1 }));
      void this.#lists.change({ kind: "deleteList", listId }).then(() => {
        this.#local.update((it) => ({ ...it, deletes: it.deletes - 1 }));
      });
    }

    this.dismissDialog();
  }

  dismissDialog() {
    this.#local.update((it) => ({ ...it, dialog: undefined, dialogListId: undefined }));
  }
}

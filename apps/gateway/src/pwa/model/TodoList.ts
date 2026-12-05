import type { TOption } from "@bellaclaw/shared";

const FINISHED_KEPT_MS = 3_600_000;

export type TTodoItem = { id: string; text: string; done: boolean };

// the id of an item added in the app until the server's answer gives it one
export const UNSAVED_ID_PREFIX = "pending-";

// added in the app and not answered yet: it has no server id, so it takes no change
export function isUnsaved(item: TTodoItem): boolean {
  return item.id.startsWith(UNSAVED_ID_PREFIX);
}

// A to-do list of the account, its items in order. endsAt is when it ends (epoch ms), undefined for
// never; updatedAt is its last change, an item's included
export type TTodoList = {
  id: string;
  name: string;
  endsAt: TOption<number>;
  updatedAt: number;
  items: TTodoItem[];
};

export function doneCount(list: TTodoList): number {
  return list.items.filter((item) => item.done).length;
}

// every item is ticked, and there is at least one
export function isFinished(list: TTodoList): boolean {
  return list.items.length > 0 && list.items.every((item) => item.done);
}

// When the app stops showing it: its end, else, once finished, an hour after its last change;
// undefined while it stays
export function disappearsAt(list: TTodoList): TOption<number> {
  if (list.endsAt !== undefined) {
    return list.endsAt;
  }

  if (isFinished(list)) {
    return list.updatedAt + FINISHED_KEPT_MS;
  }

  return undefined;
}

// One change of a list made in the app. moveItem: moves the item to toIndex of its list
export type TListChange =
  | { kind: "setDone"; itemId: string; done: boolean }
  | { kind: "editItem"; itemId: string; text: string }
  | { kind: "addItem"; listId: string; text: string }
  | { kind: "moveItem"; itemId: string; toIndex: number }
  | { kind: "deleteItem"; itemId: string }
  | { kind: "renameList"; listId: string; name: string }
  | { kind: "deleteList"; listId: string };

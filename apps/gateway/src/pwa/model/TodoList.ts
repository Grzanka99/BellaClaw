import type { TOption } from "@bellaclaw/shared";

const FINISHED_KEPT_MS = 3_600_000;

export type TTodoItem = { id: string; text: string; done: boolean };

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

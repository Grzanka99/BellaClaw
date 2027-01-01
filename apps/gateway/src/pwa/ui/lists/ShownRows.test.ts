import { describe, expect, test } from "bun:test";
import type { TTodoItem } from "../../model/TodoList";
import { closed, nextShownRows, opened, shownRows, type TShownRow } from "./ShownRows";

const milk: TTodoItem = { id: "i1", text: "Milk", done: false };
const bread: TTodoItem = { id: "i2", text: "Bread", done: false };
const eggs: TTodoItem = { id: "i3", text: "Eggs", done: false };

function described(rows: TShownRow[]): string[] {
  return rows.map(
    (row) =>
      `${row.key}:${row.item.text}${row.isLeaving ? " leaving" : ""}${row.isNew ? " new" : ""}`,
  );
}

describe("ShownRowsTest", () => {
  test("a list shown first opens no row", () => {
    expect(described(shownRows([milk, bread]))).toEqual(["i1:Milk", "i2:Bread"]);
  });

  test("a deleted item's row closes where it was, then goes", () => {
    const shown = nextShownRows(shownRows([milk, bread, eggs]), [milk, eggs]);

    expect(described(shown)).toEqual(["i1:Milk", "i2:Bread leaving", "i3:Eggs"]);
    expect(described(closed(shown, "i2"))).toEqual(["i1:Milk", "i3:Eggs"]);
  });

  test("a row whose item comes back opens again in place", () => {
    const closing = nextShownRows(shownRows([milk, bread, eggs]), [milk, eggs]);

    const back = nextShownRows(closing, [milk, bread, eggs]);

    expect(described(back)).toEqual(["i1:Milk", "i2:Bread", "i3:Eggs"]);
    expect(closed(back, "i2")).toEqual(back);
  });

  test("an item added here keeps its row when the server saves it", () => {
    const added = nextShownRows(shownRows([milk]), [
      milk,
      { id: "pending-1", text: "Bread", done: false },
    ]);
    expect(described(added)).toEqual(["i1:Milk", "pending-1:Bread new"]);

    const saved = nextShownRows(added, [milk, bread]);

    expect(described(saved)).toEqual(["i1:Milk", "pending-1:Bread new"]);
    expect(described(opened(saved, "pending-1"))).toEqual(["i1:Milk", "pending-1:Bread"]);
  });

  test("an item the assistant adds opens, and moved rows keep their keys", () => {
    const shown = nextShownRows(shownRows([milk, bread]), [bread, eggs, milk]);

    expect(described(shown)).toEqual(["i2:Bread", "i3:Eggs new", "i1:Milk"]);
  });
});

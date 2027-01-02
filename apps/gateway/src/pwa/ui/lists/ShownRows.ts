import { isUnsaved, type TTodoItem } from "../../model/TodoList";

// A row on screen. key stays while the row shows, even when the server gives an added item its id.
// isLeaving: its item is gone and the row closes; isNew: it came after the list was first shown
// and has not finished opening
export type TShownRow = { key: string; item: TTodoItem; isLeaving: boolean; isNew: boolean };

// the rows of a list shown first: every item, in place
export function shownRows(items: TTodoItem[]): TShownRow[] {
  return items.map((item) => ({ key: item.id, item, isLeaving: false, isNew: false }));
}

// The rows for items after shown: each item in its order, a row whose item is gone kept where it
// was, closing, and a row whose item is back open again. An item the server saved takes the row of
// the unsaved one with its text, so it does not open again
export function nextShownRows(shown: TShownRow[], items: TTodoItem[]): TShownRow[] {
  const byItemId = new Map(shown.map((row) => [row.item.id, row]));
  const ids = new Set(items.map((item) => item.id));
  const replaced = shown.filter(
    (row) => !row.isLeaving && !ids.has(row.item.id) && isUnsaved(row.item),
  );
  const live = items.map((item): TShownRow => {
    const row = byItemId.get(item.id);

    if (row !== undefined) {
      return { ...row, item, isLeaving: false };
    }

    const unsaved = replaced.find((it) => it.item.text === item.text);

    if (unsaved !== undefined) {
      replaced.splice(replaced.indexOf(unsaved), 1);
      return { ...unsaved, item };
    }

    return { key: item.id, item, isLeaving: false, isNew: true };
  });
  const result = [...live];
  const placed = new Set(live.map((row) => row.key));

  for (const [index, row] of shown.entries()) {
    if (placed.has(row.key)) {
      continue;
    }

    // after the nearest row before it that still shows, else first
    let at = 0;

    for (let before = index - 1; before >= 0; before--) {
      const key = shown[before]?.key;

      if (key !== undefined && placed.has(key)) {
        at = result.findIndex((it) => it.key === key) + 1;
        break;
      }
    }

    result.splice(at, 0, { ...row, isLeaving: true });
    placed.add(row.key);
  }

  return result;
}

// the row key has finished opening
export function opened(rows: TShownRow[], key: string): TShownRow[] {
  return rows.map((row) => {
    if (row.key === key) {
      return { ...row, isNew: false };
    }

    return row;
  });
}

// the row key has closed, unless its item came back meanwhile
export function closed(rows: TShownRow[], key: string): TShownRow[] {
  return rows.filter((row) => row.key !== key || !row.isLeaving);
}

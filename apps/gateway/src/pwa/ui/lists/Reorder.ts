import type { TOption } from "@bellaclaw/shared";
import { MutableState } from "../../data/State";

// order: the rows' keys as dragged so far; draggedId: the row being dragged, drawn offset off its
// place
export type TReorder = { order: string[]; draggedId: TOption<string>; offset: number };

const IDLE: TReorder = { order: [], draggedId: undefined, offset: 0 };

// Drag to reorder the rows of a list, by their keys. The dragged row's place follows from how far the finger has
// moved and the rows as they were when the drag started: it has passed a row below once its centre
// is past that row's top, and a row above once its centre is above that row's bottom. So the same
// distance always gives the same place, a drag past either end lands at that end, and a finger
// back where it started moves nothing. The row stays where the finger holds it. On release onMove
// gets the row's new index, if it moved.
export class ReorderState {
  readonly state = new MutableState<TReorder>(IDLE);
  readonly #onMove: (key: string, toIndex: number) => void;
  // the rows when the drag started: their order, heights by key, and tops
  #items: string[] = [];
  #heights: ReadonlyMap<string, number> = new Map();
  #tops: number[] = [];
  #startIndex = -1;
  // how far the finger has moved since the drag started
  #moved = 0;

  constructor(onMove: (key: string, toIndex: number) => void) {
    this.#onMove = onMove;
  }

  // heights: each row's height, by key
  start(key: string, keys: string[], heights: ReadonlyMap<string, number>) {
    this.#items = keys;
    this.#heights = heights;
    this.#tops = this.#topsOf(keys);
    this.#startIndex = keys.indexOf(key);
    this.#moved = 0;
    this.state.value = { order: keys, draggedId: key, offset: 0 };
  }

  drag(dy: number) {
    const draggedId = this.state.value.draggedId;
    const dragged = this.#items[this.#startIndex];

    if (draggedId === undefined || dragged === undefined) {
      return;
    }

    this.#moved += dy;
    const from = this.#startIndex;
    const top = (this.#tops[from] ?? 0) + this.#moved;
    const center = top + (this.#heights.get(draggedId) ?? 0) / 2;
    let to = from;

    for (const [index, item] of this.#items.entries()) {
      const itemTop = this.#tops[index] ?? 0;

      if (index > from && center >= itemTop) {
        to += 1;
      } else if (index < from && center < itemTop + (this.#heights.get(item) ?? 0)) {
        to -= 1;
      }
    }

    const order = this.#items.filter((item) => item !== dragged);
    order.splice(to, 0, dragged);

    // the row stays under the finger at its new place
    this.state.value = { order, draggedId, offset: top - (this.#topsOf(order)[to] ?? 0) };
  }

  end() {
    const { order, draggedId } = this.state.value;

    if (draggedId === undefined) {
      return;
    }

    const index = order.indexOf(draggedId);

    if (index !== this.#startIndex) {
      this.#onMove(draggedId, index);
    }

    this.state.value = IDLE;
  }

  // each row's top in order, from the first row's
  #topsOf(order: string[]): number[] {
    let top = 0;

    return order.map((key) => {
      const itemTop = top;
      top += this.#heights.get(key) ?? 0;

      return itemTop;
    });
  }
}

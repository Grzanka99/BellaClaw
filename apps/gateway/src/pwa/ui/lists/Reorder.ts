import type { TOption } from "@bellaclaw/shared";
import { MutableState } from "../../data/State";

// order: the rows' keys as dragged so far; draggedKey: the key of the row being dragged, drawn offset off its
// place
export type TReorder = { order: string[]; draggedKey: TOption<string>; offset: number };

const IDLE: TReorder = { order: [], draggedKey: undefined, offset: 0 };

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
  #keys: string[] = [];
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
    this.#keys = keys;
    this.#heights = heights;
    this.#tops = this.#topsOf(keys);
    this.#startIndex = keys.indexOf(key);
    this.#moved = 0;
    this.state.value = { order: keys, draggedKey: key, offset: 0 };
  }

  drag(dy: number) {
    const draggedKey = this.state.value.draggedKey;
    const dragged = this.#keys[this.#startIndex];

    if (draggedKey === undefined || dragged === undefined) {
      return;
    }

    this.#moved += dy;
    const from = this.#startIndex;
    const top = (this.#tops[from] ?? 0) + this.#moved;
    const center = top + (this.#heights.get(draggedKey) ?? 0) / 2;
    let to = from;

    for (const [index, key] of this.#keys.entries()) {
      const keyTop = this.#tops[index] ?? 0;

      if (index > from && center >= keyTop) {
        to += 1;
      } else if (index < from && center < keyTop + (this.#heights.get(key) ?? 0)) {
        to -= 1;
      }
    }

    const order = this.#keys.filter((key) => key !== dragged);
    order.splice(to, 0, dragged);

    // the row stays under the finger at its new place
    this.state.value = { order, draggedKey, offset: top - (this.#topsOf(order)[to] ?? 0) };
  }

  end() {
    const { order, draggedKey } = this.state.value;

    if (draggedKey === undefined) {
      return;
    }

    const index = order.indexOf(draggedKey);

    if (index !== this.#startIndex) {
      this.#onMove(draggedKey, index);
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

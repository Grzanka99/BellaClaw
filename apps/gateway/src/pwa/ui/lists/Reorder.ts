import type { TOption } from "@bellaclaw/shared";
import { MutableState } from "../../data/State";
import type { TTodoItem } from "../../model/TodoList";

// order: the items as dragged so far; draggedId: the row being dragged, drawn offset off its place
export type TReorder = { order: TTodoItem[]; draggedId: TOption<string>; offset: number };

const IDLE: TReorder = { order: [], draggedId: undefined, offset: 0 };

// Drag to reorder the rows of a list. While a row is dragged, it takes the place of the furthest
// row its centre has entered in the direction it moves, so it never swaps back while it moves on,
// and a drag past either end lands at that end. It stays where the finger holds it. The rows' heights are taken when the
// drag starts, so the places follow from the order and never from a layout not drawn yet. On
// release onMove gets the row's new index, if it moved.
export class ReorderState {
  readonly state = new MutableState<TReorder>(IDLE);
  readonly #onMove: (itemId: string, toIndex: number) => void;
  #heights: ReadonlyMap<string, number> = new Map();
  #startIndex = -1;

  constructor(onMove: (itemId: string, toIndex: number) => void) {
    this.#onMove = onMove;
  }

  // heights: each row's height, by item id
  start(itemId: string, items: TTodoItem[], heights: ReadonlyMap<string, number>) {
    this.#heights = heights;
    this.#startIndex = items.findIndex((item) => item.id === itemId);
    this.state.value = { order: items, draggedId: itemId, offset: 0 };
  }

  drag(dy: number) {
    const { order, draggedId, offset } = this.state.value;

    if (draggedId === undefined) {
      return;
    }

    const tops = this.#tops(order);
    const from = order.findIndex((item) => item.id === draggedId);
    const top = tops[from] ?? 0;
    const moved = offset + dy;
    const center = top + moved + (this.#heights.get(draggedId) ?? 0) / 2;
    let to = from;

    if (dy > 0) {
      to = Math.max(
        from,
        tops.findLastIndex((itemTop, index) => index > from && center >= itemTop),
      );
    } else if (dy < 0) {
      const above = order.findIndex(
        (item, index) =>
          index < from && center < (tops[index] ?? 0) + (this.#heights.get(item.id) ?? 0),
      );

      if (above !== -1) {
        to = above;
      }
    }

    if (to === from) {
      this.state.value = { order, draggedId, offset: moved };
      return;
    }

    const next = order.filter((item) => item.id !== draggedId);
    const dragged = order[from];

    if (dragged !== undefined) {
      next.splice(to, 0, dragged);
    }

    // the row stays under the finger at its new place
    this.state.value = {
      order: next,
      draggedId,
      offset: top + moved - (this.#tops(next)[to] ?? 0),
    };
  }

  end() {
    const { order, draggedId } = this.state.value;

    if (draggedId === undefined) {
      return;
    }

    const index = order.findIndex((item) => item.id === draggedId);

    if (index !== this.#startIndex) {
      this.#onMove(draggedId, index);
    }

    this.state.value = IDLE;
  }

  // each row's top in order, from the first row's
  #tops(order: TTodoItem[]): number[] {
    let top = 0;

    return order.map((item) => {
      const itemTop = top;
      top += this.#heights.get(item.id) ?? 0;

      return itemTop;
    });
  }
}

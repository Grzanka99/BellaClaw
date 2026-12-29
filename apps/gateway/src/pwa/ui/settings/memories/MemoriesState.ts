import type { TOption } from "@bellaclaw/shared";
import type { FactsRepository } from "../../../data/FactsRepository";
import { derived, MutableState, type TState } from "../../../data/State";
import type { TAccountError } from "../../../model/Account";
import type { TFact, TFactCloud, TFactLink } from "../../../model/Fact";
import { mapLoadable, type TLoadable } from "../../../model/Settings";

// selected: the fact whose sheet is open. isConfirmingForget: the confirmation of forgetting it
// shows. isForgetting: a forget runs; until it ends no other fact opens. isForgetFailed:
// forgetting selected failed; Forget tries again
export type TMemoriesUiState = {
  isLoading: boolean;
  loadError: TOption<TAccountError>;
  facts: TFact[];
  links: TFactLink[];
  essentialCount: number;
  selected: TOption<TFact>;
  isConfirmingForget: boolean;
  isForgetting: boolean;
  isForgetFailed: boolean;
};

type TLocal = {
  selectedId: TOption<number>;
  isConfirmingForget: boolean;
  isForgetting: boolean;
  isForgetFailed: boolean;
};

const IDLE: TLocal = {
  selectedId: undefined,
  isConfirmingForget: false,
  isForgetting: false,
  isForgetFailed: false,
};

const EMPTY: TMemoriesUiState = {
  isLoading: true,
  loadError: undefined,
  facts: [],
  links: [],
  essentialCount: 0,
  selected: undefined,
  isConfirmingForget: false,
  isForgetting: false,
  isForgetFailed: false,
};

// The facts BellaClaw remembers, read once when the screen opens; nothing updates them while it is
// open. A forgotten fact leaves the facts at once and the others keep their places.
export class MemoriesState {
  readonly #facts: FactsRepository;
  readonly #cloud = new MutableState<TLoadable<TFactCloud>>({ kind: "loading" });
  readonly #local = new MutableState<TLocal>(IDLE);
  readonly uiState: TState<TMemoriesUiState>;

  constructor(facts: FactsRepository) {
    this.#facts = facts;
    this.uiState = derived([this.#cloud, this.#local], () => {
      const cloud = this.#cloud.value;
      const local = this.#local.value;

      if (cloud.kind === "loading") {
        return EMPTY;
      }

      if (cloud.kind === "failed") {
        return { ...EMPTY, isLoading: false, loadError: cloud.error };
      }

      const all = cloud.value.facts;
      const selected = all.find((fact) => fact.id === local.selectedId);

      return {
        isLoading: false,
        loadError: undefined,
        facts: all,
        links: cloud.value.links,
        essentialCount: all.filter((fact) => fact.isEssential).length,
        selected,
        isConfirmingForget: local.isConfirmingForget,
        isForgetting: local.isForgetting,
        isForgetFailed: local.isForgetFailed && selected !== undefined,
      };
    });
    void this.#load();
  }

  retry() {
    void this.#load();
  }

  // opens the sheet of the fact id
  select(id: number) {
    if (!this.#local.value.isForgetting) {
      this.#local.value = { ...IDLE, selectedId: id };
    }
  }

  // opens the fact step places after the open one, around the end; with none open, the first or
  // the last
  step(step: number) {
    const cloud = this.#cloud.value;

    if (cloud.kind !== "loaded") {
      return;
    }

    const facts = cloud.value.facts;
    const current = facts.findIndex((fact) => fact.id === this.#local.value.selectedId);
    let from = Math.max(current, 0);

    if (current === -1 && step > 0) {
      from = -1;
    }

    const next = facts[(((from + step) % facts.length) + facts.length) % facts.length];

    if (next !== undefined) {
      this.select(next.id);
    }
  }

  // closes the sheet; a forget that runs goes on
  close() {
    this.#local.update((local) => ({
      ...local,
      selectedId: undefined,
      isConfirmingForget: false,
      isForgetFailed: false,
    }));
  }

  openForget() {
    this.#local.update((local) => ({ ...local, isConfirmingForget: true }));
  }

  dismissForget() {
    this.#local.update((local) => ({ ...local, isConfirmingForget: false }));
  }

  // forgets the open fact: once done its dot and links leave and its sheet closes; a failure keeps
  // it open and says so
  async confirmForget() {
    const local = this.#local.value;
    const id = local.selectedId;

    if (id === undefined || local.isForgetting) {
      return;
    }

    this.#local.value = {
      ...local,
      isConfirmingForget: false,
      isForgetting: true,
      isForgetFailed: false,
    };
    const error = await this.#facts.forget(id);

    if (error === undefined) {
      this.#cloud.update((cloud) =>
        mapLoadable(cloud, (value) => ({
          facts: value.facts.filter((fact) => fact.id !== id),
          links: value.links.filter((link) => link.source !== id && link.target !== id),
        })),
      );
      this.#local.update((current) => ({ ...current, isForgetting: false }));
    } else {
      this.#local.update((current) => ({ ...current, isForgetting: false, isForgetFailed: true }));
    }
  }

  async #load() {
    this.#cloud.value = { kind: "loading" };
    this.#cloud.value = await this.#facts.facts();
  }
}

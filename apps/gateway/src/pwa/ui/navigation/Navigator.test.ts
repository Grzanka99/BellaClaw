import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { TOption } from "@bellaclaw/shared";
import { Navigator, type TNavEntry } from "./Navigator";

type TFakeWatcher = { onclose: TOption<() => void>; isDestroyed: boolean; destroy: () => void };

const page = {
  entries: [] as unknown[],
  index: 0,
  isActivated: false,
  watchers: [] as TFakeWatcher[],
};

// the browser's history, which answers a step with a popstate a moment later
const fakeHistory = {
  get state() {
    return page.entries[page.index];
  },
  pushState(state: unknown) {
    page.entries = [...page.entries.slice(0, page.index + 1), state];
    page.index += 1;
  },
  replaceState(state: unknown) {
    page.entries[page.index] = state;
  },
  back() {
    fakeHistory.go(-1);
  },
  forward() {
    fakeHistory.go(1);
  },
  go(delta: number) {
    page.index += delta;
    setTimeout(() => {
      window.dispatchEvent(Object.assign(new Event("popstate"), { state: fakeHistory.state }));
    });
  },
};

class FakeCloseWatcher implements TFakeWatcher {
  onclose: TOption<() => void> = undefined;
  isDestroyed = false;

  constructor() {
    page.watchers.push(this);
  }

  destroy() {
    this.isDestroyed = true;
  }
}

const popped = () => new Promise((resolve) => setTimeout(resolve, 5));

function start() {
  const navigator = new Navigator<TNavEntry>({ id: 0, name: "home" }, () => {});
  navigator.listen();

  return navigator;
}

describe("Navigator", () => {
  beforeEach(() => {
    Object.assign(page, { entries: [undefined], index: 0, isActivated: false, watchers: [] });
    Object.assign(globalThis, {
      window: new EventTarget(),
      history: fakeHistory,
      CloseWatcher: FakeCloseWatcher,
    });
    Object.defineProperty(globalThis.navigator, "userActivation", {
      configurable: true,
      get: () => ({ isActive: page.isActivated }),
    });
  });

  afterEach(() => {
    for (const name of ["window", "history", "CloseWatcher"]) {
      Reflect.deleteProperty(globalThis, name);
    }

    Reflect.deleteProperty(globalThis.navigator, "userActivation");
  });

  test("outside a tap each Back goes to a close watcher, which steps the history back one screen; back at the start it is gone, so Back leaves", async () => {
    const navigator = start();
    const chat = { id: 1, name: "chat" };
    navigator.pushNow(chat);
    navigator.pushNow({ id: 2, name: "link" });
    expect(page.watchers.length).toBe(1);

    page.watchers[0]?.onclose?.();
    await popped();
    expect(navigator.stack.value.map((entry) => entry.name)).toEqual(["home", "chat"]);
    expect(page.watchers.length).toBe(2);

    navigator.pushNow({ id: 3, name: "link" });
    expect(page.watchers.length).toBe(2);
    navigator.close(chat);
    await popped();

    expect(navigator.stack.value.map((entry) => entry.name)).toEqual(["home"]);
    expect(page.index).toBe(0);
    expect(page.watchers[1]?.isDestroyed).toBe(true);
  });

  test("closing screens from under a sheet's and a dialog's entries steps back past them to the screen below", async () => {
    const navigator = start();
    const settings = { id: 1, name: "settings" };
    page.isActivated = true;
    navigator.pushNow(settings);
    navigator.pushNow({ id: 2, name: "memories" });
    fakeHistory.pushState({ ...(fakeHistory.state as object), sheet: 1 });
    fakeHistory.pushState({ ...(fakeHistory.state as object), sheet: 2 });

    navigator.close(settings);
    await popped();
    await popped();

    expect(navigator.stack.value.map((entry) => entry.name)).toEqual(["home"]);
    expect(page.index).toBe(0);
  });

  test("a screen a tap opens gets no close watcher: Back is the browser's own; one opened later without a tap, as by a notification, gets one", async () => {
    const navigator = start();
    const chat = { id: 1, name: "chat" };
    page.isActivated = true;

    navigator.pushNow(chat);
    expect(page.watchers).toEqual([]);
    expect(page.index).toBe(1);

    navigator.close(chat);
    await popped();
    page.isActivated = false;
    navigator.pushNow({ id: 2, name: "chat" });

    expect(page.watchers.length).toBe(1);
  });
  test("a tapped screen grows out of the tap and shrinks back; Back while it opens and a tap while it closes turn it round", async () => {
    const navigator = start();
    const home = navigator.stack.value[0] as TNavEntry;
    const settings = { id: 1, name: "settings" };
    page.isActivated = true;

    navigator.push(home, settings);
    navigator.push(home, { id: 2, name: "settings" });
    expect(navigator.stack.value).toEqual([home, settings]);
    expect(navigator.transition.value).toEqual({
      direction: "forward",
      leaving: home,
      fades: false,
    });

    navigator.back(settings);
    expect(navigator.stack.value).toEqual([home]);
    expect(navigator.transition.value).toEqual({
      direction: "back",
      leaving: settings,
      fades: false,
    });

    navigator.push(home, { id: 3, name: "settings" });
    expect(navigator.stack.value).toEqual([home, settings]);
    await popped();
    await popped();
    expect(page.index).toBe(1);

    navigator.endTransition();
    fakeHistory.back();
    await popped();
    expect(navigator.stack.value).toEqual([home]);
  });

  test("a screen the app opens or closes by itself fades", async () => {
    const navigator = start();
    const link = { id: 1, name: "link" };

    navigator.pushNow(link);
    expect(navigator.transition.value?.fades).toBe(true);

    navigator.endTransition();
    navigator.close(link);
    await popped();
    expect(navigator.transition.value).toEqual({ direction: "back", leaving: link, fades: true });
  });
});

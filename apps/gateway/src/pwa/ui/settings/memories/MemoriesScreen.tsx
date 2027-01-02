/** @jsxImportSource hono/jsx/dom */
import { useEffect, useRef } from "hono/jsx/dom";
import { strings } from "../../../strings";
import { webStrings } from "../../../webStrings";
import { IconButton, TextButton } from "../../components/Buttons";
import { Icon } from "../../components/Icon";
import { LoadFailedContent, LoadingContent } from "../../components/LoadState";
import { useStateValue } from "../../components/useStateValue";
import { FactSheet } from "./FactSheet";
import type { MemoriesState, TMemoriesUiState } from "./MemoriesState";
import { MemoryCloud } from "./MemoryCloud";

// the history entries the open sheet and the dialog above it add on the screen's index
const STEP_KEY = "memories";

function stepOf(state: unknown): number {
  if (typeof state === "object" && state !== null && STEP_KEY in state) {
    const step = state[STEP_KEY];

    if (typeof step === "number") {
      return step;
    }
  }

  return 0;
}

// "Drift": a large title over the facts' cloud, the counts' pill under it and, once a dot is
// tapped, its fact's sheet over the bottom; or the loading, failed or empty state. Forget asks
// first in a dialog. The sheet and the dialog are each a history entry, so Back closes the dialog,
// then the sheet, then the screen
export function MemoriesScreen({ state, onBack }: { state: MemoriesState; onBack: () => void }) {
  const ui = useStateValue(state.uiState);
  let step = 0;

  if (ui.isConfirmingForget) {
    step = 2;
  } else if (ui.selected !== undefined) {
    step = 1;
  }

  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      const popped = stepOf(event.state);

      if (popped < 2) {
        state.dismissForget();
      }

      if (popped < 1) {
        state.close();
      }
    };
    window.addEventListener("popstate", onPop);

    return () => {
      window.removeEventListener("popstate", onPop);
    };
  }, []);

  useEffect(() => {
    const current = stepOf(history.state);

    for (let next = current + 1; next <= step; next++) {
      history.pushState({ ...history.state, [STEP_KEY]: next }, "");
    }

    if (step < current) {
      history.go(step - current);
    }
  }, [step]);

  // the bar's Back leaves the screen at once, with its sheet's entries
  const back = () => {
    const current = stepOf(history.state);

    if (current > 0) {
      history.go(-current - 1);
    } else {
      onBack();
    }
  };

  let content = <LoadingContent />;

  if (ui.loadError !== undefined) {
    content = (
      <LoadFailedContent
        error={ui.loadError}
        onRetry={() => state.retry()}
        title={strings.memories_load_failed}
      />
    );
  } else if (!ui.isLoading && ui.facts.length === 0) {
    content = (
      <div class="memories-empty">
        <div class="memories-empty-mark">
          <Icon name="psychology" />
        </div>
        <h2>{strings.memories_empty_title}</h2>
        <p>{strings.memories_empty_text}</p>
      </div>
    );
  } else if (!ui.isLoading) {
    content = <CloudContent state={state} ui={ui} />;
  }

  return (
    <div class="screen memories">
      <header class="memories-bar">
        <IconButton icon="arrow_back" label={strings.action_back} onClick={back} />
        <h1 class="memories-title">{strings.memories_title}</h1>
      </header>
      {content}
      {ui.isConfirmingForget && (
        <div class="dialog-scrim">
          <button
            class="sheet-dismiss"
            type="button"
            tabIndex={-1}
            aria-label={strings.action_close}
            onClick={() => state.dismissForget()}
          />
          <section
            class="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="forget-dialog-title"
          >
            <h2 class="headline-small" id="forget-dialog-title">
              {strings.memories_forget_title}
            </h2>
            <p class="body-medium muted">{strings.memories_forget_text}</p>
            <div class="dialog-actions">
              <TextButton text={strings.action_cancel} onClick={() => state.dismissForget()} />
              <TextButton text={strings.memories_forget} onClick={() => state.confirmForget()} />
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

// The cloud with its gesture hint, the counts, and the open fact's sheet. A screen reader goes
// through the facts with a range input no one sees: 0 is none open, n the nth fact
function CloudContent({ state, ui }: { state: MemoriesState; ui: TMemoriesUiState }) {
  const hint = useRef<HTMLParagraphElement>(null);
  const selected = ui.selected;
  let position = 0;
  let positionText = webStrings.memories_none;

  if (selected !== undefined) {
    position = ui.facts.indexOf(selected) + 1;
    positionText = selected.text;
  }

  return (
    <div class="memories-live">
      <div class="memories-sky">
        <MemoryCloud
          facts={ui.facts}
          links={ui.links}
          selectedId={selected?.id}
          onTap={(id) => {
            if (id === undefined) {
              state.close();
            } else {
              state.select(id);
            }
          }}
          onGesture={() => hint.current?.classList.add("faded")}
        />
        <p ref={hint} class="memories-hint">
          {strings.memories_hint}
        </p>
      </div>
      <div class="memories-counts">
        <span>
          <i class="count-mark" />
          <b>{ui.facts.length}</b>
          {strings.memories_total}
        </span>
        <span>
          <i class="count-mark essential" />
          <b>{ui.essentialCount}</b>
          {strings.memories_essential}
        </span>
      </div>
      <input
        class="memories-reader"
        type="range"
        min="0"
        max={String(ui.facts.length)}
        step="1"
        value={String(position)}
        aria-label={strings.memories_title}
        aria-valuetext={positionText}
        onInput={(event: Event) => {
          if (!(event.currentTarget instanceof HTMLInputElement)) {
            return;
          }

          const fact = ui.facts[Number(event.currentTarget.value) - 1];

          if (fact === undefined) {
            state.close();
          } else {
            state.select(fact.id);
          }
        }}
      />
      {selected !== undefined && (
        <FactSheet
          fact={selected}
          isForgetting={ui.isForgetting}
          isForgetFailed={ui.isForgetFailed}
          onForget={() => state.openForget()}
          onClose={() => state.close()}
        />
      )}
    </div>
  );
}

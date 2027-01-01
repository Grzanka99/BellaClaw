/** @jsxImportSource hono/jsx/dom */
import type { Child } from "hono/jsx";
import { useEffect, useRef, useState } from "hono/jsx/dom";
import { EResearchStepState, type TResearchStep } from "../../model/Research";
import { strings } from "../../strings";
import { Icon } from "../components/Icon";
import { useGrowWithContent } from "./Fold";
import { type TResearchTileState, WEB_SEARCH } from "./ResearchTileState";

const LATEST_STEPS = 4;

type TRunning = Extract<TResearchTileState, { kind: "running" }>;

// A search query, in quotes and italic
function Query({ text }: { text: string }) {
  return <span class="research-query">{strings.research_quoted(text)}</span>;
}

// The research's details under its tile: the topic; the latest steps, older ones folded behind a
// row that unfolds them; Cancel research, off while it stops. The older steps fold again each time
// the details close. A step that arrives, or the older ones unfolding, grow the details
export function ResearchDetails({
  pill,
  isOpen,
  onCancel,
}: {
  pill: TRunning;
  isOpen: boolean;
  onCancel: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const details = useRef<HTMLDivElement>(null);
  useGrowWithContent(details);

  useEffect(() => {
    if (!isOpen) {
      setShowAll(false);
    }
  }, [isOpen]);

  let shown = pill.steps;

  if (!showAll) {
    shown = pill.steps.slice(-LATEST_STEPS);
  }

  const earlier = pill.steps.length - shown.length;

  return (
    <div ref={details} class="research-details">
      <div class="research-details-body">
        <span class="research-topic emph">{pill.topic}</span>
        {earlier > 0 && (
          <button class="research-earlier" type="button" onClick={() => setShowAll(true)}>
            <Icon name="unfold_more" />
            {strings.research_earlier(earlier, earlier)}
          </button>
        )}
        {shown.map((step) => (
          <StepRow key={step.id} step={step} />
        ))}
      </div>
      <button
        class="research-cancel"
        type="button"
        disabled={pill.phase.kind === "stopping"}
        onClick={onCancel}
      >
        {strings.research_cancel}
      </button>
    </div>
  );
}

// A step: its icon, what it did on what, what it found, how long it took. "Searched “query”",
// "Read site", or while it runs "Searching “query”", "Reading site"; what it worked on stands out
function StepRow({ step }: { step: TResearchStep }) {
  const running = step.state === EResearchStepState.Started;
  let icon: Child = <Icon name="article" />;
  let word = strings.research_read;
  let detail: Child = step.detail;

  if (step.tool === WEB_SEARCH) {
    icon = <Icon name="search" />;
    word = strings.research_searched;
    detail = <Query text={step.detail} />;

    if (running) {
      word = strings.research_searching;
    }
  } else if (running) {
    word = strings.research_reading;
  }

  if (running) {
    icon = <span class="spinner" />;
  } else if (step.state === EResearchStepState.Failed) {
    icon = (
      <span class="step-failed" role="img" aria-label={strings.activity_failed}>
        <Icon name="error" />
      </span>
    );
  }

  return (
    <span class="activity-step">
      <span class="step-icon">{icon}</span>
      <span class="activity-step-text">
        <span class="activity-step-label">
          {word} <b>{detail}</b>
        </span>
        {step.result !== undefined && <span class="activity-step-detail">{step.result}</span>}
      </span>
      {step.durationMs !== undefined && (
        <span class="activity-step-duration">
          {strings.activity_duration(step.durationMs / 1000)}
        </span>
      )}
    </span>
  );
}

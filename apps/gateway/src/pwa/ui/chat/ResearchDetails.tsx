/** @jsxImportSource hono/jsx/dom */
import type { Child } from "hono/jsx";
import { useEffect, useState } from "hono/jsx/dom";
import { EResearchStepState, type TResearchStep } from "../../model/Research";
import { strings } from "../../strings";
import { Icon } from "../components/Icon";
import { formatElapsed, Query } from "./ResearchHead";
import { type TResearchPillState, WEB_SEARCH } from "./ResearchPillState";

const LATEST_STEPS = 4;

type TRunning = Extract<TResearchPillState, { kind: "running" }>;

// The open card's details: sources read, steps and the elapsed time; the latest steps, older ones
// folded behind a row that unfolds them; Cancel research, off while it stops. The older steps fold
// again each time the card folds
export function ResearchDetails({
  pill,
  elapsedSeconds,
  isUnwrapped,
  onCancel,
}: {
  pill: TRunning;
  elapsedSeconds: number;
  isUnwrapped: boolean;
  onCancel: () => void;
}) {
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    if (!isUnwrapped) {
      setShowAll(false);
    }
  }, [isUnwrapped]);

  let shown = pill.steps;

  if (!showAll) {
    shown = pill.steps.slice(-LATEST_STEPS);
  }

  const earlier = pill.steps.length - shown.length;

  return (
    <div class="research-more-body">
      <div class="research-stats">
        <div>
          <b>{pill.sources}</b>
          <span>{strings.research_sources_read(pill.sources)}</span>
        </div>
        <div>
          <b>{pill.steps.length}</b>
          <span>{strings.research_steps(pill.steps.length)}</span>
        </div>
        <div>
          <b>{formatElapsed(elapsedSeconds)}</b>
          <span>{strings.research_elapsed}</span>
        </div>
      </div>
      <div class="research-steps">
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
        class="button text research-cancel"
        type="button"
        disabled={pill.phase.kind === "stopping"}
        onClick={onCancel}
      >
        <Icon name="stop_circle" />
        {strings.research_cancel}
      </button>
    </div>
  );
}

// A step as the chat's activity shows one, on the card's colours: what it did, what it found, how
// long it took. "Searched “query”", "Read site", or while it runs "Searching “query”", "Reading site"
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
          {word} {detail}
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

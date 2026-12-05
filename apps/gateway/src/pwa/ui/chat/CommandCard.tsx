/** @jsxImportSource hono/jsx/dom */
import type { Child } from "hono/jsx";
import { ECommandState, ECommandTone, ESendState, type TCommandRow } from "../../model/Message";
import { strings } from "../../strings";
import { Icon } from "../components/Icon";
import { MessageText } from "../components/MessageText";
import type { TChatRow, TCommandLine } from "./ChatRows";
import { FoldChevron, FoldingCard } from "./FoldingCard";

type TCommandCardRow = Extract<TChatRow, { kind: "command" }>;

const TONE_CLASSES: Record<ECommandTone, string> = {
  [ECommandTone.Neutral]: "neutral",
  [ECommandTone.Good]: "good",
  [ECommandTone.Warning]: "warning",
  [ECommandTone.Bad]: "bad",
};

// A command's run: folded, a chip with the command and its outcome below it; open, the card with one
// step line per reply or notice, rows as one item each. A tap folds or unfolds it with onToggle; a
// failed send retries on onRetry
export function CommandCard({
  card,
  onToggle,
  onRetry,
}: {
  card: TCommandCardRow;
  onToggle: () => void;
  onRetry: (messageId: string) => void;
}) {
  const open = !card.isFolded;
  const pending = card.sendState === ESendState.Pending && card.lines.length === 0;
  const retryId = card.retryId;
  let status: Child = <span class="spinner small" />;

  if (card.state !== ECommandState.Running) {
    let label = strings.command_show;

    if (open) {
      label = strings.command_hide;
    }

    status = <FoldChevron expanded={open} label={label} />;
  }

  return (
    <FoldingCard
      open={open}
      clickable={true}
      onClick={onToggle}
      header={
        <span class="command-header">
          <Icon name="terminal" />
          <span class="command-header-text">
            <span class="command-name">{card.header}</span>
            {card.outcome !== undefined && <span class="command-outcome">{card.outcome}</span>}
          </span>
          {status}
        </span>
      }
      body={
        <div class="command-lines">
          {card.lines.map((line) => (
            <div class="folding-row">
              {line.rows.length === 0 && <StepLine line={line} />}
              {line.rows.length > 0 && <ResultRows rows={line.rows} />}
            </div>
          ))}
          {pending && (
            <div class="folding-row">
              <span class="command-send-status">{strings.message_sending}</span>
            </div>
          )}
          {retryId !== undefined && (
            <button
              class="folding-row command-retry"
              type="button"
              onClick={() => onRetry(retryId)}
            >
              {card.failure !== undefined && <span class="command-failure">{card.failure}</span>}
              <span class="command-send-status">{strings.message_not_sent}</span>
            </button>
          )}
        </div>
      }
    />
  );
}

// a reply or notice as text, after its state's icon
function StepLine({ line }: { line: TCommandLine }) {
  let icon = <span class="spinner small" />;

  if (line.state === ECommandState.Done) {
    icon = <Icon name="check_circle" />;
  } else if (line.state === ECommandState.Failed) {
    icon = (
      <span class="step-failed" role="img" aria-label={strings.activity_failed}>
        <Icon name="error" />
      </span>
    );
  }

  return (
    <div class="command-step">
      <span class="command-step-icon">{icon}</span>
      <MessageText text={line.text} />
    </div>
  );
}

// one item per row: its title, a status label coloured by its tone, and its detail, wrapping anywhere
function ResultRows({ rows }: { rows: TCommandRow[] }) {
  return (
    <div class="command-rows">
      {rows.map((row) => (
        <div class="command-row">
          <span class="command-row-text">
            <span class="command-row-title">{row.title}</span>
            {row.detail !== undefined && <span class="command-row-detail">{row.detail}</span>}
          </span>
          {row.status !== undefined && (
            <span class={`command-status ${TONE_CLASSES[row.status.tone]}`}>
              {row.status.label}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useState } from "hono/jsx/dom";
import type { TMention } from "../../model/Mentions";
import { EAuthor, ESendState, type TMessage, type TMessageImage } from "../../model/Message";
import { strings } from "../../strings";
import { Icon } from "../components/Icon";
import { MessageText } from "../components/MessageText";
import { formatTime } from "../components/TimeFormat";
import { FoldChevron, FoldingCard } from "./FoldingCard";
import { mentionSpans, spannedText } from "./MentionComposer";
import { BubbleImage, type TImageLoader } from "./MessageImages";

// the longest first line a scheduled card shows as its title
const TITLE_MAX_CHARS = 60;

type TMessageItemProps = {
  message: TMessage;
  onRetry: (messageId: string) => void;
  loader: TImageLoader;
  onOpenImage: (image: TMessageImage) => void;
  mentions: TMention[];
};

// A user message in a bubble at the end, its mentions in bold; an assistant reply as plain
// full-width text with its time below. A send shows Sending… until accepted; a failed one says so
// and sends again on a tap
export function MessageItem({
  message,
  onRetry,
  loader,
  onOpenImage,
  mentions,
}: TMessageItemProps) {
  if (message.scheduled) {
    return <ScheduledCard message={message} />;
  }

  if (message.finishedList !== undefined) {
    return (
      <div class="finished-list-card">
        <Icon name="task_alt" />
        <span class="finished-list-text">
          <span class="finished-list-title">
            {strings.list_finished_title(message.finishedList.name, message.finishedList.total)}
          </span>
          <span class="finished-list-time">
            {strings.list_finished_text(formatTime(message.sentAt))}
          </span>
        </span>
      </div>
    );
  }

  if (message.doneReminder !== undefined) {
    return (
      <div class="done-reminder-card">
        <Icon name="task_alt" />
        <span class="done-reminder-text">
          <span class="finished-list-title">{message.doneReminder}</span>
          <span>{strings.reminder_done_text(formatTime(message.sentAt))}</span>
        </span>
      </div>
    );
  }

  if (message.author !== EAuthor.User) {
    return (
      <div class="reply">
        <MessageText text={message.text} />
        {message.steps.length === 0 && <span class="reply-time">{formatTime(message.sentAt)}</span>}
      </div>
    );
  }

  const failed = message.sendState === ESendState.Failed;
  let status = formatTime(message.sentAt);

  if (message.sendState === ESendState.Pending) {
    status = strings.message_sending;
  } else if (failed) {
    status = strings.message_not_sent;
  }

  // a failed send's images open nothing: its whole bubble sends it again
  const openImage = (image: TMessageImage) => {
    if (failed) {
      return undefined;
    }

    return () => onOpenImage(image);
  };
  const content = (
    <>
      {message.images.map((image) => (
        <BubbleImage image={image} loader={loader} onOpen={openImage(image)} />
      ))}
      {message.text !== "" && (
        <span class="bubble-text">
          {spannedText(message.text, mentionSpans(message.text, mentions), (part) => (
            <strong>{part}</strong>
          ))}
        </span>
      )}
      {message.failure !== undefined && <span class="bubble-failure">{message.failure}</span>}
      <span class="bubble-time">{status}</span>
    </>
  );

  if (failed) {
    return (
      <div class="bubble-row">
        <button class="bubble" type="button" onClick={() => onRetry(message.id)}>
          {content}
        </button>
      </div>
    );
  }

  return (
    <div class="bubble-row">
      <div class="bubble">{content}</div>
    </div>
  );
}

export function ScheduledRepeat({ message, onTap }: { message: TMessage; onTap: () => void }) {
  const [open, setOpen] = useState(false);
  let label = strings.repeat_show;
  if (open) {
    label = strings.repeat_hide;
  }
  return (
    <FoldingCard
      open={open}
      clickable={true}
      onClick={() => {
        onTap();
        setOpen(!open);
      }}
      header={
        <span class="repeat-header">
          <Icon name="alarm" />
          {formatTime(message.sentAt)} · {strings.scheduled_repeat}
          <FoldChevron expanded={open} label={label} />
        </span>
      }
      body={
        <div class="folding-row repeat-body">
          <ScheduledText message={message} />
        </div>
      }
    />
  );
}

function ScheduledCard({ message }: { message: TMessage }) {
  return (
    <div class="scheduled-card">
      <div class="scheduled-head">
        <Icon name="alarm" />
        {formatTime(message.sentAt)}
      </div>
      <ScheduledText message={message} />
    </div>
  );
}

function ScheduledText({ message }: { message: TMessage }) {
  const newline = message.text.indexOf("\n");
  let firstLine = message.text;
  let rest = "";

  if (newline >= 0) {
    firstLine = message.text.slice(0, newline);
    rest = message.text.slice(newline + 1);
  }

  let title: TOption<string>;
  let body = message.text;

  if (firstLine.length <= TITLE_MAX_CHARS) {
    title = firstLine;
    body = rest.trim();
  }

  return (
    <>
      {title !== undefined && <MessageText text={title} class="scheduled-title" />}
      {body !== "" && <MessageText text={body} />}
    </>
  );
}

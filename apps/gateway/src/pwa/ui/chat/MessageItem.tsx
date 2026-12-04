/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { EAuthor, type TMessage, type TMessageImage } from "../../model/Message";
import { strings } from "../../strings";
import { Icon } from "../components/Icon";
import { MessageText } from "../components/MessageText";
import { formatTime } from "../components/TimeFormat";
import { BubbleImage, type TImageLoader } from "./MessageImages";

// the longest first line a scheduled card shows as its title
const TITLE_MAX_CHARS = 60;

type TMessageItemProps = {
  message: TMessage;
  loader: TImageLoader;
  onOpenImage: (image: TMessageImage) => void;
};

// A user message in a bubble at the end; an assistant reply as plain full-width text with its time
// below
export function MessageItem({ message, loader, onOpenImage }: TMessageItemProps) {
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

  if (message.author !== EAuthor.User) {
    return (
      <div class="reply">
        <MessageText text={message.text} />
        <span class="reply-time">{formatTime(message.sentAt)}</span>
      </div>
    );
  }

  return (
    <div class="bubble-row">
      <div class="bubble">
        {message.images.map((image) => (
          <BubbleImage image={image} loader={loader} onOpen={() => onOpenImage(image)} />
        ))}
        {message.text !== "" && <p class="bubble-text">{message.text}</p>}
        <span class="bubble-time">{formatTime(message.sentAt)}</span>
      </div>
    </div>
  );
}

// A delivery of a scheduled job: a short first line as the bold title beside an alarm icon and the
// time, the rest below at the card's full width. A long first line stays in the body, so it gets the
// full width
function ScheduledCard({ message }: { message: TMessage }) {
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
    <div class="scheduled-card">
      <div class="scheduled-head">
        <span class="scheduled-icon">
          <Icon name="alarm" />
        </span>
        {title !== undefined && <MessageText text={title} class="scheduled-title" />}
        {title === undefined && <span class="scheduled-title" />}
        <span class="scheduled-time">{formatTime(message.sentAt)}</span>
      </div>
      {body !== "" && <MessageText text={body} />}
    </div>
  );
}

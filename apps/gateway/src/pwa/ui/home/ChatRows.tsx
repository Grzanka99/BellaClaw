/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { Child } from "hono/jsx";
import { strings } from "../../strings";
import { BellaClawAvatar, Dot } from "../components/BellaClawAvatar";
import { CHAT_ICON_SYMBOLS } from "../components/ChatIcons";
import { Icon } from "../components/Icon";
import { plainText } from "../components/StyledText";
import { formatListTime } from "../components/TimeFormat";
import type { TBellaClawSummary, TPlainChatSummary } from "./HomeState";

export function BellaClawRow({ summary }: { summary: TBellaClawSummary }) {
  return (
    <button class="chat-row bellaclaw" type="button">
      <ChatRowLayout
        leading={<BellaClawAvatar />}
        title={strings.bellaclaw_name}
        summary={summary}
      />
    </button>
  );
}

export function PlainChatRow({ summary }: { summary: TPlainChatSummary }) {
  return (
    <button class="chat-row plain" type="button">
      <ChatRowLayout
        leading={
          <span class="chat-tile">
            <Icon name={CHAT_ICON_SYMBOLS[summary.icon]} />
          </span>
        }
        title={summary.title ?? strings.new_chat_title}
        summary={summary}
      />
    </button>
  );
}

type TChatRowLayoutProps = { leading: Child; title: string; summary: TBellaClawSummary };

function ChatRowLayout({ leading, title, summary }: TChatRowLayoutProps) {
  let preview: TOption<string>;

  if (summary.preview !== undefined) {
    preview = plainText(summary.preview);

    if (preview === "") {
      preview = strings.image;
    }
  }

  return (
    <>
      {leading}
      <span class="chat-row-text">
        <span class="chat-row-title">{title}</span>
        {preview !== undefined && <span class="chat-row-preview">{preview}</span>}
      </span>
      {summary.lastActivity !== undefined && (
        <span class="chat-row-time">
          <span>{formatListTime(summary.lastActivity)}</span>
          {summary.isUnread && <Dot label={strings.unread} />}
        </span>
      )}
    </>
  );
}

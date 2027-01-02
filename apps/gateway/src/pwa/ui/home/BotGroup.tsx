/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { EBotIcon } from "../../model/Chat";
import { strings } from "../../strings";
import { BellaClawAvatar, BotAvatar } from "../components/BotAvatar";
import { Icon } from "../components/Icon";
import { plainText } from "../components/StyledText";
import type { THomeUiState } from "./HomeState";

// the --k at which the New bot plus has faded out: past it, taps go to the card under it
export const PLUS_GONE = 0.38;

type TBotGroupProps = {
  state: THomeUiState;
  // the chat in front, whose card is selected
  frontChatId: string;
  onOpenChat: (chatId: string) => void;
  onNewBot: () => void;
};

// BellaClaw's card, then a card per bot, oldest first, and the New bot plus on the group's
// bottom-end corner. The card in front is a rounded panel in the primary container. With --k the
// cards shrink, the plus loses its ring and its sign, takes the last card's colour and turns into
// a drop of liquid that pulls away on a neck and is drawn back into the last card. The liquid is
// the design's SVG filter, blur and alpha threshold, over a copy of the last card's bottom and the
// drop, under the cards
export function BotGroup({ state, frontChatId, onOpenChat, onNewBot }: TBotGroupProps) {
  const lastId = state.bots.at(-1)?.id ?? state.bellaClaw.id;
  let classes = "drawer-bots";

  if (frontChatId === lastId) {
    classes += " last-selected";
  }

  if (state.bots.length === 0) {
    classes += " bella-only";
  }

  return (
    <div class={classes}>
      <svg class="bot-liquid-filter" aria-hidden="true">
        <filter id="bot-liquid" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="blur" />
          <feColorMatrix
            in="blur"
            mode="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -10"
          />
        </filter>
      </svg>
      <div class="bot-liquid">
        <div class="bot-liquid-card" />
        <div class="bot-liquid-drop" />
      </div>
      <BotCard
        name={strings.bellaclaw_name}
        lastMessage={state.bellaClaw.lastMessage}
        isUnread={state.bellaClaw.isUnread}
        isSelected={frontChatId === state.bellaClaw.id}
        onClick={() => onOpenChat(state.bellaClaw.id)}
      />
      {state.bots.map((bot) => (
        <BotCard
          key={bot.id}
          name={bot.name}
          icon={bot.icon}
          lastMessage={bot.lastMessage}
          isUnread={bot.isUnread}
          isSelected={frontChatId === bot.id}
          onClick={() => onOpenChat(bot.id)}
        />
      ))}
      <button class="new-bot" type="button" aria-label={strings.action_new_bot} onClick={onNewBot}>
        <Icon name="add" />
      </button>
    </div>
  );
}

type TBotCardProps = {
  name: string;
  // undefined: BellaClaw's
  icon?: EBotIcon;
  lastMessage: TOption<string>;
  isUnread: boolean;
  isSelected: boolean;
  onClick: () => void;
};

// A card in the group pinned at the top: avatar, name and last message, BellaClaw's larger and
// loud. While it is unread and not in front its avatar is filled and its text bold. It shrinks
// with --k
function BotCard({ name, icon, lastMessage, isUnread, isSelected, onClick }: TBotCardProps) {
  let classes = "bot-card";
  let nameClasses = "bot-card-name";

  if (icon === undefined) {
    classes += " bella";
    nameClasses += " loud";
  }

  if (isSelected) {
    classes += " selected";
  }

  const isFilled = isUnread && !isSelected;

  if (isFilled) {
    classes += " unread";
  }
  let label: TOption<string>;

  if (isFilled) {
    label = strings.unread;
  }

  let avatar = <BellaClawAvatar filled={isFilled} label={label} />;

  if (icon !== undefined) {
    avatar = <BotAvatar icon={icon} filled={isFilled} label={label} />;
  }

  let current: TOption<"page">;

  if (isSelected) {
    current = "page";
  }

  return (
    <button class={classes} type="button" aria-current={current} onClick={onClick}>
      {avatar}
      <span class="bot-card-text">
        <span class={nameClasses}>{name}</span>
        {lastMessage !== undefined && (
          <span class="bot-card-message">{plainText(lastMessage)}</span>
        )}
      </span>
    </button>
  );
}

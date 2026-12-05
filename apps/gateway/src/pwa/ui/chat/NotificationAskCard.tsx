/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { TPushError } from "../../model/Push";
import { webStrings } from "../../webStrings";
import { pushErrorText } from "../components/AccountErrors";
import { Icon } from "../components/Icon";

type TNotificationAskCardProps = {
  // why the last Turn on failed
  error: TOption<TPushError>;
  onTurnOn: () => void;
  onNotNow: () => void;
};

// The ask to turn notifications on, under the chat's bar, and why turning them on failed
export function NotificationAskCard({ error, onTurnOn, onNotNow }: TNotificationAskCardProps) {
  return (
    <section class="notification-ask">
      <Icon name="notifications" />
      <div class="notification-ask-body">
        <h2 class="title-medium bold">{webStrings.notification_ask_title}</h2>
        <p class="body-medium">{webStrings.notification_ask_text}</p>
        {error !== undefined && <p class="body-medium error-text">{pushErrorText(error)}</p>}
        <div class="notification-ask-actions">
          <button class="button filled" type="button" onClick={onTurnOn}>
            {webStrings.notification_ask_turn_on}
          </button>
          <button class="button text" type="button" onClick={onNotNow}>
            {webStrings.action_not_now}
          </button>
        </div>
      </div>
    </section>
  );
}

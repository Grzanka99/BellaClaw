/** @jsxImportSource hono/jsx/dom */
import { webStrings } from "../../webStrings";
import { Icon } from "../components/Icon";

type TNotificationAskCardProps = { onTurnOn: () => void; onNotNow: () => void };

// The ask to turn notifications on, under the chat's bar
export function NotificationAskCard({ onTurnOn, onNotNow }: TNotificationAskCardProps) {
  return (
    <section class="notification-ask">
      <Icon name="notifications" />
      <div class="notification-ask-body">
        <h2 class="title-medium bold">{webStrings.notification_ask_title}</h2>
        <p class="body-medium">{webStrings.notification_ask_text}</p>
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

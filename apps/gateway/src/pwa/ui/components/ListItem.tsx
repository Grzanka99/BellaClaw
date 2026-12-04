/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { Child } from "hono/jsx";
import { Icon } from "./Icon";

type TListItemProps = {
  headline: Child;
  supporting?: Child;
  leading?: Child;
  trailing?: Child;
  // a row with onClick is a button
  onClick?: () => void;
  enabled?: boolean;
};

// Material's list item with a transparent background, so the row shows the screen's
export function ListItem(props: TListItemProps) {
  const content = (
    <>
      {props.leading !== undefined && <span class="list-item-leading">{props.leading}</span>}
      <span class="list-item-text">
        <span class="list-item-headline">{props.headline}</span>
        {props.supporting !== undefined && (
          <span class="list-item-supporting">{props.supporting}</span>
        )}
      </span>
      {props.trailing !== undefined && <span class="list-item-trailing">{props.trailing}</span>}
    </>
  );

  if (props.onClick === undefined) {
    return <div class="list-item">{content}</div>;
  }

  return (
    <button
      class="list-item clickable"
      type="button"
      disabled={props.enabled === false}
      onClick={props.onClick}
    >
      {content}
    </button>
  );
}

type TSettingsRowProps = {
  title: string;
  subtitle: string;
  icon?: string;
  onClick: () => void;
};

// A tappable settings row: optional leading icon, title, subtitle and a chevron
export function SettingsRow({ title, subtitle, icon, onClick }: TSettingsRowProps) {
  let leading: TOption<Child>;

  if (icon !== undefined) {
    leading = <Icon name={icon} />;
  }

  return (
    <ListItem
      headline={title}
      supporting={subtitle}
      leading={leading}
      trailing={<Icon name="chevron_right" />}
      onClick={onClick}
    />
  );
}

export function SectionHeader({ text }: { text: string }) {
  return <h2 class="section-header">{text}</h2>;
}

// Material's horizontal divider; inset: 16 to each side and 8 above and below, as between settings
export function Divider({ inset }: { inset?: boolean }) {
  if (inset === true) {
    return <hr class="divider inset" />;
  }

  return <hr class="divider" />;
}

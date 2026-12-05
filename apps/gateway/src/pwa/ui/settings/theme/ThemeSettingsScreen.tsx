/** @jsxImportSource hono/jsx/dom */
import { EThemeMode } from "../../../model/Settings";
import { strings } from "../../../strings";
import { THEME_MODE_LABELS } from "../../components/Labels";
import { SectionHeader } from "../../components/ListItem";
import { BackTopBar } from "../../components/TopBar";
import { useStateValue } from "../../components/useStateValue";
import type { ThemeSettingsState } from "./ThemeSettingsState";

export function ThemeSettingsScreen({
  state,
  onBack,
}: {
  state: ThemeSettingsState;
  onBack: () => void;
}) {
  const ui = useStateValue(state.uiState);

  return (
    <div class="screen">
      <BackTopBar title={strings.theme_title} onBack={onBack} />
      <div class="screen-content">
        <SectionHeader text={strings.theme_mode} />
        <div role="radiogroup" aria-label={strings.theme_mode}>
          {Object.values(EThemeMode).map((mode) => (
            <label key={mode} class="list-item clickable">
              <input
                class="radio"
                type="radio"
                name="theme-mode"
                checked={mode === ui.mode}
                onChange={() => state.selectMode(mode)}
              />
              <span class="list-item-text">
                <span class="list-item-headline">{THEME_MODE_LABELS[mode]}</span>
              </span>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}

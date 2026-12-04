import { EThemeMode } from "../../model/Settings";
import { strings } from "../../strings";

export const THEME_MODE_LABELS: Record<EThemeMode, string> = {
  [EThemeMode.System]: strings.theme_system,
  [EThemeMode.Light]: strings.theme_light,
  [EThemeMode.Dark]: strings.theme_dark,
};

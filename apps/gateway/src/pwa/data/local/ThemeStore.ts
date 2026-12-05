import { z } from "zod";
import { EThemeMode, type TThemeSettings } from "../../model/Settings";

const KEY = "theme";
const SStoredMode = z.enum(EThemeMode);

// The app theme's mode, kept as its plain string in the browser's localStorage. Read once, here, so
// the first frame has the right theme; a missing or unknown entry means the default theme.
export class ThemeStore {
  readonly theme: TThemeSettings;
  readonly #storage: Storage;

  constructor(storage: Storage) {
    this.#storage = storage;
    this.theme = this.#read();
  }

  save(theme: TThemeSettings) {
    this.#storage.setItem(KEY, theme.mode);
  }

  #read(): TThemeSettings {
    const parsed = SStoredMode.safeParse(this.#storage.getItem(KEY));

    if (!parsed.success) {
      return { mode: EThemeMode.System };
    }

    return { mode: parsed.data };
  }
}

export enum EThemeMode {
  System = "system",
  Light = "light",
  Dark = "dark",
}

export type TThemeSettings = { mode: EThemeMode };

// every setting as one value
export type TSettingsSnapshot = { theme: TThemeSettings };

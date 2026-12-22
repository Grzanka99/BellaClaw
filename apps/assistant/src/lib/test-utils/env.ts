import type { TOption } from "@bellaclaw/shared";

// NOTE: Bun.env stores an assigned undefined as the text "undefined", so a variable that was unset
// before a test is deleted again
export function restoreEnv(name: string, value: TOption<string>) {
  if (value === undefined) {
    delete Bun.env[name];
    return;
  }

  Bun.env[name] = value;
}

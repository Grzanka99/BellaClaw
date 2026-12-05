// A command of the server's catalog: its name without "!", the group it lists under, and its usage
// line
export type TCommandEntry = { name: string; group: string; description: string; usage: string };

const PLACEHOLDER = /^\[?[A-Z_]+]?$/;

// The fixed choices for the word right after the command word, merged across the usage's " | "
// forms in order: `!connector list | !connector approve|reject CONNECTOR` gives list, approve,
// reject. A form whose next word is missing or a CAPITAL placeholder gives none
export function usageChoices(entry: TCommandEntry): string[] {
  return entry.usage.split(" | ").flatMap((form) => {
    const token = form.split(/\s+/)[1];

    if (token === undefined || PLACEHOLDER.test(token)) {
      return [];
    }

    return token.split("|");
  });
}

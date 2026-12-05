/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { type TCommandEntry, usageChoices } from "../../model/Commands";

// What the composer offers for a draft that may be a "!" command: nothing; the commands whose name
// starts with typed, grouped in catalog order; or the recognised entry of the first word, with
// choices for the next word, empty once anything follows the command word
export type TCommandComposerState =
  | { kind: "none" }
  | { kind: "palette"; groups: [string, TCommandEntry[]][]; typed: string }
  | { kind: "recognised"; entry: TCommandEntry; choices: string[] };

const NONE: TCommandComposerState = { kind: "none" };

// the command state of draft: the first word, without "!" and lower-cased, against commands
export function commandComposerState(
  draft: string,
  commands: TCommandEntry[],
): TCommandComposerState {
  if (commands.length === 0 || !draft.startsWith("!")) {
    return NONE;
  }

  const space = draft.search(/\s/);
  let word = draft;
  let rest: TOption<string>;

  if (space >= 0) {
    word = draft.slice(0, space);
    rest = draft.slice(space + 1);
  }

  const name = word.slice(1).toLowerCase();
  const entry = commands.find((command) => command.name === name);

  if (entry !== undefined) {
    if ((rest ?? "").trim() === "") {
      return { kind: "recognised", entry, choices: usageChoices(entry) };
    }

    return { kind: "recognised", entry, choices: [] };
  }

  if (rest !== undefined) {
    return NONE;
  }

  const groups = new Map<string, TCommandEntry[]>();

  for (const command of commands) {
    if (command.name.startsWith(name)) {
      groups.set(command.group, [...(groups.get(command.group) ?? []), command]);
    }
  }

  if (groups.size === 0) {
    return NONE;
  }

  return { kind: "palette", groups: [...groups], typed: name };
}

// keeps the composer's field focused, so the keyboard stays open, when a control is tapped
export function keepFocus(event: MouseEvent) {
  event.preventDefault();
}

// The commands matching what was typed, inside the composer box above the field; a tap picks one
export function CommandPalette({
  palette,
  onPick,
}: {
  palette: Extract<TCommandComposerState, { kind: "palette" }>;
  onPick: (entry: TCommandEntry) => void;
}) {
  return (
    <div class="composer-suggestions">
      {palette.groups.map(([group, entries]) => (
        <>
          <span class="command-group">{group}</span>
          {entries.map((entry) => (
            <button
              class="suggestion"
              type="button"
              onMouseDown={keepFocus}
              onClick={() => onPick(entry)}
            >
              <span class="suggestion-name mono">
                <strong>{`!${palette.typed}`}</strong>
                {entry.name.slice(palette.typed.length)}
              </span>
              <span class="suggestion-detail">{entry.description}</span>
            </button>
          ))}
        </>
      ))}
    </div>
  );
}

// Above a recognised command's box: its usage line and chips for the next word
export function CommandHints({
  recognised,
  onChoice,
}: {
  recognised: Extract<TCommandComposerState, { kind: "recognised" }>;
  onChoice: (choice: string) => void;
}) {
  return (
    <div class="command-hints">
      <span class="command-usage mono">{recognised.entry.usage}</span>
      {recognised.choices.length > 0 && (
        <div class="command-choices">
          {recognised.choices.map((choice) => (
            <button
              class="suggestion-chip"
              type="button"
              onMouseDown={keepFocus}
              onClick={() => onChoice(choice)}
            >
              {choice}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

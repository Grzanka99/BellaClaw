/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { Child } from "hono/jsx";
import type { TMention } from "../../model/Mentions";
import { keepFocus } from "./CommandComposer";

// the "@" being typed at start of the draft, and the matches the picker lists for it
export type TMentionPickerState = { start: number; matches: TMention[] };

// a span of text: start inclusive, end exclusive
export type TSpan = { start: number; end: number };

const LETTER_OR_DIGIT = /[\p{L}\p{Nd}]/u;
const WHITESPACE = /\s/;

// whether index of text is an "@" that starts a word
function startsMention(text: string, index: number): boolean {
  return text[index] === "@" && (index === 0 || WHITESPACE.test(text[index - 1] ?? ""));
}

// The picker for draft: the last "@" that starts a word, its query running to the end of the
// draft, and the mentions whose name or an alias starts with the query, ignoring case. Undefined
// for a "!" command, with no such "@", right after a pick (the query is a name and one space), or
// when nothing matches
export function mentionPickerState(
  draft: string,
  mentions: TMention[],
): TOption<TMentionPickerState> {
  if (draft.startsWith("!")) {
    return undefined;
  }

  let start = draft.length - 1;

  while (start >= 0 && !startsMention(draft, start)) {
    start -= 1;
  }

  if (start < 0) {
    return undefined;
  }

  const query = draft.slice(start + 1);
  const lowered = query.toLowerCase();

  if (mentions.some((mention) => query === `${mention.name} `)) {
    return undefined;
  }

  const matches = mentions.filter((mention) =>
    [mention.name, ...mention.aliases].some((name) => name.toLowerCase().startsWith(lowered)),
  );

  if (matches.length === 0) {
    return undefined;
  }

  return { start, matches };
}

// draft with the picker's "@query" replaced by mention's name and a space
export function pickMention(draft: string, picker: TMentionPickerState, mention: TMention): string {
  return `${draft.slice(0, picker.start)}@${mention.name} `;
}

// Where text mentions one of mentions: an "@" that starts a word, then a name exactly, followed by
// the end or a character that is not a letter or digit; the longest such name wins. None in a "!"
// command
export function mentionSpans(text: string, mentions: TMention[]): TSpan[] {
  if (text.startsWith("!")) {
    return [];
  }

  const spans: TSpan[] = [];
  let index = 0;

  while (index < text.length) {
    let name: TOption<string>;

    if (startsMention(text, index)) {
      for (const mention of mentions) {
        const end = index + 1 + mention.name.length;

        if (
          text.startsWith(mention.name, index + 1) &&
          (end === text.length || !LETTER_OR_DIGIT.test(text[end] ?? "")) &&
          mention.name.length > (name?.length ?? -1)
        ) {
          name = mention.name;
        }
      }
    }

    if (name === undefined) {
      index += 1;
    } else {
      spans.push({ start: index, end: index + 1 + name.length });
      index += 1 + name.length;
    }
  }

  return spans;
}

// text with each of spans drawn as mark
export function spannedText(text: string, spans: TSpan[], mark: (part: string) => Child): Child[] {
  const parts: Child[] = [];
  let index = 0;

  for (const span of spans) {
    parts.push(text.slice(index, span.start), mark(text.slice(span.start, span.end)));
    index = span.end;
  }

  parts.push(text.slice(index));

  return parts;
}

// The contacts matching the "@" being typed, inside the composer box above the field; a tap picks
// one
export function MentionPicker({
  picker,
  onPick,
}: {
  picker: TMentionPickerState;
  onPick: (mention: TMention) => void;
}) {
  return (
    <div class="composer-suggestions">
      {picker.matches.map((mention) => (
        <button
          class="suggestion"
          type="button"
          onMouseDown={keepFocus}
          onClick={() => onPick(mention)}
        >
          <span class="suggestion-name">{mention.name}</span>
          <span class="suggestion-detail">{mention.aliases.join(", ")}</span>
        </button>
      ))}
    </div>
  );
}

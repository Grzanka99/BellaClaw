import { describe, expect, test } from "bun:test";
import type { TMention } from "../../model/Mentions";
import { mentionPickerState, mentionSpans, pickMention } from "./MentionComposer";

const OLA: TMention = { name: "Ola Nowak", aliases: ["Olka"] };
const WIKA: TMention = { name: "Wika", aliases: [] };
const WIKTOR: TMention = { name: "Wiktor", aliases: ["Wiktorek"] };
const CONTACTS = [OLA, WIKA, WIKTOR];

function spans(text: string): string[] {
  return mentionSpans(text, CONTACTS).map((span) => text.slice(span.start, span.end));
}

function picker(draft: string, mentions: TMention[]) {
  const state = mentionPickerState(draft, mentions);

  if (state === undefined) {
    throw new Error(`no picker for ${draft}`);
  }

  return state;
}

describe("MentionComposerTest", () => {
  test("an @ at the start of the draft or after whitespace lists the contacts its query starts, ignoring case", () => {
    expect(mentionPickerState("@", CONTACTS)).toEqual({ start: 0, matches: CONTACTS });
    expect(mentionPickerState("Ask @wi", CONTACTS)).toEqual({ start: 4, matches: [WIKA, WIKTOR] });
    expect(mentionPickerState("Ask\n@WIKT", CONTACTS)).toEqual({ start: 4, matches: [WIKTOR] });
    expect(mentionPickerState("@ola n", CONTACTS)).toEqual({ start: 0, matches: [OLA] });
  });

  test("an alias matches too", () => {
    expect(mentionPickerState("@olk", CONTACTS)).toEqual({ start: 0, matches: [OLA] });
  });

  test("the last @ starting a word is the one typed", () => {
    expect(mentionPickerState("@Wika i @Wikto", CONTACTS)).toEqual({ start: 8, matches: [WIKTOR] });
    expect(mentionPickerState("mail@x @Wi", CONTACTS)).toEqual({
      start: 7,
      matches: [WIKA, WIKTOR],
    });
  });

  test("no match, an @ inside a word, a command or no @ offers nothing", () => {
    expect(mentionPickerState("@Wika kup", CONTACTS)).toBeUndefined();
    expect(mentionPickerState("mail@wi", CONTACTS)).toBeUndefined();
    expect(mentionPickerState("!remind @Wi", CONTACTS)).toBeUndefined();
    expect(mentionPickerState("hello", CONTACTS)).toBeUndefined();
    expect(mentionPickerState("@", [])).toBeUndefined();
  });

  test("a pick replaces the @query with the name and a space", () => {
    expect(pickMention("Ask @olk", picker("Ask @olk", CONTACTS), OLA)).toBe("Ask @Ola Nowak ");
  });

  test("a pick closes the picker, and typing on offers the longer name", () => {
    const shorter: TMention = { name: "Ola", aliases: [] };
    const both = [shorter, OLA];
    const picked = pickMention("@Ol", picker("@Ol", both), shorter);

    expect(picked).toBe("@Ola ");
    expect(mentionPickerState(picked, both)).toBeUndefined();
    expect(mentionPickerState("@Ola N", both)).toEqual({ start: 0, matches: [OLA] });
    expect(pickMention("@Ola N", picker("@Ola N", both), OLA)).toBe("@Ola Nowak ");
  });

  test("spans cover known names after an @ starting a word, the longest name first", () => {
    expect(spans("@Ola Nowak, ask @Wiktor")).toEqual(["@Ola Nowak", "@Wiktor"]);
    expect(spans("Tell @Wika.")).toEqual(["@Wika"]);
    expect(spans("@Wiktor")).toEqual(["@Wiktor"]);
  });

  test("spans skip unknown names, a name running on into a word, other case, an @ inside a word and commands", () => {
    expect(spans("@Wikania @wika @Ola mail@Wika")).toEqual([]);
    expect(spans("!remind @Wika")).toEqual([]);
  });
});

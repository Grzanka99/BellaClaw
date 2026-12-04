const MONOSPACE = "`";
// `**` before `*`, so bold is tried first
const MARKS = [MONOSPACE, "**", "*", "~"];
// `[label](https://…)` on one line: an http(s) address with no spaces and a non-blank label
const MARKDOWN_LINK = /\[([^[\]\n]*\S[^[\]\n]*)]\((https?:\/\/[^\s()]+)\)/y;

// A message's text as the chat list shows it: Android's styledText(…).text, the text with the marks
// of **bold**, *italic*, `monospace` and ~strikethrough~ removed, and a [label](https://…) link as
// its label, with its site after it in brackets when the label does not name it.
export function plainText(text: string): string {
  let result = "";
  let index = 0;

  while (index < text.length) {
    MARKDOWN_LINK.lastIndex = index;
    const link = MARKDOWN_LINK.exec(text);
    let host = "";

    if (link !== null && URL.canParse(link[2] ?? "")) {
      host = new URL(link[2] ?? "").hostname.replace(/^www\./, "");
    }

    if (link !== null && host !== "") {
      const label = link[1] ?? "";
      result += plainText(label);

      if (!label.toLowerCase().includes(host.toLowerCase())) {
        result += ` (${host})`;
      }

      index += link[0].length;
      continue;
    }

    const mark = MARKS.find((candidate) => {
      const start = index + candidate.length;
      const end = text.indexOf(candidate, start);
      const newline = text.indexOf("\n", start);
      const opens =
        text.startsWith(candidate, index) && start < text.length && !/\s/.test(text[start] ?? "");

      return (
        opens &&
        end > start &&
        !(newline >= start && newline < end) &&
        !/\s/.test(text[end - 1] ?? "")
      );
    });

    if (mark === undefined) {
      result += text[index];
      index += 1;
      continue;
    }

    const end = text.indexOf(mark, index + mark.length);
    const inner = text.slice(index + mark.length, end);

    if (mark === MONOSPACE) {
      result += inner;
    } else {
      result += plainText(inner);
    }

    index = end + mark.length;
  }

  return result;
}

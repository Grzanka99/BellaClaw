const MONOSPACE = "`";

export enum EMark {
  Monospace = "monospace",
  Bold = "bold",
  Italic = "italic",
  Strikethrough = "strikethrough",
}

// each mark with its style; `**` before `*`, so bold is tried first
const MARKS: [string, EMark][] = [
  [MONOSPACE, EMark.Monospace],
  ["**", EMark.Bold],
  ["*", EMark.Italic],
  ["~", EMark.Strikethrough],
];

// `[label](https://…)` on one line: an http(s) address with no spaces and a non-blank label
const MARKDOWN_LINK = /\[([^[\]\n]*\S[^[\]\n]*)]\((https?:\/\/[^\s()]+)\)/y;

// A piece of styled text: plain text, text in a mark's style, or a link's label with its address,
// always http(s)
export type TStyledNode =
  | { kind: "text"; text: string }
  | { kind: "mark"; mark: EMark; children: TStyledNode[] }
  | { kind: "link"; url: string; children: TStyledNode[] };

// The site an address names, without www., when it is one java.net.URI would name too: a parsed
// address whose host is plain ASCII, so a look-alike host stays text. Empty for none
function siteOf(url: string): string {
  const authority = /^https?:\/\/([^/?#]*)/.exec(url)?.[1] ?? "";

  if (!/^[\x21-\x7e]*$/.test(authority)) {
    return "";
  }

  // NOTE: not URL.canParse, which Safari has only from 17; push reaches iPhone from iOS 16.4
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// A message's text with `**bold**`, `*italic*`, `` `monospace` `` and `~strikethrough~` styled and
// their marks removed. A mark styles only with a closing mark on its line and non-blank text
// between, the opening mark followed and the closing mark preceded by a non-space; anything else
// stays as typed. Nothing inside monospace is styled further. A `[label](https://…)` link shows
// its label and opens the address; the site follows in brackets when the label does not name it.
export function styledText(text: string): TStyledNode[] {
  const nodes: TStyledNode[] = [];
  let plain = "";
  let index = 0;
  const flush = () => {
    if (plain !== "") {
      nodes.push({ kind: "text", text: plain });
      plain = "";
    }
  };

  while (index < text.length) {
    MARKDOWN_LINK.lastIndex = index;
    const link = MARKDOWN_LINK.exec(text);
    let site = "";

    if (link !== null) {
      site = siteOf(link[2] ?? "");
    }

    if (link !== null && site !== "") {
      const label = link[1] ?? "";
      flush();
      nodes.push({ kind: "link", url: link[2] ?? "", children: styledText(label) });

      // a label that does not name the link's site gets the site after it, so a tap never surprises
      if (!label.toLowerCase().includes(site.toLowerCase())) {
        plain += ` (${site})`;
      }

      index += link[0].length;
      continue;
    }

    const match = MARKS.find(([mark]) => {
      const start = index + mark.length;
      const end = text.indexOf(mark, start);
      const newline = text.indexOf("\n", start);
      const opens =
        text.startsWith(mark, index) && start < text.length && !/\s/.test(text[start] ?? "");

      return (
        opens &&
        end > start &&
        !(newline >= start && newline < end) &&
        !/\s/.test(text[end - 1] ?? "")
      );
    });

    if (match === undefined) {
      plain += text[index];
      index += 1;
      continue;
    }

    const [mark, kind] = match;
    const end = text.indexOf(mark, index + mark.length);
    const inner = text.slice(index + mark.length, end);
    flush();

    if (kind === EMark.Monospace) {
      nodes.push({ kind: "mark", mark: kind, children: [{ kind: "text", text: inner }] });
    } else {
      nodes.push({ kind: "mark", mark: kind, children: styledText(inner) });
    }

    index = end + mark.length;
  }

  flush();

  return nodes;
}

// the text nodes show, without their styles
export function textOf(nodes: TStyledNode[]): string {
  return nodes
    .map((node) => {
      if (node.kind === "text") {
        return node.text;
      }

      return textOf(node.children);
    })
    .join("");
}

// A message's text as a notification shows it: Android's styledText(…).text
export function plainText(text: string): string {
  return textOf(styledText(text));
}

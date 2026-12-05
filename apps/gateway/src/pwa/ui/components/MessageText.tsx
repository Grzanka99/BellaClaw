/** @jsxImportSource hono/jsx/dom */
import { EMark, styledText, type TStyledNode } from "./StyledText";

const FENCE = "```";

// a `|---|:---:|` line under a table's header
const TABLE_SEPARATOR = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

// A part of a message: styled text, a fenced code block shown as typed, or a table whose rows
// start with the header, every row with as many cells as the header
export type TMessageBlock =
  | { kind: "prose"; text: string }
  | { kind: "code"; code: string }
  | { kind: "table"; rows: string[][] };

// the trimmed cells of a `| a | b |` line
function tableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

// Splits text into blocks. A line starting with ``` opens a code block (the rest of that line, its
// language, is dropped) and the next such line closes it; an unclosed block runs to the end.
// Outside code, a `|`-line followed by a separator line starts a table, which runs while lines
// start with `|`. Blank prose between blocks is dropped.
export function messageBlocks(text: string): TMessageBlock[] {
  const blocks: TMessageBlock[] = [];
  const prose: string[] = [];
  const flushProse = () => {
    const joined = prose.join("\n");

    if (joined.trim() !== "") {
      blocks.push({ kind: "prose", text: joined.replace(/^\n+|\n+$/g, "") });
    }

    prose.length = 0;
  };
  const lines = text.split(/\r?\n/);
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";

    if (line.trimStart().startsWith(FENCE)) {
      flushProse();
      let end = index + 1;

      while (end < lines.length && !(lines[end] ?? "").trimStart().startsWith(FENCE)) {
        end++;
      }

      blocks.push({ kind: "code", code: lines.slice(index + 1, end).join("\n") });
      index = end + 1;
    } else if (
      line.trimStart().startsWith("|") &&
      index + 1 < lines.length &&
      TABLE_SEPARATOR.test(lines[index + 1] ?? "")
    ) {
      flushProse();
      const header = tableCells(line);
      let end = index + 2;

      while (end < lines.length && (lines[end] ?? "").trimStart().startsWith("|")) {
        end++;
      }

      const body = lines.slice(index + 2, end).map((row) => {
        const cells = tableCells(row);

        return header.map((_, column) => cells[column] ?? "");
      });
      blocks.push({ kind: "table", rows: [header, ...body] });
      index = end;
    } else {
      prose.push(line);
      index++;
    }
  }

  flushProse();

  return blocks;
}

// styled text as elements: text nodes, never markup
export function StyledNodes({ nodes }: { nodes: TStyledNode[] }) {
  return (
    <>
      {nodes.map((node) => {
        if (node.kind === "text") {
          return node.text;
        }

        if (node.kind === "link") {
          return (
            <a href={node.url} target="_blank" rel="noopener noreferrer">
              <StyledNodes nodes={node.children} />
            </a>
          );
        }

        const children = <StyledNodes nodes={node.children} />;

        if (node.mark === EMark.Monospace) {
          return <code>{children}</code>;
        }

        if (node.mark === EMark.Bold) {
          return <strong>{children}</strong>;
        }

        if (node.mark === EMark.Italic) {
          return <em>{children}</em>;
        }

        return <s>{children}</s>;
      })}
    </>
  );
}

// A message's text: styled prose, with code blocks in a monospace box and tables scrolling
// sideways when wide. Prose keeps its line breaks; a `- ` list stays as typed
export function MessageText({ text, class: classes }: { text: string; class?: string }) {
  let className = "message-text";

  if (classes !== undefined) {
    className += ` ${classes}`;
  }

  return (
    <div class={className}>
      {messageBlocks(text).map((block) => {
        if (block.kind === "prose") {
          return (
            <p class="message-prose">
              <StyledNodes nodes={styledText(block.text)} />
            </p>
          );
        }

        if (block.kind === "code") {
          return <pre class="message-code">{block.code}</pre>;
        }

        return (
          <div class="message-table">
            <table>
              <tbody>
                {block.rows.map((cells, row) => (
                  <tr>
                    {cells.map((cell) => {
                      const content = <StyledNodes nodes={styledText(cell)} />;

                      if (row === 0) {
                        return <th>{content}</th>;
                      }

                      return <td>{content}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}

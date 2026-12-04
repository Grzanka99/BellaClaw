import { describe, expect, test } from "bun:test";
import { EMark, styledText, textOf } from "./StyledText";

describe("StyledTextTest", () => {
  test("each style applies to its text with the marks removed", () => {
    const cases: [string, EMark][] = [
      ["**20:46**", EMark.Bold],
      ["*20:46*", EMark.Italic],
      ["`20:46`", EMark.Monospace],
      ["~20:46~", EMark.Strikethrough],
    ];

    for (const [marked, mark] of cases) {
      expect(styledText(`At ${marked}.`)).toEqual([
        { kind: "text", text: "At " },
        { kind: "mark", mark, children: [{ kind: "text", text: "20:46" }] },
        { kind: "text", text: "." },
      ]);
    }
  });

  test("a markdown link shows its label and opens its address", () => {
    expect(styledText("See [bun.com/blog](https://bun.com/blog/bun-v1.4), z 20.")).toEqual([
      { kind: "text", text: "See " },
      {
        kind: "link",
        url: "https://bun.com/blog/bun-v1.4",
        children: [{ kind: "text", text: "bun.com/blog" }],
      },
      { kind: "text", text: ", z 20." },
    ]);
  });

  test("a link whose label does not name its site shows the site", () => {
    const styled = styledText("Pay [your OVH invoice](https://www.attacker.example/pay) now.");

    expect(textOf(styled)).toBe("Pay your OVH invoice (attacker.example) now.");
    expect(styled[1]).toEqual({
      kind: "link",
      url: "https://www.attacker.example/pay",
      children: [{ kind: "text", text: "your OVH invoice" }],
    });
  });

  test("a link with an invalid address stays as typed", () => {
    for (const text of ["[click](https://a|b.com)", "[PayPal](https://pаypal.com/steal)"]) {
      expect(styledText(text)).toEqual([{ kind: "text", text }]);
    }
  });

  test("an unmatched mark stays as typed", () => {
    const texts = [
      "2 * 3 = 6",
      "**open\nclosed**",
      "a ** b",
      "~ ~",
      "2 * 3 * 4",
      "~/Documents and ~/Downloads",
    ];

    for (const text of texts) {
      expect(styledText(text)).toEqual([{ kind: "text", text }]);
    }
  });

  test("text inside monospace is not styled further", () => {
    expect(styledText("`a **b** c`")).toEqual([
      { kind: "mark", mark: EMark.Monospace, children: [{ kind: "text", text: "a **b** c" }] },
    ]);
  });
});

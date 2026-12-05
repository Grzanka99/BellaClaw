import { describe, expect, test } from "bun:test";
import { messageBlocks } from "./MessageText";

describe("MessageTextTest", () => {
  test("fences split prose from code with the language dropped", () => {
    const text = "Run this:\n```bash\nbun install\nbun test\n```\nThen restart.";

    expect(messageBlocks(text)).toEqual([
      { kind: "prose", text: "Run this:" },
      { kind: "code", code: "bun install\nbun test" },
      { kind: "prose", text: "Then restart." },
    ]);
  });

  test("a pipe table becomes rows with short rows padded", () => {
    const text = "Plan:\n| Day | Event |\n|---|:---:|\n| Mon | Gym |\n| Tue |\nDone.";

    expect(messageBlocks(text)).toEqual([
      { kind: "prose", text: "Plan:" },
      {
        kind: "table",
        rows: [
          ["Day", "Event"],
          ["Mon", "Gym"],
          ["Tue", ""],
        ],
      },
      { kind: "prose", text: "Done." },
    ]);
  });

  test("text without fences is one prose block", () => {
    expect(messageBlocks("Use `bun test`.")).toEqual([{ kind: "prose", text: "Use `bun test`." }]);
  });
});

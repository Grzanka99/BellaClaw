import { expect, test } from "bun:test";
import type { TConversation } from "../../conversation/types";
import { recallQueries } from "./recall";

test("recall batches distinct short topics and retains the final question", () => {
  expect(recallQueries("My bike and my cat? My bike?")).toEqual(["My bike", "my cat"]);
  expect(recallQueries("Kot i rower?")).toEqual(["Kot", "rower"]);
  expect(recallQueries("What vegetarian meals do I eat?")).toEqual([
    "What vegetarian meals do I eat",
  ]);
  expect(recallQueries("one, two, three, four, five?")).toEqual(["one", "three", "four", "five"]);
  expect(recallQueries("one two three four five six seven eight nine ten")).toEqual([
    "one two three four five six seven eight nine",
    "ten",
  ]);
  expect(recallQueries("  ")).toEqual([]);
});

test("short follow-ups use the prior user topic without runtime metadata or a summary", () => {
  const history: TConversation = {
    summary: "Old topic",
    summaryTimestamp: 0,
    summarizedThroughId: 0,
    entries: [
      {
        id: 1,
        message: {
          role: "user",
          timestamp: 1,
          content: [
            {
              type: "text",
              text: "Message received at:\nUTC: now\n\nTell me about my conference.\n\nPending connector runs awaiting this user's response:\nprivate",
            },
          ],
        },
      },
    ],
  };
  expect(recallQueries("When is it?", history)).toEqual(["Tell me about my conference When is it"]);
  expect(recallQueries("What is my bicycle called?", history)).toEqual([
    "What is my bicycle called",
  ]);
  expect(recallQueries("And for dinner?", { ...history, entries: [] })).toEqual(["And for dinner"]);
});

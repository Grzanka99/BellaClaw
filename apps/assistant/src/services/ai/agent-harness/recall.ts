import type { TOption } from "@bellaclaw/shared";
import { contentText, type TextContent } from "@earendil-works/pi-ai";
import { estimateTextTokens } from "@earendil-works/pi-ai/utils/estimate";
import type { TConversation } from "../../conversation/types";

import { Memory } from "../../memory";
import { EAgentName } from "../agents";
import type { TAgentRunArgs } from "./types";

export const RECALL_TOKENS = 2_000;

export function serializeFact({ text, createdAt }: { text: string; createdAt: Date }) {
  return JSON.stringify({
    fact: text,
    recorded: createdAt.toISOString().slice(0, 10),
  }).replaceAll("<", "\\u003c");
}

export async function recallBlock(args: TAgentRunArgs): Promise<TOption<TextContent>> {
  if (args.name !== EAgentName.Main || args.ownerKey === undefined) {
    return undefined;
  }
  const queries = recallQueries(args.prompt, args.conversation);
  if (!queries.length) {
    return undefined;
  }
  const matches = await Memory.instance.recallFacts(args.ownerKey, queries, args.signal);
  const facts: string[] = [];
  let remaining = RECALL_TOKENS - estimateTextTokens("<recalled_facts>\n[]\n</recalled_facts>");
  for (const fact of matches) {
    const entry = serializeFact(fact);
    const cost = estimateTextTokens(`${entry},`);
    if (cost <= remaining) {
      facts.push(entry);
      remaining -= cost;
    }
  }
  if (!facts.length) {
    return undefined;
  }
  return { type: "text", text: `<recalled_facts>\n[${facts.join(",")}]\n</recalled_facts>` };
}

// Keep one embedding batch small even for pasted documents. Keep the final question.
export function recallQueries(prompt: string, conversation?: TConversation): string[] {
  const topics = splitTopics(prompt);
  const first = topics[0];
  if (!first) {
    return [];
  }
  if (topics.length > 4) {
    return [first, ...topics.slice(-3)];
  }

  // A short continuation often leaves the subject in the preceding user turn.
  if (
    topics.length === 1 &&
    prompt.trim().split(/\s+/).length <= 6 &&
    /^(?:(?:when|where|what|how|who) (?:is|was|are|were) (?:it|that|they|he|she)|and|but|what about|how about|it|that|those|then|also|a|ale|i|co z|to|też|jeszcze)(?:\s|[?!.]|$)/iu.test(
      prompt.trim(),
    )
  ) {
    const previous = conversation?.entries.findLast(
      ({ message }) => message.role === "user",
    )?.message;
    if (previous?.role === "user") {
      const text =
        contentText(previous.content)
          .replace(/^Message received at:[\s\S]*?\n\n/, "")
          .split("\n\nPending connector runs awaiting this user's response:")[0] ?? "";
      const subject = splitTopics(text).at(-1);
      if (subject && subject !== first) {
        const followUp = first.split(" ").slice(-4);
        return [[...subject.split(" ").slice(-5), ...followUp].join(" ")];
      }
    }
  }
  return topics;
}

function splitTopics(text: string): string[] {
  const topics = new Set<string>();
  for (const clause of text.split(
    /[!?;,\n]+|\.(?=\s|$)|\s+(?:and|also|or|oraz|lub|a także|i)\s+/u,
  )) {
    const words = clause.trim().split(/\s+/);
    for (let start = 0; start < words.length; start += 9) {
      const topic = words.slice(start, start + 9).join(" ");
      if (/\p{L}|\p{N}/u.test(topic)) {
        topics.add(topic);
      }
    }
  }
  return [...topics];
}

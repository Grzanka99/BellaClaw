import { afterEach, beforeEach, describe, expect, type Mock, spyOn, test } from "bun:test";
import type { Context, Message } from "@earendil-works/pi-ai";
import { restoreEnv } from "../../../lib/test-utils/env";
import { DefaultConfigRecord, EConfigKey } from "../../settings/schema";
import { LlmClient } from "../llm";
import { EAiProvider, EModelPurpose } from "../types";
import { aiModels, describeAiProviderError, getAiModelConfig } from "./registry";

const ORIGINAL_API_KEY = Bun.env.ANTHROPIC_API_KEY;
const ORIGINAL_AUTH_TOKEN = Bun.env.ANTHROPIC_AUTH_TOKEN;
const API_KEY = "sk-ant-api03-test-key";

type TRequestBody = {
  model: string;
  system: { text: string; cache_control?: unknown }[];
  tools: { name: string; cache_control?: unknown }[];
  messages: { role: string; content: Record<string, unknown>[]; output_config?: unknown }[];
  thinking: { type: string };
};

let fetchMock: Mock<(input: Parameters<typeof fetch>[0], init?: RequestInit) => Promise<Response>>;

function sse(events: Record<string, unknown>[]): Response {
  const body = events
    .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
    .join("");
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

function textReply(text: string): Response {
  return sse([
    {
      type: "message_start",
      message: {
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: "claude-sonnet-5-6",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 5, output_tokens: 1 },
      },
    },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
    { type: "content_block_stop", index: 0 },
    {
      type: "message_delta",
      delta: { stop_reason: "end_turn", stop_sequence: null },
      usage: { output_tokens: 3 },
    },
    { type: "message_stop" },
  ]);
}

function apiError(status: number, type: string, message: string): Response {
  return Response.json({ type: "error", error: { type, message } }, { status });
}

async function complete(context: Context) {
  return LlmClient.instance.complete(
    getAiModelConfig(EAiProvider.Anthropic, EModelPurpose.Main),
    context,
    {},
    "session-1",
  );
}

function sentBody(): TRequestBody {
  const init = fetchMock.mock.calls[0]?.[1];
  return JSON.parse(String(init?.body));
}

function assistant(
  provider: string,
  model: string,
  content: Extract<Message, { role: "assistant" }>["content"],
): Message {
  return {
    role: "assistant",
    content,
    api: provider === EAiProvider.Anthropic ? "anthropic-messages" : "openai-completions",
    provider,
    model,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "toolUse",
    timestamp: 1,
  };
}

const tools: Context["tools"] = [
  {
    name: "get_weather",
    description: "Weather for a city",
    parameters: { type: "object", properties: { city: { type: "string" } }, required: ["city"] },
  },
];

beforeEach(() => {
  Bun.env.ANTHROPIC_API_KEY = API_KEY;
  fetchMock = spyOn(globalThis, "fetch");
});

afterEach(() => {
  fetchMock.mockRestore();
  restoreEnv("ANTHROPIC_API_KEY", ORIGINAL_API_KEY);
  restoreEnv("ANTHROPIC_AUTH_TOKEN", ORIGINAL_AUTH_TOKEN);
});

describe("Anthropic provider", () => {
  test("sends only ANTHROPIC_API_KEY and marks the prompt for caching", async () => {
    Bun.env.ANTHROPIC_AUTH_TOKEN = "other-token";
    fetchMock.mockImplementation(async () => textReply("Sunny."));

    const reply = await complete({
      systemPrompt: "You are Bella.",
      messages: [{ role: "user", content: "Weather in Warsaw?", timestamp: 1 }],
      tools,
    });

    expect(reply.stopReason).toBe("stop");
    expect(reply.content).toEqual([{ type: "text", text: "Sunny." }]);
    expect(String(fetchMock.mock.calls[0]?.[0])).toStartWith(
      "https://api.anthropic.com/v1/messages",
    );
    const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(headers.get("x-api-key")).toBe(API_KEY);
    expect(headers.get("authorization")).toBeNull();

    const body = sentBody();
    expect(body.model).toBe("claude-sonnet-5-6");
    expect(body.thinking.type).toBe("adaptive");
    expect(body.system.at(-1)?.cache_control).toEqual({ type: "ephemeral" });
    expect(body.tools[0]?.cache_control).toEqual({ type: "ephemeral" });
    const [prompt, effort] = body.messages;
    expect(prompt?.content.at(-1)?.cache_control).toEqual({ type: "ephemeral" });
    // the effort rides in a message after the cached prefix, so a change keeps the cache
    expect(effort).toEqual({ role: "system", content: [], output_config: { effort: "medium" } });
  });

  test("a request without a key of its own, as compaction sends, carries ANTHROPIC_API_KEY", async () => {
    fetchMock.mockImplementation(async () => textReply("Summary."));

    const reply = await aiModels.completeSimple(
      getAiModelConfig(EAiProvider.Anthropic, EModelPurpose.Utility).model,
      { systemPrompt: "Summarize.", messages: [{ role: "user", content: "Hi", timestamp: 1 }] },
      { cacheRetention: "none" },
    );

    expect(reply.stopReason).toBe("stop");
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("x-api-key")).toBe(API_KEY);
  });

  test("replays its own thinking in a tool loop and takes over another provider's history", async () => {
    fetchMock.mockImplementation(async () => textReply("Done."));

    await complete({
      systemPrompt: "You are Bella.",
      messages: [
        { role: "user", content: "Weather in Warsaw?", timestamp: 1 },
        assistant(EAiProvider.OpencodeGo, "grok-4.7", [
          { type: "thinking", thinking: "Check the weather tool." },
          {
            type: "toolCall",
            id: "call:1|abc",
            name: "get_weather",
            arguments: { city: "Warsaw" },
          },
        ]),
        {
          role: "toolResult",
          toolCallId: "call:1|abc",
          toolName: "get_weather",
          content: [{ type: "text", text: "Sunny" }],
          isError: false,
          timestamp: 1,
        },
        { role: "user", content: "And Krakow?", timestamp: 2 },
        assistant(EAiProvider.Anthropic, "claude-sonnet-5-6", [
          { type: "thinking", thinking: "", thinkingSignature: "sig-1" },
          { type: "toolCall", id: "toolu_1", name: "get_weather", arguments: { city: "Krakow" } },
        ]),
        {
          role: "toolResult",
          toolCallId: "toolu_1",
          toolName: "get_weather",
          content: [{ type: "text", text: "Rain" }],
          isError: false,
          timestamp: 2,
        },
      ],
      tools,
    });

    const blocks = sentBody().messages.flatMap((message) => message.content);
    const thinking = blocks.filter((block) => block.type === "thinking");
    expect(thinking).toEqual([{ type: "thinking", thinking: "", signature: "sig-1" }]);
    const calls = blocks.filter((block) => block.type === "tool_use").map((block) => block.id);
    const results = blocks
      .filter((block) => block.type === "tool_result")
      .map((block) => block.tool_use_id);
    expect(results).toEqual(calls);
    expect(calls).toHaveLength(2);
  });

  test("names a rejected key and used-up credit for the user", async () => {
    const context: Context = {
      systemPrompt: "You are Bella.",
      messages: [{ role: "user", content: "Hi", timestamp: 1 }],
      tools: [],
    };
    const replies = [
      apiError(401, "authentication_error", "invalid x-api-key"),
      apiError(
        400,
        "invalid_request_error",
        "Your credit balance is too low to access the Anthropic API.",
      ),
      apiError(402, "billing_error", "Billing problem"),
      apiError(400, "invalid_request_error", "messages: field required"),
    ];
    const problems: (string | undefined)[] = [];

    for (const response of replies) {
      fetchMock.mockImplementationOnce(async () => response);
      const reply = await complete(context);
      expect(reply.stopReason).toBe("error");
      problems.push(describeAiProviderError(reply.provider, reply.errorMessage ?? ""));
    }

    expect(problems[0]).toContain("rejected the API key");
    expect(problems[1]).toContain("credit has run out");
    expect(problems[2]).toContain("credit has run out");
    expect(problems[3]).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  test("a switch to Anthropic with a rejected key names the key", async () => {
    fetchMock.mockImplementation(async () =>
      apiError(401, "authentication_error", "invalid x-api-key"),
    );

    const problem = await LlmClient.instance.verifySettings(
      { ...DefaultConfigRecord, [EConfigKey.AiProvider]: EAiProvider.Anthropic },
      [EModelPurpose.Utility, EModelPurpose.Main],
      { turnId: "test", chatId: undefined, platform: undefined },
    );

    expect(problem).toContain("rejected the API key");
  });
});

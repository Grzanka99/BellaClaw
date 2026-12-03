import { describe, expect, mock, test } from "bun:test";
import { EEventType } from "@bellaclaw/database";
import { CommandRejectedError, type TEventRequester } from "../../../events";
import { ERejectionCode } from "../../../events/catalog";
import { testEventRequester } from "../../../events/test-utils";
import { EResearchErrorCode } from "../../../research/types";
import { DefaultConfigRecord } from "../../../settings/schema";
import { startResearch } from ".";

function execute(request: ReturnType<typeof mock>, args: unknown) {
  return startResearch
    .createAgentTool({
      conversationKey: "signal:+100",
      ownerKey: "account:owner",
      settings: DefaultConfigRecord,
      trace: { turnId: "test", chatId: undefined, platform: undefined },
      events: { ...testEventRequester, request: request as unknown as TEventRequester["request"] },
      verifySettings: mock(async () => undefined),
      runScheduledTask: mock(async () => {
        throw new Error("not used");
      }),
    })
    .execute("call", args);
}

describe("start-research", () => {
  test("requests a run for the chat and returns its id and topic", async () => {
    const request = mock(async () => ({
      payload: {
        runId: "r1",
        ownerKey: "account:owner",
        conversationKey: "signal:+100",
        topic: "Pixel vs iPhone",
        task: "Compare the cameras",
      },
    }));

    const result = await execute(request, {
      topic: "Pixel vs iPhone",
      task: "Compare the cameras",
    });

    expect(request).toHaveBeenCalledWith(
      EEventType.ResearchStartRequested,
      {
        ownerKey: "account:owner",
        conversationKey: "signal:+100",
        topic: "Pixel vs iPhone",
        task: "Compare the cameras",
      },
      expect.objectContaining({ outcome: EEventType.ResearchStarted, key: "signal:+100" }),
    );
    expect(result?.details).toEqual({ runId: "r1", topic: "Pixel vs iPhone" });
  });

  test("turns a running research into a clear error", async () => {
    const request = mock(async () => {
      throw new CommandRejectedError(
        ERejectionCode.Invalid,
        "A research run is already running in this chat.",
        EResearchErrorCode.Running,
      );
    });

    const result = await execute(request, { topic: "Pixel vs iPhone", task: "Compare" });

    expect(result).toEqual({
      content: [
        {
          type: "text",
          text: "A research run is already running in this chat. Nothing was started",
        },
      ],
      details: { errorCode: EResearchErrorCode.Running },
      isError: true,
    });
  });
});

import { describe, expect, mock, test } from "bun:test";
import { EEventType } from "@bellaclaw/database";
import { CommandRejectedError, type TEventRequester } from "../../../events";
import { ERejectionCode } from "../../../events/catalog";
import { testEventRequester } from "../../../events/test-utils";
import { EResearchErrorCode } from "../../../research/types";
import { DefaultConfigRecord } from "../../../settings/schema";
import { cancelResearch } from ".";

function execute(request: ReturnType<typeof mock>) {
  return cancelResearch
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
    .execute("call", {});
}

describe("cancel-research", () => {
  test("requests the chat's cancel and returns the cancelled run", async () => {
    const request = mock(async () => ({
      payload: { ownerKey: "account:owner", conversationKey: "signal:+100", runId: "r1" },
    }));

    const result = await execute(request);

    expect(request).toHaveBeenCalledWith(
      EEventType.ResearchCancelRequested,
      { ownerKey: "account:owner", conversationKey: "signal:+100", notice: false },
      expect.objectContaining({ outcome: EEventType.ResearchChanged, key: "signal:+100" }),
    );
    expect(result?.details).toEqual({ runId: "r1", cancelled: true });
  });

  test("turns no running research into a clear error", async () => {
    const request = mock(async () => {
      throw new CommandRejectedError(
        ERejectionCode.Invalid,
        "No research run is running in this chat.",
        EResearchErrorCode.NotRunning,
      );
    });

    const result = await execute(request);

    expect(result).toEqual({
      content: [
        { type: "text", text: "No research run is running in this chat. Nothing was cancelled" },
      ],
      details: { errorCode: EResearchErrorCode.NotRunning },
      isError: true,
    });
  });
});

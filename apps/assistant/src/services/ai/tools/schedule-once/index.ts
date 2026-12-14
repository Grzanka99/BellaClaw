import { EEventType } from "@bellaclaw/database";
import type { TOption } from "@bellaclaw/shared";
import { arr, bool, int, obj, opt, type Static, str } from "@earendil-works/pi-schema";
import { AutomationService } from "../../../automation";
import { fromCronJobRecord } from "../../../cron/types";
import { IdentityService } from "../../../identity";
import { EConfigKey } from "../../../settings/schema";
import { runAutomationOperation } from "../automation-errors";
import {
  absentIfBlank,
  LOCAL_FIRE_AT_PATTERN,
  parseAutomationNames,
  parseCronContent,
  parseLocalFireAt,
  runCronJobOperation,
} from "../cron-content";
import { defineTool, requireChatId } from "../define-tool";
import { findRecipient } from "../recipient";
import instructions from "./instructions.xml" with { type: "text" };

export const SScheduleOnceArgs = obj({
  name: str({
    description: "Unique one-time job name used to reference, update, or cancel it",
  }),
  fireAt: str({
    pattern: LOCAL_FIRE_AT_PATTERN,
    description: "Future local date-time in the owner's timezone, YYYY-MM-DDTHH:mm[:ss], no offset",
  }),
  reminderText: opt(
    str({ description: "Plain reminder text for a direct, non-generated reminder" }),
  ),
  reminderPromptData: opt(
    str({ description: "Structured reminder prompt data serialized as JSON" }),
  ),
  reminderFallbackText: opt(str({ description: "Fallback text required with reminderPromptData" })),
  taskPrompt: opt(str({ description: "Autonomous objective requiring tools at firing time" })),
  taskFallbackText: opt(str({ description: "Fallback text required with taskPrompt" })),
  automations: opt(
    arr(str(), {
      description:
        "Names of saved automations run in order at firing time; alone their text outputs are sent as written, with taskPrompt they feed the task",
    }),
  ),
  overwrite: opt(bool({ description: "Replace an existing one-time job with the same name" })),
  nagEveryMinutes: opt(
    int({
      minimum: 1,
      description:
        "Minutes between repeats of a nagging reminder: after fireAt it fires again every interval until it is unscheduled; omit for a reminder that fires once",
    }),
  ),
  title: opt(
    str({
      description:
        "Short title of a nagging reminder in the user's language, naming the action, such as 'Confirm your interview'; required with nagEveryMinutes",
    }),
  ),
  recipient: opt(
    str({
      description:
        "Contact id from <contacts> when the user asks to remind that person; omit or leave blank for the user's own reminder",
    }),
  ),
});

export function validateScheduleOnceArgs(args: Static<typeof SScheduleOnceArgs>, timezone: string) {
  return {
    name: args.name,
    content: parseCronContent(args, true),
    automations: parseAutomationNames(args.automations) ?? [],
    fireAt: parseLocalFireAt(args.fireAt, timezone),
    overwrite: args.overwrite,
    nagEveryMinutes: args.nagEveryMinutes,
    title: absentIfBlank(args.title),
  };
}

export const scheduleOnce = defineTool({
  name: "schedule-once",
  label: "Schedule one-time job",
  description:
    "Schedule a one-time reminder or autonomous task requiring tools. Provide exactly one content mode: reminderText; reminderPromptData with reminderFallbackText; or taskPrompt with taskFallbackText. automations may be attached alone (their text outputs are sent as written) or with taskPrompt (their outputs feed the task).",
  schema: SScheduleOnceArgs,
  instructions,
  mode: "sequential",
  logSafe: [
    "fireAt",
    "overwrite",
    "nagEveryMinutes",
    "type",
    ["pattern", "cronPattern"],
    "nextRunAt",
    "timezone",
    "status",
  ],
  privateErrors: true,
  execute: async (context, args) => {
    const ownerTimezone = context.settings[EConfigKey.AiInstructionsTimezone];
    const { automations, ...validatedArgs } = validateScheduleOnceArgs(args, ownerTimezone);
    const ownerKey = requireChatId(context.ownerKey);
    const automationIds = await runAutomationOperation(() =>
      AutomationService.instance.resolveNames(ownerKey, automations),
    );
    let scope = ownerKey;
    let createdByName: TOption<string>;
    let recipient: TOption<string>;
    let targetConversationKey: TOption<string>;

    const recipientId = absentIfBlank(args.recipient);

    if (recipientId !== undefined) {
      const contact = await findRecipient(ownerKey, (entry) => entry.id === recipientId);
      scope = contact.targetOwnerKey;
      createdByName = contact.knownAs;
      recipient = contact.name;
    } else if (
      context.conversationKey !== undefined &&
      IdentityService.instance.isAgentConversation(context.conversationKey)
    ) {
      // the owner's own job set in an agent's chat delivers to that chat
      targetConversationKey = context.conversationKey;
    }

    const job = await runCronJobOperation(ownerKey, async () => {
      const scheduled = await context.events.request(
        EEventType.CronJobScheduleRequested,
        {
          ...validatedArgs,
          fireAt: validatedArgs.fireAt.getTime(),
          automationIds,
          scope,
          createdBy: ownerKey,
          createdByName,
          targetConversationKey,
          timezone: ownerTimezone,
        },
        { outcome: EEventType.CronJobScheduled, step: undefined, key: scope, timeoutMs: undefined },
      );

      return fromCronJobRecord(scheduled.payload.job);
    });

    return { ...job, recipient };
  },
});

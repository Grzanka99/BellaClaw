import { EEventType } from "@bellaclaw/database";
import { bool, int, obj, opt } from "@earendil-works/pi-schema";
import { CronScheduler } from "../../../cron";
import { fromCronJobRecord } from "../../../cron/types";
import { runCronJobOperation } from "../cron-content";
import { defineTool, requireChatId, ToolError } from "../define-tool";
import instructions from "./instructions.xml" with { type: "text" };

export const unscheduleCronJob = defineTool({
  name: "unschedule-cron-job",
  label: "Delete cron job",
  description:
    "Cancel a previously scheduled one-time or recurring cron job by id, or stop a nagging reminder whose action the user did, with done.",
  schema: obj({
    id: int({ minimum: 1, description: "Id of the cron job to cancel, from list-cron-jobs" }),
    done: opt(
      bool({
        description:
          "true when the user did the action of this nagging reminder: it stops with a done receipt in the chat; omit to cancel it without a receipt",
      }),
    ),
  }),
  instructions,
  mode: "sequential",
  logSafe: ["type", ["pattern", "cronPattern"], "nextRunAt", "timezone", "status"],
  privateErrors: true,
  execute: async (context, args) => {
    const ownerKey = requireChatId(context.ownerKey);
    const job = await CronScheduler.instance.get(args.id, ownerKey);

    if (job === undefined) {
      throw new ToolError("job-not-found", `No job found with id: ${args.id}`);
    }

    return runCronJobOperation(ownerKey, async () => {
      const cancelled = await context.events.request(
        EEventType.CronJobCancelRequested,
        { name: job.name, scope: job.scope, createdBy: job.createdBy, done: args.done },
        {
          outcome: EEventType.CronJobCancelled,
          step: undefined,
          key: job.scope,
          timeoutMs: undefined,
        },
      );

      return fromCronJobRecord(cancelled.payload.job);
    });
  },
});

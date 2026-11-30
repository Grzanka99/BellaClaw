import { EEventType } from "@bellaclaw/database";
import { int, obj } from "@earendil-works/pi-schema";
import { CronScheduler } from "../../../cron";
import { fromCronJobRecord } from "../../../cron/types";
import { runCronJobOperation } from "../cron-content";
import { defineTool, requireChatId, ToolError } from "../define-tool";
import instructions from "./instructions.xml" with { type: "text" };

export const unscheduleCronJob = defineTool({
  name: "unschedule-cron-job",
  label: "Delete cron job",
  description: "Cancel a previously scheduled one-time or recurring cron job by id.",
  schema: obj({
    id: int({ minimum: 1, description: "Id of the cron job to cancel, from list-cron-jobs" }),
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
        { name: job.name, scope: job.scope, createdBy: job.createdBy },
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

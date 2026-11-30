import { EEventType } from "@bellaclaw/database";
import type { TOption } from "@bellaclaw/shared";
import { testEventRequester } from "../events/test-utils";
import type { CronScheduler } from ".";
import {
  fromCronJobRecord,
  type TCreateOnceArgs,
  type TCreateRecurringArgs,
  type TCronJob,
} from "./types";

// the cron commands the schedule tools send; a rejection throws CommandRejectedError. createdBy
// defaults to the scope: the owner's own job

type TTestArgs<T> = Omit<T, "createdBy"> & { createdBy?: string };

export async function createRecurring(args: TTestArgs<TCreateRecurringArgs>): Promise<TCronJob> {
  const scheduled = await testEventRequester.request(
    EEventType.CronJobScheduleRequested,
    { ...args, createdBy: args.createdBy ?? args.scope, automationIds: args.automationIds ?? [] },
    {
      outcome: EEventType.CronJobScheduled,
      step: undefined,
      key: args.scope,
      timeoutMs: undefined,
    },
  );

  return fromCronJobRecord(scheduled.payload.job);
}

export async function createOnce(args: TTestArgs<TCreateOnceArgs>): Promise<TCronJob> {
  const scheduled = await testEventRequester.request(
    EEventType.CronJobScheduleRequested,
    {
      ...args,
      createdBy: args.createdBy ?? args.scope,
      automationIds: args.automationIds ?? [],
      fireAt: args.fireAt.getTime(),
    },
    {
      outcome: EEventType.CronJobScheduled,
      step: undefined,
      key: args.scope,
      timeoutMs: undefined,
    },
  );

  return fromCronJobRecord(scheduled.payload.job);
}

export async function cancelJob(name: string, scope: string, createdBy = scope): Promise<TCronJob> {
  const cancelled = await testEventRequester.request(
    EEventType.CronJobCancelRequested,
    { name, scope, createdBy },
    { outcome: EEventType.CronJobCancelled, step: undefined, key: scope, timeoutMs: undefined },
  );

  return fromCronJobRecord(cancelled.payload.job);
}

// the active own job of the scope with the name
export async function getActive(
  scheduler: CronScheduler,
  name: string,
  scope: string,
): Promise<TOption<TCronJob>> {
  return (await scheduler.list(scope)).find(
    (job) => job.name === name && job.scope === scope && job.createdBy === scope,
  );
}

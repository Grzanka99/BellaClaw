ALTER TABLE `cron_engine_jobs` ADD `nagEveryMinutes` integer;--> statement-breakpoint
ALTER TABLE `cron_engine_jobs` ADD `title` text;--> statement-breakpoint
ALTER TABLE `cron_engine_jobs` ADD `firstFiredAt` integer;--> statement-breakpoint
ALTER TABLE `cron_engine_jobs` ADD `snoozed` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `memories` ADD `reminderDone` text;
DROP INDEX `cron_engine_jobs_name_scope_unique`;--> statement-breakpoint
ALTER TABLE `cron_engine_jobs` ADD `createdBy` text NOT NULL DEFAULT '';--> statement-breakpoint
UPDATE `cron_engine_jobs` SET `createdBy` = `scope`;--> statement-breakpoint
ALTER TABLE `cron_engine_jobs` ADD `createdByName` text;--> statement-breakpoint
CREATE UNIQUE INDEX `cron_engine_jobs_name_scope_created_by_unique` ON `cron_engine_jobs` (`name`,`scope`,`createdBy`) WHERE "cron_engine_jobs"."status" = 'active';
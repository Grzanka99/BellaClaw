CREATE TABLE `research_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`ownerKey` text NOT NULL,
	`conversationKey` text NOT NULL,
	`topic` text NOT NULL,
	`task` text NOT NULL,
	`state` text NOT NULL,
	`steps` text DEFAULT '[]' NOT NULL,
	`createdAt` integer NOT NULL,
	`endedAt` integer
);
--> statement-breakpoint
CREATE INDEX `research_runs_conversation_idx` ON `research_runs` (`conversationKey`,`state`);
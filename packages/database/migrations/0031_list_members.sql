CREATE TABLE `list_members` (
	`listId` text NOT NULL,
	`memberKey` text NOT NULL,
	`sharedByName` text NOT NULL,
	`createdAt` integer NOT NULL,
	PRIMARY KEY(`listId`, `memberKey`)
);
--> statement-breakpoint
CREATE INDEX `list_members_member_idx` ON `list_members` (`memberKey`);
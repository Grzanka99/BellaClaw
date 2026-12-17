CREATE TABLE `mailboxes` (
	`id` text PRIMARY KEY NOT NULL,
	`ownerKey` text NOT NULL,
	`address` text NOT NULL,
	`ownerAddresses` text NOT NULL,
	`imapHost` text NOT NULL,
	`imapPort` integer NOT NULL,
	`smtpHost` text NOT NULL,
	`smtpPort` integer NOT NULL,
	`user` text NOT NULL,
	`status` text NOT NULL,
	`uidValidity` integer,
	`lastUid` integer,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mailboxes_ownerKey_unique` ON `mailboxes` (`ownerKey`);
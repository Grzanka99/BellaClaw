CREATE TABLE `email_contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`ownerKey` text NOT NULL,
	`name` text NOT NULL,
	`address` text NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `email_contacts_owner_address_unique` ON `email_contacts` (`ownerKey`,`address`);
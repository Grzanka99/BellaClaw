CREATE TABLE `contact_link_codes` (
	`code` text PRIMARY KEY NOT NULL,
	`ownerKey` text NOT NULL,
	`name` text NOT NULL,
	`expiresAt` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`ownerKey` text NOT NULL,
	`targetOwnerKey` text NOT NULL,
	`name` text NOT NULL,
	`aliases` text DEFAULT '[]' NOT NULL,
	`knownAs` text NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `contacts_owner_target_unique` ON `contacts` (`ownerKey`,`targetOwnerKey`);
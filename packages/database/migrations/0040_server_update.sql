CREATE TABLE `server_update` (
	`id` integer PRIMARY KEY NOT NULL,
	`runId` text NOT NULL,
	`state` text NOT NULL,
	`outcome` text NOT NULL,
	`text` text NOT NULL,
	`updatedAt` integer NOT NULL
);

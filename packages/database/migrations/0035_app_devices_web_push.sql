PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_app_devices` (
	`id` text PRIMARY KEY NOT NULL,
	`accountId` text NOT NULL,
	`fcmToken` text,
	`endpoint` text,
	`publicKey` text NOT NULL,
	`authSecret` text NOT NULL,
	`registeredAt` integer NOT NULL,
	CONSTRAINT "app_devices_kind_check" CHECK(("__new_app_devices"."fcmToken" is null) <> ("__new_app_devices"."endpoint" is null))
);
--> statement-breakpoint
INSERT INTO `__new_app_devices`("id", "accountId", "fcmToken", "endpoint", "publicKey", "authSecret", "registeredAt") SELECT "id", "accountId", "fcmToken", NULL, "publicKey", "authSecret", "registeredAt" FROM `app_devices`;--> statement-breakpoint
DROP TABLE `app_devices`;--> statement-breakpoint
ALTER TABLE `__new_app_devices` RENAME TO `app_devices`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `app_devices_account_idx` ON `app_devices` (`accountId`);
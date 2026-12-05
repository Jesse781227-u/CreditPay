ALTER TABLE `waitlist_members` ADD `device_key` text;--> statement-breakpoint
ALTER TABLE `waitlist_members` ADD `device_bound_at` integer;--> statement-breakpoint
ALTER TABLE `waitlist_members` ADD `device_agent` text;--> statement-breakpoint
CREATE UNIQUE INDEX `waitlist_members_device_key_unique` ON `waitlist_members` (`device_key`);
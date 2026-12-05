-- Who did what in /admin: exports, sends, cancels, phone releases and sign-in links. Read-only once written.
CREATE TABLE `staff_activity` (
	`id` text PRIMARY KEY NOT NULL,
	`staff_id` text,
	`staff_email` text NOT NULL,
	`action` text NOT NULL,
	`target` text,
	`details` text,
	`ip` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`staff_id`) REFERENCES `staff_users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `staff_activity_created_idx` ON `staff_activity` (`created_at`);

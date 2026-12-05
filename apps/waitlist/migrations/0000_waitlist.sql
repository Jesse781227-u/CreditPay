CREATE TABLE `notification_campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`template` text NOT NULL,
	`audience` text NOT NULL,
	`launch_at` integer NOT NULL,
	`send_at` integer NOT NULL,
	`status` text DEFAULT 'SCHEDULED' NOT NULL,
	`created_by_id` text,
	`started_at` integer,
	`completed_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`created_by_id`) REFERENCES `staff_users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `notification_campaigns_status_send_idx` ON `notification_campaigns` (`status`,`send_at`);--> statement-breakpoint
CREATE TABLE `notification_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`member_id` text NOT NULL,
	`channel` text NOT NULL,
	`status` text DEFAULT 'PENDING' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`claimed_at` integer,
	`sent_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `notification_campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`member_id`) REFERENCES `waitlist_members`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notification_deliveries_pending_idx` ON `notification_deliveries` (`status`,`channel`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `notification_deliveries_once` ON `notification_deliveries` (`campaign_id`,`member_id`,`channel`);--> statement-breakpoint
CREATE TABLE `push_subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`endpoint` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`user_agent` text,
	`disabled_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `waitlist_members`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_subscriptions_endpoint_unique` ON `push_subscriptions` (`endpoint`);--> statement-breakpoint
CREATE INDEX `push_subscriptions_member_idx` ON `push_subscriptions` (`member_id`);--> statement-breakpoint
CREATE TABLE `staff_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`staff_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`staff_id`) REFERENCES `staff_users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `staff_sessions_token_hash_unique` ON `staff_sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `staff_sessions_staff_idx` ON `staff_sessions` (`staff_id`);--> statement-breakpoint
CREATE TABLE `staff_users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`password_hash` text NOT NULL,
	`role` text NOT NULL,
	`failed_login_attempts` integer DEFAULT 0 NOT NULL,
	`locked_until` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `staff_users_email_unique` ON `staff_users` (`email`);--> statement-breakpoint
CREATE TABLE `waitlist_members` (
	`id` text PRIMARY KEY NOT NULL,
	`referral_code` text NOT NULL,
	`referred_by_id` text,
	`full_name` text NOT NULL,
	`email` text NOT NULL,
	`phone` text NOT NULL,
	`address` text NOT NULL,
	`state` text NOT NULL,
	`city` text NOT NULL,
	`area` text NOT NULL,
	`geo_country` text,
	`geo_region` text,
	`geo_city` text,
	`consent_version` text NOT NULL,
	`consent_accepted_at` integer NOT NULL,
	`ip` text,
	`email_verified_at` integer,
	`phone_verified_at` integer,
	`email_link_sent_at` integer,
	`email_link_sends` integer DEFAULT 0 NOT NULL,
	`otp_hash` text,
	`otp_expires_at` integer,
	`otp_sent_at` integer,
	`otp_sends` integer DEFAULT 0 NOT NULL,
	`otp_attempts` integer DEFAULT 0 NOT NULL,
	`email_opt_out_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`referred_by_id`) REFERENCES `waitlist_members`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `waitlist_members_referral_code_unique` ON `waitlist_members` (`referral_code`);--> statement-breakpoint
CREATE UNIQUE INDEX `waitlist_members_email_unique` ON `waitlist_members` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `waitlist_members_phone_unique` ON `waitlist_members` (`phone`);--> statement-breakpoint
CREATE INDEX `waitlist_members_referred_by_idx` ON `waitlist_members` (`referred_by_id`);--> statement-breakpoint
CREATE INDEX `waitlist_members_state_city_idx` ON `waitlist_members` (`state`,`city`);--> statement-breakpoint
CREATE INDEX `waitlist_members_ip_created_idx` ON `waitlist_members` (`ip`,`created_at`);--> statement-breakpoint
CREATE INDEX `waitlist_members_created_idx` ON `waitlist_members` (`created_at`);--> statement-breakpoint
CREATE TABLE `waitlist_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `waitlist_members`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `waitlist_sessions_token_hash_unique` ON `waitlist_sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `waitlist_sessions_member_idx` ON `waitlist_sessions` (`member_id`);
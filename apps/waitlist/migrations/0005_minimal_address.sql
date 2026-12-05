ALTER TABLE `waitlist_members` ADD `marketing_opt_in` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `waitlist_members` ADD `marketing_opt_in_at` integer;--> statement-breakpoint
-- The waitlist no longer keeps street addresses: keep only the area, city and state already parsed out.
UPDATE `waitlist_members` SET `address` = `area` || ', ' || `city` || ', ' || `state`;

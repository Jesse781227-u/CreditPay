ALTER TABLE `waitlist_members` ADD `public_id` text;--> statement-breakpoint
-- Give everyone who joined before this a random User ID. Hex digits only here; new ones use a wider alphabet.
UPDATE `waitlist_members` SET `public_id` = 'CP-' || substr(hex(randomblob(2)), 1, 4) || '-' || substr(hex(randomblob(1)), 1, 2) WHERE `public_id` IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `waitlist_members_public_id_unique` ON `waitlist_members` (`public_id`);

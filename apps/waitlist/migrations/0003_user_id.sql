ALTER TABLE `waitlist_members` ADD `member_no` integer;--> statement-breakpoint
-- Number everyone who joined before User IDs, in the order they joined.
UPDATE `waitlist_members` SET `member_no` = (
  SELECT `n` FROM (
    SELECT `id`, row_number() OVER (ORDER BY `created_at`, `id`) AS `n` FROM `waitlist_members`
  ) AS `ordered` WHERE `ordered`.`id` = `waitlist_members`.`id`
);--> statement-breakpoint
CREATE UNIQUE INDEX `waitlist_members_member_no_unique` ON `waitlist_members` (`member_no`);

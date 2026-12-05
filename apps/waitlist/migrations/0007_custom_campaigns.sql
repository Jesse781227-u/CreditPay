-- Custom messages written by staff: their own title and text, instead of a fixed template.
ALTER TABLE `notification_campaigns` ADD `title` text;--> statement-breakpoint
ALTER TABLE `notification_campaigns` ADD `body` text;

-- Preserve existing inquiry/outbox records; birthdays are entirely optional.
-- JSON retains month/day without inventing a birth year.
ALTER TABLE inquiries ADD COLUMN birthday TEXT;

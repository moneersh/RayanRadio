-- Preserve every original article and delivery. Existing articles are translated
-- only by an authenticated editorial action, never by a public read or scheduler.
ALTER TABLE cms_publishing_posts ADD COLUMN source_language TEXT CHECK(source_language IN ('ar','en'));
ALTER TABLE cms_publishing_posts ADD COLUMN translation_language TEXT CHECK(translation_language IN ('ar','en'));
ALTER TABLE cms_publishing_posts ADD COLUMN translated_title TEXT NOT NULL DEFAULT '' CHECK(length(translated_title)<=720);
ALTER TABLE cms_publishing_posts ADD COLUMN translated_summary TEXT NOT NULL DEFAULT '' CHECK(length(translated_summary)<=1280);
ALTER TABLE cms_publishing_posts ADD COLUMN translated_body TEXT NOT NULL DEFAULT '' CHECK(length(translated_body)<=80000);
ALTER TABLE cms_publishing_posts ADD COLUMN translated_author TEXT NOT NULL DEFAULT '' CHECK(length(translated_author)<=480);
ALTER TABLE cms_publishing_posts ADD COLUMN translation_status TEXT NOT NULL DEFAULT 'none' CHECK(translation_status IN ('none','current','failed'));
ALTER TABLE cms_publishing_posts ADD COLUMN translation_source_hash TEXT;

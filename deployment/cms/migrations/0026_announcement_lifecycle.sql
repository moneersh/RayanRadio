-- Add author-facing names and source-language metadata without changing any
-- existing announcement, public banner text, revision or publishing token.
ALTER TABLE newsroom_announcements ADD COLUMN name TEXT NOT NULL DEFAULT '' CHECK(length(name)<=120);
ALTER TABLE newsroom_announcements ADD COLUMN source_text TEXT NOT NULL DEFAULT '' CHECK(length(source_text)<=500);
ALTER TABLE newsroom_announcements ADD COLUMN source_language TEXT CHECK(source_language IS NULL OR source_language IN ('ar','en'));
ALTER TABLE newsroom_announcements ADD COLUMN translation_status TEXT NOT NULL DEFAULT 'empty' CHECK(translation_status IN ('empty','unknown','current','failed'));
ALTER TABLE newsroom_announcements ADD COLUMN deleted_at INTEGER CHECK(deleted_at IS NULL OR deleted_at>0);
ALTER TABLE newsroom_announcements ADD COLUMN unpublished_at INTEGER CHECK(unpublished_at IS NULL OR unpublished_at>0);

UPDATE newsroom_announcements SET
  name=substr(replace(replace(replace(CASE
    WHEN trim(announcement_en)!='' THEN announcement_en
    WHEN trim(announcement_ar)!='' THEN announcement_ar
    ELSE 'Announcement '||substr(id,1,8) END,char(10),' '),char(13),' '),char(9),' '),1,120),
  source_text=CASE WHEN trim(announcement_en)!='' THEN announcement_en WHEN trim(announcement_ar)!='' THEN announcement_ar ELSE '' END,
  source_language=CASE WHEN trim(announcement_en)!='' THEN 'en' WHEN trim(announcement_ar)!='' THEN 'ar' ELSE NULL END,
  translation_status=CASE WHEN trim(announcement_en)!='' AND trim(announcement_ar)!='' THEN 'current'
    WHEN trim(announcement_en)='' AND trim(announcement_ar)='' THEN 'empty' ELSE 'unknown' END;

CREATE INDEX newsroom_announcements_visible_author ON newsroom_announcements(deleted_at,author_email,updated_at,id);

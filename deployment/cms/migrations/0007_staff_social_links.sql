-- Optional public profile links do not rewrite profiles, media, or audit history.
ALTER TABLE cms_staff ADD COLUMN social_links_json TEXT NOT NULL DEFAULT '{}'
  CHECK(json_valid(social_links_json) AND json_type(social_links_json) = 'object');

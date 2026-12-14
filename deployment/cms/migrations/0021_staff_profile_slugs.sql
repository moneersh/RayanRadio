-- Keep current name-based employee URLs unique. Existing rows receive their
-- deterministic public name on read and persist it on their next normal save.
-- Names, translations, publication dates, revisions and audit history are intact.
CREATE UNIQUE INDEX cms_staff_profile_slug
ON cms_staff(json_extract(extras_json, '$.profileSlug'))
WHERE json_type(extras_json, '$.profileSlug') = 'text';

-- Deploy the capability-aware Worker before applying this data migration.
-- Only the saved built-in Broadcaster role gains the two report permissions.
UPDATE newsroom_roles
SET permissions_json=CASE
  WHEN EXISTS(SELECT 1 FROM json_each(permissions_json) WHERE value='newsroom.analytics.website.read')
    THEN json_insert(permissions_json,'$[#]','newsroom.analytics.radio.read')
  WHEN EXISTS(SELECT 1 FROM json_each(permissions_json) WHERE value='newsroom.analytics.radio.read')
    THEN json_insert(permissions_json,'$[#]','newsroom.analytics.website.read')
  ELSE json_insert(permissions_json,'$[#]','newsroom.analytics.website.read','$[#]','newsroom.analytics.radio.read')
END,
revision=revision+1,
updated_at=CAST(strftime('%s','now') AS INTEGER)*1000,
updated_by='system',
mutation_token='migration-0031-broadcaster-analytics'
WHERE id='broadcaster' AND built_in=1
  AND NOT EXISTS(SELECT 1 FROM newsroom_audit WHERE id='migration-0031-broadcaster-analytics')
  AND (
    NOT EXISTS(SELECT 1 FROM json_each(permissions_json) WHERE value='newsroom.analytics.website.read')
    OR NOT EXISTS(SELECT 1 FROM json_each(permissions_json) WHERE value='newsroom.analytics.radio.read')
  );

INSERT INTO newsroom_audit(id,actor,action,entity_type,entity_id,revision,at)
SELECT 'migration-0031-broadcaster-analytics','system','role_saved','role',id,revision,updated_at
FROM newsroom_roles
WHERE id='broadcaster' AND built_in=1 AND mutation_token='migration-0031-broadcaster-analytics'
ON CONFLICT(id) DO NOTHING;

-- The private mail service requires one UUID-shaped receipt ID per recipient.
-- Only staff whose current role and assignment are active receive this notice.
INSERT INTO newsroom_notifications(id,dedupe_key,recipient,event,payload_json,locale,next_attempt_at,created_at,updated_at)
SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89AB',(random() & 3)+1,1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))),
  'migration:0031:broadcaster-analytics:'||m.email,m.email,'role_updated',
  json_object('role',r.id,'roleNameAr',r.name_ar,'roleNameEn',r.name_en,'actor','system'),
  'ar',r.updated_at,r.updated_at,r.updated_at
FROM newsroom_memberships m JOIN newsroom_roles r ON r.id=m.role
WHERE r.id='broadcaster' AND r.built_in=1 AND r.active=1 AND r.deleted_at IS NULL AND m.active=1
  AND r.mutation_token='migration-0031-broadcaster-analytics'
  AND EXISTS(SELECT 1 FROM newsroom_audit WHERE id='migration-0031-broadcaster-analytics')
ON CONFLICT(dedupe_key) DO NOTHING;

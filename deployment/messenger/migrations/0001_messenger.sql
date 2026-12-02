PRAGMA foreign_keys = ON;

CREATE TABLE messenger_contacts (
  id TEXT NOT NULL UNIQUE,
  page_id TEXT NOT NULL,
  psid TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'subscribed' CHECK(status IN ('subscribed','unsubscribed')),
  last_interaction_at INTEGER NOT NULL,
  confirmed_at INTEGER,
  opted_out_at INTEGER,
  status_changed_at INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(page_id, psid)
);
CREATE INDEX messenger_contacts_window ON messenger_contacts(status, last_interaction_at);

-- Short-lived keyed deletion watermarks prevent retrying erased user actions.
-- No Page ID, PSID, contact ID, or message content is retained here.
CREATE TABLE messenger_erasure_markers (
  marker_hmac TEXT PRIMARY KEY,
  erased_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX messenger_erasure_expiry ON messenger_erasure_markers(expires_at);

CREATE TABLE messenger_topics (
  id TEXT PRIMARY KEY,
  label_ar TEXT NOT NULL
);
INSERT INTO messenger_topics VALUES
  ('breaking_news','الأخبار العاجلة'),('episodes','البرامج والحلقات'),
  ('live','البث المباشر'),('weekly','النشرة الأسبوعية');

CREATE TABLE messenger_contact_topics (
  page_id TEXT NOT NULL,
  psid TEXT NOT NULL,
  topic TEXT NOT NULL REFERENCES messenger_topics(id),
  confirmed_at INTEGER NOT NULL,
  notice_version TEXT NOT NULL,
  source TEXT NOT NULL,
  PRIMARY KEY(page_id,psid,topic),
  FOREIGN KEY(page_id,psid) REFERENCES messenger_contacts(page_id,psid) ON DELETE CASCADE
);
CREATE INDEX messenger_topic_audience ON messenger_contact_topics(topic,page_id,psid);

CREATE TABLE messenger_consent_events (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL,
  psid TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('confirm','unsubscribe','subscribe','remove')),
  topic TEXT,
  notice_version TEXT NOT NULL,
  source TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  FOREIGN KEY(page_id,psid) REFERENCES messenger_contacts(page_id,psid) ON DELETE CASCADE
);
CREATE INDEX messenger_consent_contact ON messenger_consent_events(page_id,psid,occurred_at);
CREATE INDEX messenger_consent_topic ON messenger_consent_events(page_id,psid,topic,occurred_at);

CREATE TABLE messenger_webhook_events (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL,
  psid TEXT NOT NULL,
  event_at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  command_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','processed','failed')),
  lease_until INTEGER,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  processed_at INTEGER,
  error_code TEXT,
  intake_token TEXT NOT NULL,
  unsubscribe INTEGER NOT NULL DEFAULT 0 CHECK(unsubscribe IN (0,1)),
  FOREIGN KEY(page_id,psid) REFERENCES messenger_contacts(page_id,psid) ON DELETE CASCADE
);
CREATE INDEX messenger_webhook_due ON messenger_webhook_events(status,lease_until,created_at);

CREATE TABLE messenger_campaigns (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL,
  name TEXT NOT NULL,
  topic TEXT NOT NULL REFERENCES messenger_topics(id),
  text TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','scheduled','running','paused','completed','cancelled')),
  scheduled_at INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  created_by TEXT NOT NULL,
  approved_at INTEGER,
  approved_by TEXT,
  audience_prepared INTEGER NOT NULL DEFAULT 0 CHECK(audience_prepared IN (0,1))
);
CREATE INDEX messenger_campaign_due ON messenger_campaigns(status,scheduled_at);

CREATE TABLE messenger_outbox (
  id TEXT PRIMARY KEY,
  dedupe_key TEXT NOT NULL UNIQUE,
  page_id TEXT NOT NULL,
  psid TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('response','campaign')),
  reason TEXT NOT NULL DEFAULT 'reply',
  message_json TEXT NOT NULL,
  campaign_id TEXT REFERENCES messenger_campaigns(id) ON DELETE CASCADE,
  topic TEXT REFERENCES messenger_topics(id),
  event_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','retry','sending','sent','skipped','failed','review_required')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL,
  lease_token TEXT,
  lease_until INTEGER,
  created_at INTEGER NOT NULL,
  sent_at INTEGER,
  provider_message_id TEXT,
  last_code TEXT,
  FOREIGN KEY(page_id,psid) REFERENCES messenger_contacts(page_id,psid) ON DELETE CASCADE,
  CHECK((kind='campaign' AND campaign_id IS NOT NULL AND topic IS NOT NULL) OR (kind='response' AND campaign_id IS NULL))
);
CREATE INDEX messenger_outbox_due ON messenger_outbox(status,next_attempt_at);
CREATE INDEX messenger_outbox_contact ON messenger_outbox(page_id,psid,status);
CREATE INDEX messenger_outbox_campaign ON messenger_outbox(campaign_id,status);

CREATE TABLE messenger_campaign_recipients (
  campaign_id TEXT NOT NULL REFERENCES messenger_campaigns(id) ON DELETE CASCADE,
  page_id TEXT NOT NULL,
  psid TEXT NOT NULL,
  outbox_id TEXT NOT NULL UNIQUE REFERENCES messenger_outbox(id) ON DELETE CASCADE,
  PRIMARY KEY(campaign_id,page_id,psid),
  FOREIGN KEY(page_id,psid) REFERENCES messenger_contacts(page_id,psid) ON DELETE CASCADE
);

-- Reservations count attempts conservatively, including ambiguous sends.
CREATE TABLE messenger_daily_budget (
  day TEXT PRIMARY KEY,
  reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved >= 0)
);

CREATE TABLE messenger_delivery_logs (
  id TEXT PRIMARY KEY,
  outbox_id TEXT REFERENCES messenger_outbox(id) ON DELETE CASCADE,
  outcome TEXT NOT NULL,
  code TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX messenger_delivery_log_age ON messenger_delivery_logs(created_at);

CREATE TABLE messenger_audit_logs (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_id TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE messenger_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL
);
INSERT INTO messenger_templates(id,name,text,updated_at,updated_by) VALUES
 ('welcome','الترحيب','أهلاً وسهلاً بكم في ريان FM 90.2 💙\nنغمة على كل وتر\nهذه محادثة آلية. اختاروا المحتوى الذي يهمكم، ثم أكدوا اختياركم. يمكنكم إلغاء الاشتراك بكتابة STOP أو إلغاء الاشتراك.\nhttps://rayanfm.net/',0,'system'),
 ('preference_saved','حفظ التفضيلات','تم حفظ اختياركم 💙 يمكنكم اختيار فئة أخرى أو إلغاء الاشتراك في أي وقت.\nhttps://rayanfm.net/',0,'system'),
 ('unsubscribed','إلغاء الاشتراك','تم إلغاء اشتراككم وإزالة جميع فئات المتابعة. 💙 للعودة اكتبوا اشتراك أو START.\nhttps://rayanfm.net/',0,'system'),
 ('fallback','الرد العام','أهلاً بكم في ريان FM 💙 لعرض فئات المحتوى اكتبوا اشتراك. لإلغاء الاشتراك اكتبوا STOP.\nhttps://rayanfm.net/',0,'system');
UPDATE messenger_templates SET text=replace(text,'\n',char(10));

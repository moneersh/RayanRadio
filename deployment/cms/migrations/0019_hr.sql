-- Recruitment records are independent of staff profiles and published station content.
CREATE TABLE opportunities (
 id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL DEFAULT '', title_ar TEXT NOT NULL DEFAULT '',
 description TEXT NOT NULL DEFAULT '', description_ar TEXT NOT NULL DEFAULT '', department TEXT NOT NULL DEFAULT '',
 opportunity_type TEXT NOT NULL DEFAULT 'employment' CHECK(opportunity_type IN ('employment','volunteer','internship','freelance')),
 employment_type TEXT NOT NULL DEFAULT '' CHECK(employment_type IN ('','full_time','part_time','contract')),
 work_arrangement TEXT NOT NULL DEFAULT '' CHECK(work_arrangement IN ('','on_site','remote','hybrid')),
 location TEXT NOT NULL DEFAULT '', location_ar TEXT NOT NULL DEFAULT '', responsibilities TEXT NOT NULL DEFAULT '', responsibilities_ar TEXT NOT NULL DEFAULT '',
 qualifications TEXT NOT NULL DEFAULT '', qualifications_ar TEXT NOT NULL DEFAULT '', vacancies INTEGER NOT NULL DEFAULT 1 CHECK(vacancies BETWEEN 1 AND 1000),
 cover_letter_required INTEGER NOT NULL DEFAULT 0 CHECK(cover_letter_required IN (0,1)), language TEXT NOT NULL DEFAULT 'ar' CHECK(language IN ('ar','en')),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','closed','archived')), application_deadline TEXT, published_at TEXT,
 mutation_token TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL, updated_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX idx_opportunities_status ON opportunities(status,published_at);
CREATE INDEX idx_opportunities_deadline ON opportunities(application_deadline);
CREATE TABLE applications (
 id TEXT PRIMARY KEY, opportunity_id TEXT NOT NULL REFERENCES opportunities(id) ON DELETE RESTRICT,
 application_reference TEXT NOT NULL UNIQUE, submission_key TEXT NOT NULL UNIQUE, submission_fingerprint TEXT NOT NULL,
 first_name TEXT NOT NULL, last_name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', cover_letter TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','under_review','shortlisted','interview_scheduled','interviewed','offer_sent','accepted','hired','rejected','withdrawn')),
 assigned_to TEXT NOT NULL DEFAULT '', rating INTEGER CHECK(rating BETWEEN 1 AND 5), source TEXT NOT NULL DEFAULT 'website', locale TEXT NOT NULL DEFAULT 'ar' CHECK(locale IN ('ar','en')),
 privacy_consent INTEGER NOT NULL CHECK(privacy_consent=1), privacy_policy_version TEXT NOT NULL, consent_at TEXT NOT NULL, retention_until TEXT NOT NULL,
 mutation_token TEXT NOT NULL DEFAULT '', interview_at TEXT, interview_details TEXT NOT NULL DEFAULT '', offer_details TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 1,
 submitted_at TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL DEFAULT '', deletion_pending INTEGER NOT NULL DEFAULT 0 CHECK(deletion_pending IN(0,1))
);
CREATE INDEX idx_applications_opportunity ON applications(opportunity_id,submitted_at);
CREATE INDEX idx_applications_status ON applications(opportunity_id,status);
CREATE INDEX idx_applications_email ON applications(email);
CREATE INDEX idx_applications_retention ON applications(deletion_pending,status,retention_until);
CREATE TABLE application_files (
 id TEXT PRIMARY KEY, application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE, file_type TEXT NOT NULL DEFAULT 'resume',
 original_filename TEXT NOT NULL, storage_key TEXT NOT NULL UNIQUE, mime_type TEXT NOT NULL, file_size INTEGER NOT NULL, checksum_sha256 TEXT NOT NULL,
 scan_status TEXT NOT NULL DEFAULT 'pending' CHECK(scan_status IN('pending','clean','infected','failed')), scan_attempts INTEGER NOT NULL DEFAULT 0,
 next_scan_at TEXT NOT NULL, scan_lease_until TEXT, scanned_at TEXT, uploaded_at TEXT NOT NULL
);
CREATE INDEX idx_application_files ON application_files(application_id);
CREATE TABLE application_notes (
 id TEXT PRIMARY KEY, application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE, author_id TEXT NOT NULL, note TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX idx_application_notes ON application_notes(application_id);
CREATE TABLE application_status_history (
 id TEXT PRIMARY KEY, application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE, previous_status TEXT, new_status TEXT NOT NULL,
 changed_by TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', changed_at TEXT NOT NULL
);
CREATE INDEX idx_application_history ON application_status_history(application_id,changed_at);
CREATE TABLE hr_settings(id INTEGER PRIMARY KEY CHECK(id=1),content_json TEXT NOT NULL,mutation_token TEXT NOT NULL DEFAULT '',revision INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL,updated_by TEXT NOT NULL);
INSERT INTO hr_settings(id,content_json,updated_at,updated_by) VALUES(1,'{"privacy_policy_version":"2026-12-11-v1","privacy_notice_ar":"تُستخدم بيانات طلبك وسيرتك الذاتية لتقييم ترشحك لدى إذاعة الريان فقط. تُحفظ المستندات بصورة خاصة ولا يطّلع عليها إلا فريق التوظيف المخوّل. تُحذف الطلبات غير الناجحة بعد فترة الاحتفاظ المحددة. يمكنك التواصل عبر inquiries@rayanfm.net لطلب الوصول إلى بياناتك أو حذفها.","privacy_notice_en":"Your application and CV are used only to assess your candidacy at Rayan FM. Documents are stored privately and accessed only by authorized recruitment staff. Unsuccessful applications are deleted after the stated retention period. Contact inquiries@rayanfm.net to request access to or deletion of your data.","retention_months":12,"accepting_applications":false,"hr_notification_email":"rayanfm90.2@gmail.com"}',CURRENT_TIMESTAMP,'system');
CREATE TABLE hr_audit(id TEXT PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,entity_type TEXT NOT NULL,entity_id TEXT NOT NULL,at TEXT NOT NULL);
CREATE INDEX idx_hr_audit ON hr_audit(entity_type,entity_id,at);
CREATE TABLE hr_outbox(id TEXT PRIMARY KEY,dedupe_key TEXT NOT NULL UNIQUE,application_id TEXT REFERENCES applications(id) ON DELETE CASCADE,event TEXT NOT NULL,recipient TEXT NOT NULL,locale TEXT NOT NULL,content_json TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','sending','sent','failed')),attempts INTEGER NOT NULL DEFAULT 0,next_attempt_at TEXT NOT NULL,lease_until TEXT,last_error TEXT,created_at TEXT NOT NULL,sent_at TEXT);
CREATE INDEX idx_hr_outbox ON hr_outbox(status,next_attempt_at);
CREATE TABLE hr_submission_rates(bucket TEXT NOT NULL,key_hash TEXT NOT NULL,window_start INTEGER NOT NULL,count INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(bucket,key_hash,window_start));
CREATE TABLE hr_deletion_jobs(id TEXT PRIMARY KEY,application_id TEXT NOT NULL UNIQUE REFERENCES applications(id) ON DELETE CASCADE,requested_by TEXT NOT NULL,reason TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,next_attempt_at TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE hr_memberships(email TEXT PRIMARY KEY,role TEXT NOT NULL CHECK(role IN('hr_manager','hr_reviewer')),mutation_token TEXT NOT NULL DEFAULT '',active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)),revision INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL,updated_by TEXT NOT NULL);
CREATE TABLE hr_upload_intents(storage_key TEXT PRIMARY KEY,created_at TEXT NOT NULL,next_attempt_at TEXT NOT NULL);

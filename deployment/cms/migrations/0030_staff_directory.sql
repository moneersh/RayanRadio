-- Staff information stays separate from access assignments and public biographies.
CREATE TABLE newsroom_staff_profiles (
 email TEXT PRIMARY KEY CHECK(length(email) BETWEEN 3 AND 254),
 first_name TEXT NOT NULL CHECK(length(first_name) BETWEEN 1 AND 120),
 last_name TEXT NOT NULL CHECK(length(last_name) BETWEEN 1 AND 120),
 phone TEXT NOT NULL DEFAULT '' CHECK(length(phone)<=80),
 social_links_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(social_links_json) AND json_type(social_links_json)='object'),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 source TEXT NOT NULL CHECK(source IN ('owner','form')),
 source_submission_id TEXT,
 created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,updated_by TEXT NOT NULL,mutation_token TEXT NOT NULL
);
CREATE TABLE newsroom_staff_intake (
 submission_id TEXT PRIMARY KEY CHECK(length(submission_id) BETWEEN 1 AND 128),
 form_id TEXT NOT NULL CHECK(length(form_id) BETWEEN 1 AND 128),
 fingerprint TEXT NOT NULL,
 submitted_at INTEGER NOT NULL,
 email TEXT NOT NULL CHECK(length(email) BETWEEN 3 AND 254),
 first_name TEXT NOT NULL CHECK(length(first_name) BETWEEN 1 AND 120),
 last_name TEXT NOT NULL CHECK(length(last_name) BETWEEN 1 AND 120),
 phone TEXT NOT NULL CHECK(length(phone) BETWEEN 1 AND 80),
 social_links_json TEXT NOT NULL CHECK(json_valid(social_links_json) AND json_type(social_links_json)='object'),
 consent INTEGER NOT NULL CHECK(consent=1),
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','accepted','dismissed')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 reviewed_at INTEGER,reviewed_by TEXT,
 created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,mutation_token TEXT NOT NULL
);
CREATE INDEX newsroom_staff_intake_state ON newsroom_staff_intake(state,created_at,submission_id);
CREATE TABLE newsroom_staff_jobs (
 id TEXT PRIMARY KEY,
 kind TEXT NOT NULL CHECK(kind IN ('contact','staff_submission_received','staff_submission_owner')),
 entity_id TEXT NOT NULL,email TEXT NOT NULL,
 profile_revision INTEGER,
 payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
 dedupe_key TEXT NOT NULL UNIQUE,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','completed','failed','ambiguous','superseded')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0),
 next_attempt_at INTEGER NOT NULL DEFAULT 0,lease_token TEXT,lease_until INTEGER,last_error TEXT,
 created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,completed_at INTEGER,mutation_token TEXT NOT NULL,
 CHECK(kind!='contact' OR profile_revision>0)
);
CREATE INDEX newsroom_staff_jobs_due ON newsroom_staff_jobs(status,next_attempt_at,created_at,id);
CREATE INDEX newsroom_staff_jobs_profile ON newsroom_staff_jobs(email,kind,profile_revision,created_at);

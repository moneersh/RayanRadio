#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { error as printError } from 'node:console';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { URL, fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../', import.meta.url));
const execute = promisify(execFile);
export const CMS_RELEASE = Object.freeze({
  accountId: '935ae780b38a3e9c6483c67a47bd08da', worker: 'rayan-fm-cms', binding: 'CMS_DB',
  databaseName: 'rayan-fm-cms', databaseId: 'c557e6d2-021b-4e74-8e2b-5a3b87411e3c',
});
export const PUBLISHING_COLUMNS = Object.freeze({
  cms_publishing_posts: ['id', 'revision', 'title', 'slug', 'summary', 'body', 'image_url', 'author', 'facebook_caption', 'instagram_caption', 'channels_json', 'state', 'scheduled_at', 'remove_at', 'deleted_at', 'source_language', 'translation_language', 'translated_title', 'translated_summary', 'translated_body', 'translated_author', 'translation_status', 'translation_source_hash', 'approved_revision', 'approved_at', 'approved_by', 'created_at', 'updated_at', 'updated_by', 'mutation_token'],
  cms_publishing_deliveries: ['id', 'post_id', 'channel', 'status', 'attempts', 'next_attempt_at', 'lease_token', 'lease_until', 'external_id', 'public_url', 'container_id', 'error_code', 'published_at', 'created_at', 'updated_at', 'mutation_token'],
  cms_publishing_audit: ['id', 'post_id', 'delivery_id', 'revision', 'actor', 'action', 'code', 'at'],
  cms_publishing_removals: ['delivery_id', 'due_at', 'status', 'attempts', 'next_attempt_at', 'lease_token', 'lease_until', 'error_code', 'removed_at', 'created_at', 'updated_at', 'mutation_token'],
  cms_publishing_delivery_history: ['id', 'post_id', 'revision', 'actor', 'archived_at', 'snapshot_json'],
  cms_publishing_discovery: ['language', 'notified_hash', 'lease_token', 'lease_until', 'attempts', 'next_attempt_at', 'last_notified_at', 'last_error'],
  cms_content_discovery: ['language', 'notified_hash', 'lease_token', 'lease_until', 'attempts', 'next_attempt_at', 'last_notified_at', 'last_error'],
});
export const PROGRAM_COLUMNS = Object.freeze({
  cms_programs: ['id', 'slug', 'content_json', 'active', 'deleted', 'sort_order', 'revision', 'created_at', 'updated_at', 'updated_by'],
  cms_programs_page: ['id', 'content_json', 'revision', 'updated_at', 'updated_by'],
  cms_programs_audit: ['id', 'program_id', 'actor', 'action', 'revision', 'at'],
});
export const RADIO_COLUMNS = Object.freeze({
  cms_radio_audience: ['id', 'revision', 'snapshot_json', 'updated_at'],
});
export const FACEBOOK_COLUMNS = Object.freeze({
  cms_facebook_oauth_states: ['state_hash', 'owner_sub', 'browser_hash', 'config_hash', 'connection_revision', 'expires_at', 'created_at'],
  cms_facebook_oauth_connections: ['id', 'disabled', 'page_id', 'page_name', 'profile_id', 'app_id', 'scopes_json', 'page_token_encrypted', 'token_expires_at', 'data_access_expires_at', 'connected_at', 'revision', 'updated_at', 'updated_by'],
  cms_facebook_financial_settings: ['id', 'visibility', 'updated_at', 'updated_by'],
});
// Exact additive SQL reviewed for the Facebook release, not a general migration bypass.
export const REVIEWED_CMS_MIGRATIONS = Object.freeze({
  '0032_facebook_oauth.sql': 'f7fcfeaeeabea20c3d0ed57d80e15062dd7688cfa16e624f84650fee41f0bdc8',
  '0033_facebook_financial_access.sql': 'd7aa2e474f15f063f1c0ccb7a51a3852cc53f76d5cbd310e089f13e81bab525c',
});
export const NEWSROOM_COLUMNS = Object.freeze({
  newsroom_staff_profiles: ['email', 'first_name', 'last_name', 'phone', 'social_links_json', 'revision', 'source', 'source_submission_id', 'created_at', 'updated_at', 'updated_by', 'mutation_token'],
  newsroom_staff_intake: ['submission_id', 'form_id', 'fingerprint', 'submitted_at', 'email', 'first_name', 'last_name', 'phone', 'social_links_json', 'consent', 'state', 'revision', 'reviewed_at', 'reviewed_by', 'created_at', 'updated_at', 'mutation_token'],
  newsroom_staff_jobs: ['id', 'kind', 'entity_id', 'email', 'profile_revision', 'payload_json', 'dedupe_key', 'status', 'attempts', 'next_attempt_at', 'lease_token', 'lease_until', 'last_error', 'created_at', 'updated_at', 'completed_at', 'mutation_token'],
  newsroom_roles: ['id','name_ar','name_en','profile','permissions_json','active','built_in','revision','updated_at','updated_by','mutation_token','deleted_at'],
  newsroom_memberships: ['email', 'display_name', 'role', 'active', 'category_ids_json', 'can_publish', 'can_publish_announcements', 'can_publish_breaking_news', 'revision', 'updated_at', 'updated_by', 'mutation_token'],
  newsroom_categories: ['id', 'name_ar', 'name_en', 'owner_approval', 'active', 'revision', 'updated_at', 'updated_by', 'mutation_token'],
  newsroom_settings: ['id', 'expires_at', 'announcement_ar', 'announcement_en', 'announcement_enabled', 'live_now', 'revision', 'updated_at', 'updated_by', 'mutation_token'],
  newsroom_audit: ['id', 'actor', 'action', 'entity_type', 'entity_id', 'revision', 'at'],
  newsroom_notifications: ['id', 'dedupe_key', 'post_id', 'recipient', 'event', 'payload_json', 'locale', 'status', 'attempts', 'next_attempt_at', 'lease_until', 'lease_token', 'created_at', 'updated_at', 'last_error', 'provider_id'],
  newsroom_post_workflow: ['publication_requested_by', 'post_id', 'category_id', 'author_email', 'reviewer_email', 'owner_required', 'owner_approved_revision', 'breaking_direct_revision', 'breaking_direct_by', 'edit_requested_by', 'edit_approved_by', 'edit_approved_revision', 'last_feedback', 'mutation_token'],
  newsroom_editorial_events: ['id', 'post_id', 'revision', 'actor', 'action', 'feedback', 'summary_json', 'at', 'mutation_token'],
  newsroom_announcements: ['kind','stream_url','id', 'author_email', 'name', 'source_text', 'source_language', 'translation_status', 'announcement_ar', 'announcement_en', 'announcement_enabled', 'live_now', 'state', 'revision', 'live_revision', 'feedback', 'created_at', 'updated_at', 'submitted_at', 'published_at', 'published_by', 'mutation_token', 'deleted_at', 'unpublished_at', 'duration_minutes', 'expires_at'],
});
export const HR_COLUMNS = Object.freeze({
  opportunities: ['id', 'slug', 'title', 'title_ar', 'description', 'description_ar', 'department', 'opportunity_type', 'employment_type', 'work_arrangement', 'location', 'location_ar', 'responsibilities', 'responsibilities_ar', 'qualifications', 'qualifications_ar', 'vacancies', 'cover_letter_required', 'language', 'status', 'application_deadline', 'published_at', 'mutation_token', 'revision', 'created_by', 'updated_by', 'created_at', 'updated_at'],
  applications: ['id', 'opportunity_id', 'application_reference', 'submission_key', 'submission_fingerprint', 'first_name', 'last_name', 'email', 'phone', 'cover_letter', 'status', 'assigned_to', 'rating', 'source', 'locale', 'privacy_consent', 'privacy_policy_version', 'consent_at', 'retention_until', 'mutation_token', 'interview_at', 'interview_details', 'offer_details', 'revision', 'submitted_at', 'updated_at', 'updated_by', 'deletion_pending'],
  application_files: ['id', 'application_id', 'file_type', 'original_filename', 'storage_key', 'mime_type', 'file_size', 'checksum_sha256', 'scan_status', 'scan_attempts', 'next_scan_at', 'scan_lease_until', 'scanned_at', 'uploaded_at'],
  application_notes: ['id', 'application_id', 'author_id', 'note', 'created_at', 'updated_at'],
  application_status_history: ['id', 'application_id', 'previous_status', 'new_status', 'changed_by', 'reason', 'changed_at'],
  hr_settings: ['id', 'content_json', 'mutation_token', 'revision', 'updated_at', 'updated_by'],
  hr_audit: ['id', 'actor', 'action', 'entity_type', 'entity_id', 'at'],
  hr_outbox: ['id', 'dedupe_key', 'application_id', 'event', 'recipient', 'locale', 'content_json', 'status', 'attempts', 'next_attempt_at', 'lease_until', 'last_error', 'created_at', 'sent_at'],
  hr_submission_rates: ['bucket', 'key_hash', 'window_start', 'count'],
  hr_deletion_jobs: ['id', 'application_id', 'requested_by', 'reason', 'attempts', 'next_attempt_at', 'created_at'],
  hr_memberships: ['email', 'role', 'active', 'mutation_token', 'revision', 'updated_at', 'updated_by'],
  hr_upload_intents: ['storage_key', 'created_at', 'next_attempt_at'],
});

/** Checked-in CMS configuration only; private variables and article data are never read. */
export function loadCmsRelease({ rootDir = root, env = process.env } = {}) {
  const configPath = path.join(rootDir, 'deployment/cms/wrangler.jsonc');
  let config, migrations;
  try {
    const parsed = ts.parseConfigFileTextToJson(configPath, readFileSync(configPath, 'utf8'));
    if (parsed.error || !parsed.config || typeof parsed.config !== 'object' || Array.isArray(parsed.config)) throw new Error();
    config = parsed.config;
    migrations = readdirSync(path.join(rootDir, 'deployment/cms/migrations')).filter(name => name.endsWith('.sql')).sort();
  } catch { throw new Error('CMS release configuration or migration files could not be read.'); }
  const database = config.d1_databases?.[0];
  if (env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_ACCOUNT_ID !== CMS_RELEASE.accountId
    || config.account_id !== CMS_RELEASE.accountId || config.name !== CMS_RELEASE.worker
    || path.resolve(path.dirname(configPath), config.main || '') !== path.join(rootDir, 'server/cms/worker.mjs')
    || config.d1_databases?.length !== 1 || database?.binding !== CMS_RELEASE.binding
    || database.database_name !== CMS_RELEASE.databaseName || database.database_id !== CMS_RELEASE.databaseId
    || path.resolve(path.dirname(configPath), database.migrations_dir || '') !== path.join(rootDir, 'deployment/cms/migrations')) {
    throw new Error('CMS release identity does not match the reviewed station account, Worker, and database.');
  }
  if (!['0013_publishing.sql', '0014_publication_expiry.sql', '0015_publication_archive.sql', '0016_publication_translations.sql', '0017_publication_discovery.sql'].every(name => migrations.includes(name)) || migrations.some(name => !/^\d{4}_[a-z0-9_]+\.sql$/.test(name))) {
    throw new Error('CMS release requires valid local publishing, expiry, archive, translation and discovery migrations.');
  }
  if (!migrations.includes('0018_station_programs.sql')) throw new Error('CMS release requires the local station programs migration.');
  if (!migrations.includes('0019_hr.sql')) throw new Error('CMS release requires the local HR recruitment migration.');
  if (!migrations.includes('0020_content_discovery.sql')) throw new Error('CMS release requires the local content discovery migration.');
  if (!migrations.includes('0021_staff_profile_slugs.sql')) throw new Error('CMS release requires the local employee profile URL migration.');
  if (!migrations.includes('0022_chairman_publication_history.sql')) throw new Error('CMS release requires the local chairman publication-history migration.');
  if (!migrations.includes('0023_radio_audience.sql')) throw new Error('CMS release requires the local radio audience-estimate migration.');
  if (!migrations.includes('0024_newsroom.sql')) throw new Error('CMS release requires the local Newsroom access and workflow migration.');
  if (!migrations.includes('0025_newsroom_announcements.sql')) throw new Error('CMS release requires the local announcement workflow and publishing-permissions migration.');
  if (!migrations.includes('0027_newsroom_member_names.sql')) throw new Error('CMS release requires the local staff reviewer names migration.');
  if (!migrations.includes('0026_announcement_lifecycle.sql')) throw new Error('CMS release requires the local named announcement, translation and lifecycle migration.');
  if (!migrations.includes('0028_breaking_news_expiry.sql')) throw new Error('CMS release requires the local Breaking News duration and expiry migration.');
  if (!migrations.includes('0029_newsroom_role_catalog.sql')) throw new Error('CMS release requires the local Newsroom role catalog migration.');
  if (!migrations.includes('0030_staff_directory.sql')) throw new Error('CMS release requires the local staff directory migration.');
  if (!migrations.includes('0031_broadcaster_analytics.sql')) throw new Error('CMS release requires the local Broadcaster analytics permissions migration.');
  if (!migrations.includes('0032_facebook_oauth.sql') || !migrations.includes('0033_facebook_financial_access.sql')) {
    throw new Error('CMS release requires the local Facebook connection and financial-access migrations.');
  }
  const emailBindings = Array.isArray(config.services) ? config.services.filter(service => service?.binding === 'NEWSROOM_EMAIL') : [];
  if (emailBindings.length !== 1 || emailBindings[0].service !== 'rayan-fm-contact-api'
    || emailBindings[0].entrypoint !== 'NewsroomEmailService' || emailBindings[0].environment !== undefined) {
    throw new Error('CMS release Newsroom email binding identity does not match the reviewed private contact service entrypoint.');
  }
  const staffBindings = Array.isArray(config.services) ? config.services.filter(service => service?.binding === 'STAFF_DIRECTORY') : [];
  if (staffBindings.length !== 1 || staffBindings[0].service !== 'rayan-fm-contact-api'
    || staffBindings[0].entrypoint !== 'StaffDirectoryService' || staffBindings[0].environment !== undefined) {
    throw new Error('CMS release staff directory binding identity does not match the reviewed private contact service entrypoint.');
  }
  return { ...CMS_RELEASE, configPath, migrations };
}

async function command(file, args, rootDir, env) {
  const result = await execute(file, args, {
    cwd: rootDir, timeout: 300000, maxBuffer: 2 * 1024 * 1024,
    env: { ...env, CI: 'true', WRANGLER_SEND_METRICS: 'false' },
  });
  return result.stdout;
}

function parse(output) {
  try { return JSON.parse(output); } catch { throw new Error('CMS inspection returned invalid JSON; deployment is blocked.'); }
}

/** Inspect only the fixed database identity and migration history before any writes. */
async function inspectCmsRelease({ rootDir = root, env = process.env,
  run = args => command(process.execPath, [path.join(rootDir, 'node_modules/wrangler/bin/wrangler.js'), ...args], rootDir, env),
} = {}) {
  const service = loadCmsRelease({ rootDir, env });
  const inspect = async args => {
    let output;
    try { output = await run([...args, '--config', service.configPath]); }
    catch { throw new Error('CMS remote inspection failed; check Cloudflare access and database configuration. No deployment was attempted.'); }
    return parse(output);
  };
  const info = await inspect(['d1', 'info', service.binding, '--json']);
  if (info?.uuid !== service.databaseId || info?.name !== service.databaseName) {
    throw new Error('Remote CMS database identity does not match the reviewed configuration.');
  }
  const query = async sql => {
    const data = await inspect(['d1', 'execute', service.binding, '--remote', '--command', sql, '--json']);
    if (!Array.isArray(data) || data.length !== 1 || data[0].success !== true || !Array.isArray(data[0].results)) {
      throw new Error('CMS schema inspection could not be verified; deployment is blocked.');
    }
    return data[0].results;
  };
  const historyExists = await query("SELECT name FROM sqlite_master WHERE type='table' AND name='d1_migrations'");
  const applied = historyExists.length ? await query('SELECT name FROM d1_migrations ORDER BY id') : [];
  if (applied.some(row => typeof row.name !== 'string' || !service.migrations.includes(row.name))) {
    throw new Error('Remote CMS migrations are not represented by this checkout. Update the source before deployment.');
  }
  const pending = service.migrations.filter(name => !applied.some(row => row.name === name));
  return { service, pending, query };
}

async function verifyCmsSchema({ service, pending, query }) {
  if (pending.length) {
    throw new Error(`Pending CMS migrations: ${pending.join(', ')}. Apply the reviewed remote migrations before deployment.`);
  }
  for (const [table, required] of Object.entries(PUBLISHING_COLUMNS)) {
    const columns = await query(`PRAGMA table_info(${table})`);
    if (required.some(name => !columns.some(column => column.name === name))) {
      throw new Error(`CMS publishing schema is incomplete: ${table}. Verify the migration before deployment.`);
    }
  }
  for (const [table, required] of Object.entries(PROGRAM_COLUMNS)) {
    const columns = await query(`PRAGMA table_info(${table})`);
    if (required.some(name => !columns.some(column => column.name === name))) {
      throw new Error(`CMS program schema is incomplete: ${table}. Verify the migration before deployment.`);
    }
  }
  for (const [table, required] of Object.entries(HR_COLUMNS)) {
    const columns = await query(`PRAGMA table_info(${table})`);
    if (required.some(name => !columns.some(column => column.name === name))) {
      throw new Error(`CMS recruitment schema is incomplete: ${table}. Verify the migration before deployment.`);
    }
  }
  for (const [table, required] of Object.entries(RADIO_COLUMNS)) {
    const columns = await query(`PRAGMA table_info(${table})`);
    if (required.some(name => !columns.some(column => column.name === name))) {
      throw new Error(`CMS radio audience schema is incomplete: ${table}. Verify the migration before deployment.`);
    }
  }
  for (const [table, required] of Object.entries(NEWSROOM_COLUMNS)) {
    const columns = await query(`PRAGMA table_info(${table})`);
    if (required.some(name => !columns.some(column => column.name === name))) {
      throw new Error(`CMS Newsroom schema is incomplete: ${table}. Verify the migration before deployment.`);
    }
  }
  for (const [table, required] of Object.entries(FACEBOOK_COLUMNS)) {
    const columns = await query(`PRAGMA table_info(${table})`);
    if (required.some(name => !columns.some(column => column.name === name))) {
      throw new Error(`CMS Facebook schema is incomplete: ${table}. Verify the migration before deployment.`);
    }
  }
  return { worker: service.worker, accountId: service.accountId, databaseId: service.databaseId, migrationCount: service.migrations.length, schemaReady: true };
}

/** Read-only preflight: never applies migrations, reads secrets, or resets storage. */
export async function verifyCmsRelease(options = {}) {
  return verifyCmsSchema(await inspectCmsRelease(options));
}

function verifyReviewedMigrations(service, pending, rootDir) {
  if (pending.some(name => !Object.hasOwn(REVIEWED_CMS_MIGRATIONS, name))) {
    throw new Error(`Pending CMS migrations: ${pending.join(', ')}. Automatic release applies only the reviewed Facebook migrations; review and apply other migrations separately.`);
  }
  for (const [name, digest] of Object.entries(REVIEWED_CMS_MIGRATIONS)) {
    let actual;
    try { actual = createHash('sha256').update(readFileSync(path.join(rootDir, 'deployment/cms/migrations', name))).digest('hex'); }
    catch { throw new Error('Reviewed CMS migration content could not be verified. No migration or deployment was attempted.'); }
    if (!service.migrations.includes(name) || actual !== digest) {
      throw new Error('Reviewed CMS migration content changed. Review the SQL before authorizing a release; no migration or deployment was attempted.');
    }
  }
}

/** Build, verify fixed resources, optionally apply exact reviewed SQL, then deploy. */
export async function releaseCms({ rootDir = root, env = process.env,
  run = args => command(process.execPath, [path.join(rootDir, 'node_modules/wrangler/bin/wrangler.js'), ...args], rootDir, env),
  build = () => command('npm', ['run', 'cms:build'], rootDir, env), log = value => process.stdout.write(`${value}\n`),
  applyReviewedMigrations = false,
} = {}) {
  if (typeof applyReviewedMigrations !== 'boolean') throw new Error('The reviewed CMS migration choice must be true or false.');
  const service = loadCmsRelease({ rootDir, env });
  log('Building CMS assets before release checks.');
  try { await build(); } catch { throw new Error('CMS assets could not be built. No deployment was attempted.'); }
  let inspection = await inspectCmsRelease({ rootDir, env, run });
  let migrationsApplied = false;
  if (applyReviewedMigrations && inspection.pending.length) {
    verifyReviewedMigrations(service, inspection.pending, rootDir);
    log(`Applying reviewed CMS migrations: ${inspection.pending.join(', ')}.`);
    try { await run(['d1', 'migrations', 'apply', service.binding, '--remote', '--config', service.configPath]); }
    catch { throw new Error('Reviewed CMS migration application failed. Inspect migration history before retrying; no Worker was deployed.'); }
    migrationsApplied = true;
    inspection = await inspectCmsRelease({ rootDir, env, run });
  }
  const verified = await verifyCmsSchema(inspection);
  log(`Verified CMS database, ${verified.migrationCount} migrations, and publishing, program, recruitment, radio, Newsroom and Facebook schemas.`);
  try { await run(['deploy', '--config', service.configPath]); }
  catch { throw new Error(migrationsApplied
    ? 'CMS deployment failed after reviewed migrations. Inspect deployment and migration history before retrying; no reset was performed.'
    : 'CMS deployment failed. Inspect the CMS deployment status before retrying; no migration or reset was performed.'); }
  log('Deployed the existing Rayan FM CMS Worker.');
  return verified;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  Promise.resolve().then(() => {
    const args = process.argv.slice(2);
    if (args.length > 1 || args.length === 1 && args[0] !== '--apply-reviewed-migrations') {
      throw new Error('The CMS release command accepts only --apply-reviewed-migrations.');
    }
    return releaseCms({ applyReviewedMigrations: args.length === 1 });
  }).catch(error => { printError(error.message); process.exitCode = 1; });
}

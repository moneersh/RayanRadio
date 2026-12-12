import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { HrStore } from '../../../server/cms/hr/store.mjs';
import { processHrJobs } from '../../../server/cms/hr/jobs.mjs';

const admin = { email: 'rayanfm90.2@gmail.com', hrRole: 'super_admin', permissions: new Set() };
function d1(sqlite) {
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    async first() { return sqlite.prepare(sql).get(...args) || null; },
    async all() { return { results: sqlite.prepare(sql).all(...args) }; },
    async run() { return sqlite.prepare(sql).run(...args); },
  });
  return { prepare: sql => statement(sql), async batch(statements) {
    sqlite.exec('BEGIN');
    try { const result = []; for (const item of statements) result.push(await item.all()); sqlite.exec('COMMIT'); return result; }
    catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  } };
}
async function fixture(t) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON');
  sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0019_hr.sql', import.meta.url), 'utf8'));
  t.after(() => sqlite.close());
  let now = Date.UTC(2026, 11, 12, 12);
  const store = new HrStore(d1(sqlite), { now: () => now });
  const position = await store.createOpportunity({ slug: 'contact-job', title: 'Radio presenter', description: '<p>Join the station.</p>', title_ar: 'مقدم برامج', description_ar: '<p>انضم إلى الإذاعة.</p>', language: 'en' }, admin.email);
  await store.commandOpportunity(position.id, 'publish', { revision: position.revision }, admin.email);
  const settings = await store.settings();
  async function accept() {
    return store.saveApplication({ id: crypto.randomUUID(), opportunity_id: position.id, opportunity: position, application_reference: 'RFM-TEST-' + crypto.randomUUID(), submission_key: crypto.randomUUID(), submission_fingerprint: 'fingerprint', first_name: 'Test', last_name: 'Applicant', email: 'candidate@example.com', phone: '+1 555 010 0199', cover_letter: 'Confidential cover letter', locale: 'en', privacy_policy_version: settings.privacy_policy_version }, { id: crypto.randomUUID(), name: 'Private CV.pdf', storage_key: crypto.randomUUID(), mime: 'application/pdf', size: 100, checksum: 'a'.repeat(64) }, settings);
  }
  return { sqlite, store, accept, advance: () => { now += 3600000; } };
}

test('accepted applications durably queue independent minimal contact sync and preserve email delivery during Contacts failures', async t => {
  const f = await fixture(t), app = await f.accept(), mail = [], contacts = [];
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM hr_outbox').get().n, 3);
  const env = {
    HR_EMAIL: { async fetch(request) { mail.push(await request.json()); return Response.json({ success: true }); } },
    HR_CONTACTS: { async fetch(request) { contacts.push(await request.json()); return Response.json({ error: 'hr_contacts_unavailable' }, { status: 503, headers: { 'X-HR-Error-Code': 'google_authorization_required' } }); } },
  };
  const first = await processHrJobs(f.store, env);
  assert.equal(first.sent, 2);
  assert.equal(first.contacts, 0);
  assert.equal(mail.length, 2);
  assert.equal(contacts.length, 1);
  assert.deepEqual(Object.keys(contacts[0]).sort(), ['sync_id', 'first_name', 'last_name', 'email', 'phone'].sort());
  assert.doesNotMatch(JSON.stringify(contacts[0]), /Confidential|Private CV|reference|rating|review|attachment/i);
  assert.equal(f.sqlite.prepare("SELECT last_error FROM hr_outbox WHERE event='applicant_contact'").get().last_error, 'google_authorization_required');
  const queued = f.sqlite.prepare("SELECT id FROM hr_outbox WHERE event='applicant_contact'").get().id;
  f.advance();
  env.HR_CONTACTS.fetch = async request => { const value = await request.json(); assert.equal(value.sync_id, queued); return Response.json({ success: true }); };
  const second = await processHrJobs(f.store, env);
  assert.equal(second.sent, 0, 'Confirmed mail is never sent again when contact sync retries');
  assert.equal(second.contacts, 1);
  assert.equal((await f.store.deliveryStatus(app.id, admin)).filter(row => row.status === 'sent').length, 3);
});

test('provider diagnostics stay allowlisted and deleted applications do not receive contact sync', async t => {
  const f = await fixture(t), app = await f.accept();
  const env = { HR_CONTACTS: { fetch: async () => Response.json({}, { status: 503, headers: { 'X-HR-Error-Code': 'private-candidate@example.com' } }) } };
  await processHrJobs(f.store, env);
  assert.equal(f.sqlite.prepare("SELECT last_error FROM hr_outbox WHERE event='applicant_contact'").get().last_error, 'delivery_unavailable');
  f.sqlite.prepare('UPDATE applications SET deletion_pending=1 WHERE id=?').run(app.id);
  f.advance();
  env.HR_CONTACTS.fetch = async () => { assert.fail('Deleted applicants must not be synchronized'); };
  await processHrJobs(f.store, env);
});

test('only Super Admin can retry known-unsent deliveries with their original dedupe IDs', async t => {
  const f = await fixture(t), app = await f.accept();
  const original = f.sqlite.prepare("SELECT id,dedupe_key FROM hr_outbox WHERE event='application_received'").get();
  f.sqlite.prepare("UPDATE hr_outbox SET status='failed',last_error='google_authorization_required' WHERE id=?").run(original.id);
  await assert.rejects(f.store.retryDelivery(app.id, 'application_received', { ...admin, hrRole: 'hr_manager' }), { code: 'hr_forbidden' });
  const result = await f.store.retryDelivery(app.id, 'application_received', admin);
  assert.equal(result.find(row => row.event === 'application_received').status, 'pending');
  assert.deepEqual(f.sqlite.prepare('SELECT id,dedupe_key FROM hr_outbox WHERE id=?').get(original.id), original);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM hr_audit WHERE action='delivery_retry'").get().n, 1);
  for (const [status, code] of [['sent', null], ['sending', null], ['failed', 'hr_notification_ambiguous'], ['failed', 'hr_contacts_ambiguous']]) {
    f.sqlite.prepare('UPDATE hr_outbox SET status=?,last_error=? WHERE id=?').run(status, code, original.id);
    await assert.rejects(f.store.retryDelivery(app.id, 'application_received', admin), { code: 'hr_delivery_retry_unsafe' });
  }
  await f.store.outbox(app.id, 'application_assigned', admin.email, 'en', { reference: 'RFM-TEST' }).run();
  const detail = await f.store.applicationDetails(app.id, admin);
  assert.equal(detail.delivery.length, 3);
  assert.equal(detail.delivery.some(row => row.event === 'application_assigned'), false);
  assert.deepEqual(Object.keys(detail.delivery[0]).sort(), ['event', 'status', 'attempts', 'last_error', 'sent_at'].sort());
});

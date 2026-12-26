import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createStaffDirectoryHandler } from '../../../server/contact/staff-directory.mjs';
import { emptyStaffProfileSocialLinks } from '../../../shared/newsroom-staff.mjs';

function fixture(t, overrides = {}, options = {}) {
  const sqlite = new DatabaseSync(':memory:');
  for (const name of ['0004_hr_notification_receipts.sql','0005_hr_contact_sync.sql','0006_staff_directory.sql']) sqlite.exec(readFileSync(new URL('../../../deployment/cloudflare/migrations/' + name, import.meta.url), 'utf8'));
  t.after(() => sqlite.close());
  let stamp = Date.parse('2026-12-25T12:00:00Z');
  const statement = (sql, args = []) => ({ bind: (...values) => statement(sql, values),
    async run() { options.beforeQuery?.(sql, args); return sqlite.prepare(sql).run(...args); },
    async first() { options.beforeQuery?.(sql, args); return sqlite.prepare(sql).get(...args) || null; } });
  const env = { CONTACT_DB: { prepare: sql => statement(sql) } };
  const calls = [];
  const google = {
    async ensureStaffGroup(known) { calls.push({ kind: 'group', known }); return overrides.group ? overrides.group(known) : { resourceName: 'contactGroups/staff' }; },
    async resolveStaffContact(input, known) { calls.push({ kind: 'resolve', input, known }); return overrides.resolve ? overrides.resolve(input, known) : { resourceName: known || 'people/staff' }; },
    async labelStaffContact(person, group) { calls.push({ kind: 'label', person, group }); return overrides.label ? overrides.label(person, group) : { resourceName: person }; },
  };
  const input = { syncId: crypto.randomUUID(), profileRevision: 1, firstName: 'PrivateFirst', lastName: 'PrivateLast', email: 'staff-private@example.test', phone: '+1 555 010 0199', socialLinks: emptyStaffProfileSocialLinks() };
  const mailer = { async sendRecruitment(value) { calls.push({ kind: 'mail', value }); return overrides.mail ? overrides.mail(value) : { id: 'sent-message' }; } };
  const handle = createStaffDirectoryHandler({ now: () => stamp, timeoutMs: options.timeoutMs || 500, googleFactory: () => google, mailerFactory: () => mailer });
  const request = (body, { path = '/contact', method = 'POST', headers = {} } = {}) => handle(new Request('https://staff-directory.internal' + path, {
    method, headers: { 'Content-Type': 'application/json', ...headers }, ...(method === 'GET' ? {} : { body }),
  }), env);
  const call = (value = input, options) => request(JSON.stringify(value), options);
  const email = (kind = 'staff_submission_received', extra = {}) => {
    const { syncId, profileRevision, ...profile } = input; void syncId; void profileRevision;
    return { ...profile, notificationId: crypto.randomUUID(), kind, to: kind === 'staff_submission_owner' ? 'rayanfm90.2@gmail.com' : input.email,
      submissionId: 'form-response-reference', submittedAt: new Date(stamp).toISOString(), locale: 'en', ...extra };
  };
  return { sqlite, env, input, calls, call, request, email, advance: amount => { stamp += amount; } };
}

test('private Staff service validates contact fields, versions, URLs, methods and bounded bodies before provider use', async t => {
  const f = fixture(t);
  for (const input of [
    { ...f.input, role: 'owner' }, { ...f.input, firstName: '' }, { ...f.input, lastName: 'bad\nname' },
    { ...f.input, email: 'email@example.test\r\nBcc:somebody@example.test' }, { ...f.input, syncId: '-'.repeat(36) },
    { ...f.input, profileRevision: 0 }, { ...f.input, profileRevision: 1.5 }, { ...f.input, phone: 'abc\0phone' },
    { ...f.input, socialLinks: { instagram: 'javascript:alert(1)' } }, { ...f.input, socialLinks: { private: 'https://example.test/' } },
  ]) assert.equal((await f.call(input)).status, 400);
  for (const options of [{ path: '/' }, { path: '/contact?email=other' }, { method: 'GET' }, { headers: { 'Content-Encoding': 'gzip' } }, { headers: { 'Content-Type': 'text/plain' } }]) assert.equal((await f.call(f.input, options)).status, 400);
  assert.equal((await f.request('{invalid-json')).status, 400);
  assert.equal((await f.request(JSON.stringify({ ...f.input, extra: 'x'.repeat(32769) }))).status, 400);
  assert.deepEqual(f.calls, []);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM staff_directory_receipts').get().n, 0);
});

test('Staff sync receipts deduplicate retries and retain only hashes, resource IDs and operational metadata', async t => {
  const f = fixture(t);
  assert.equal((await f.call()).status, 200);
  assert.equal((await f.call(Object.fromEntries(Object.entries(f.input).reverse()))).status, 200);
  assert.equal((await f.call({ ...f.input, firstName: 'Other' })).status, 409);
  assert.deepEqual(f.calls.map(call => call.kind), ['group','resolve','label']);
  const receipt = f.sqlite.prepare('SELECT * FROM staff_directory_receipts').get();
  const owner = f.sqlite.prepare('SELECT * FROM hr_contact_owners').get();
  const version = f.sqlite.prepare('SELECT * FROM staff_directory_versions').get();
  assert.equal(receipt.status, 'synced'); assert.equal(receipt.resource_name, owner.resource_name);
  assert.equal(version.synced_revision, 1); assert.equal(owner.state, 'ready');
  for (const field of [f.input.firstName,f.input.lastName,f.input.email,f.input.phone]) assert.equal(JSON.stringify({ receipt, owner, version }).includes(field), false);
  assert.equal(f.sqlite.prepare('SELECT lease_token FROM staff_google_state').get().lease_token, null);
});

test('private Staff contact and receipt services accept Facebook share links and deduplicate original delivery IDs', async t => {
  const f = fixture(t);
  const socialLinks = { ...f.input.socialLinks, facebook: 'https://www.facebook.com/share/1AbC234def/' };
  const contact = { ...f.input, socialLinks };
  assert.equal((await f.call(contact)).status, 200);
  assert.equal((await f.call(contact)).status, 200);
  const resolved = f.calls.filter(call => call.kind === 'resolve');
  assert.equal(resolved.length, 1); assert.equal(resolved[0].input.socialLinks.facebook, socialLinks.facebook);
  const received = f.email('staff_submission_received', { socialLinks });
  const owner = f.email('staff_submission_owner', { socialLinks });
  for (const input of [received, owner, received, owner]) assert.equal((await f.call(input, { path: '/submission-email' })).status, 200);
  assert.equal(f.calls.filter(call => call.kind === 'mail').length, 2);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM staff_directory_receipts').get().n, 1);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM hr_notification_receipts').get().n, 2);
});

test('Staff jobs reuse canonical contact ownership established by recruitment', async t => {
  const f = fixture(t);
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(f.input.email)))).map(byte => byte.toString(16).padStart(2, '0')).join('');
  f.sqlite.prepare("INSERT INTO hr_contact_owners(email_hash,resource_name,state,created_at,updated_at) VALUES(?,'people/recruitment-contact','ready',1,1)").run(hash);
  assert.equal((await f.call()).status, 200);
  assert.equal(f.calls.find(call => call.kind === 'resolve').known, 'people/recruitment-contact');
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM hr_contact_owners').get().n, 1);
});

test('Staff account lease serializes concurrent profiles and same-email jobs share one Google person', async t => {
  let started, release;
  const entered = new Promise(resolve => { started = resolve; }), held = new Promise(resolve => { release = resolve; });
  let first = true;
  const f = fixture(t, { resolve: async (_input, known) => { if (first) { first = false; started(); await held; } return { resourceName: known || 'people/staff' }; } });
  const one = f.call(); await entered;
  const next = { ...f.input, syncId: crypto.randomUUID(), profileRevision: 2, firstName: 'Newer' };
  const busy = await f.call(next);
  assert.equal(busy.status, 503); assert.equal(busy.headers.get('X-Staff-Error-Code'), 'staff_contacts_busy');
  release(); assert.equal((await one).status, 200);
  f.advance(61000); assert.equal((await f.call(next)).status, 200);
  assert.deepEqual(f.calls.filter(call => call.kind === 'resolve').map(call => call.known), [null,'people/staff']);
  assert.equal(f.sqlite.prepare('SELECT synced_revision FROM staff_directory_versions').get().synced_revision, 2);
});

test('older profile versions never overwrite newer contact values, including when the new label update needs retry', async t => {
  let labels = 0;
  const f = fixture(t, { label: async () => { if (++labels === 1) throw Object.assign(Error('private Google body'), { code: 'google_http_503' }); } });
  const latest = { ...f.input, profileRevision: 2, firstName: 'Newer' };
  assert.equal((await f.call(latest)).status, 503);
  const old = { ...f.input, syncId: crypto.randomUUID() };
  assert.equal((await f.call(old)).status, 200);
  assert.equal(f.calls.filter(call => call.kind === 'resolve').length, 1);
  const collision = await f.call({ ...f.input, syncId: crypto.randomUUID(), profileRevision: 2, firstName: 'Different newer data' });
  assert.equal(collision.status, 409); assert.equal(collision.headers.get('X-Staff-Error-Code'), 'staff_contact_conflict');
  f.advance(61000); assert.equal((await f.call(latest)).status, 200);
  assert.deepEqual(f.calls.filter(call => call.kind === 'resolve').map(call => call.input.firstName), ['Newer','Newer']);
  assert.equal(f.calls.filter(call => call.kind === 'resolve')[1].known, 'people/staff');
});

test('uncertain new-contact creation blocks retries and later versions for that email pending reconciliation', async t => {
  const f = fixture(t, { resolve: async () => { throw Object.assign(Error('private network body'), { code: 'google_network_error', ambiguous: true }); } });
  for (const input of [f.input, f.input, { ...f.input, syncId: crypto.randomUUID(), profileRevision: 2 }]) {
    f.advance(61000);
    const response = await f.call(input);
    assert.equal(response.status, 409); assert.equal(response.headers.get('X-Staff-Error-Code'), 'staff_contacts_ambiguous');
    assert.equal((await response.text()).includes('private'), false);
  }
  assert.equal(f.calls.filter(call => call.kind === 'resolve').length, 1);
  assert.equal(f.sqlite.prepare('SELECT state FROM hr_contact_owners').get().state, 'ambiguous');
});

test('timeouts before person mutation stay retryable while unresolved person timeouts become ambiguous', async t => {
  const forever = () => new Promise(() => {});
  const before = fixture(t, { group: forever }, { timeoutMs: 10 });
  assert.equal((await before.call()).status, 503);
  assert.equal(before.sqlite.prepare('SELECT status FROM staff_directory_receipts').get().status, 'pending');
  const during = fixture(t, { resolve: forever }, { timeoutMs: 10 });
  assert.equal((await during.call()).status, 409);
  assert.equal(during.sqlite.prepare('SELECT status FROM staff_directory_receipts').get().status, 'ambiguous');
  assert.equal(during.sqlite.prepare('SELECT state FROM hr_contact_owners').get().state, 'ambiguous');
});

test('expired unresolved delivery leases cannot repeat a possibly completed creation', async t => {
  const f = fixture(t);
  assert.equal((await f.call()).status, 200);
  f.sqlite.prepare("UPDATE staff_directory_receipts SET status='syncing',resource_name=NULL,lease_until=1,lease_token='lost' WHERE id=?").run(f.input.syncId);
  const before = f.calls.length;
  assert.equal((await f.call()).status, 409);
  assert.equal(f.calls.length, before);
});

test('submitter and main-account emails are template-limited, distinct and delivered only once', async t => {
  const f = fixture(t);
  const submitter = f.email(), owner = f.email('staff_submission_owner');
  for (const input of [submitter, owner, submitter, owner]) assert.equal((await f.call(input, { path: '/submission-email' })).status, 200);
  const sent = f.calls.filter(call => call.kind === 'mail');
  assert.equal(sent.length, 2);
  assert.equal(sent[0].value.to, f.input.email); assert.equal(sent[1].value.to, 'rayanfm90.2@gmail.com');
  assert.match(sent[0].value.text, /does not assign a role or grant platform access/);
  assert.equal(sent[0].value.text.includes(f.input.phone), false);
  assert.ok(sent[1].value.text.includes(f.input.phone)); assert.ok(sent[1].value.text.endsWith('https://admin.rayanfm.net/#/newsroom/users'));
  const stored = JSON.stringify(f.sqlite.prepare('SELECT * FROM hr_notification_receipts').all());
  for (const secret of [f.input.email,f.input.phone,f.input.firstName]) assert.equal(stored.includes(secret), false);
});

test('mail recipient overrides, raw body injection and unexpected submission metadata are rejected', async t => {
  const f = fixture(t);
  for (const input of [
    f.email('staff_submission_owner', { to: 'other@example.test' }), f.email('staff_submission_received', { to: 'other@example.test' }),
    f.email('staff_submission_received', { subject: 'Untrusted arbitrary email' }), f.email('staff_submission_received', { text: 'Untrusted body' }),
    f.email('staff_submission_received', { submissionId: 'line\nbreak' }), f.email('staff_submission_received', { submittedAt: 'yesterday' }),
    f.email('staff_submission_received', { locale: 'unknown' }),
  ]) assert.equal((await f.call(input, { path: '/submission-email' })).status, 400);
  assert.equal(f.calls.length, 0);
});

test('lost Gmail outcomes retain receipts and prevent duplicate confirmation or owner emails', async t => {
  const f = fixture(t, { mail: async () => { throw Object.assign(Error('private provider body'), { ambiguous: true }); } });
  const input = f.email();
  for (let i = 0; i < 2; i++) {
    const response = await f.call(input, { path: '/submission-email' });
    assert.equal(response.status, 409); assert.equal(response.headers.get('X-Staff-Error-Code'), 'staff_email_ambiguous');
  }
  assert.equal(f.calls.filter(call => call.kind === 'mail').length, 1);
  assert.equal(f.sqlite.prepare('SELECT status FROM hr_notification_receipts').get().status, 'ambiguous');
});

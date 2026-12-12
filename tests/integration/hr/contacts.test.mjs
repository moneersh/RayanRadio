import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHrContactsHandler } from '../../../server/contact/hr-contacts.mjs';

const groupId = '33e3bb2b8ba084f5';
const groupName = `contactGroups/${groupId}`;

function fixture(t, googleOverrides = {}, options = {}) {
  const sqlite = new DatabaseSync(':memory:');
  for (const name of ['0004_hr_notification_receipts.sql', '0005_hr_contact_sync.sql']) sqlite.exec(readFileSync(new URL('../../../deployment/cloudflare/migrations/' + name, import.meta.url), 'utf8'));
  t.after(() => sqlite.close());
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    async run() { options.beforeQuery?.(sql, args, 'run'); return sqlite.prepare(sql).run(...args); },
    async first() { options.beforeQuery?.(sql, args, 'first'); return sqlite.prepare(sql).get(...args) || null; },
  });
  const env = { CONTACT_DB: { prepare: sql => statement(sql) }, HR_APPLICANT_GROUP_ID: groupId };
  let now = Date.UTC(2026, 11, 12, 12);
  const events = [];
  const google = {
    async validateApplicantGroup(group) {
      events.push({ kind: 'group', group });
      assert.equal(group, groupName);
      return googleOverrides.group ? googleOverrides.group(group) : { resourceName: group };
    },
    async resolveApplicantContact(input, known) {
      events.push({ kind: 'resolve', input, known });
      return googleOverrides.resolve ? googleOverrides.resolve(input, known) : { resourceName: known || 'people/applicant' };
    },
    async labelApplicantContact(person, group) {
      events.push({ kind: 'label', person, group });
      return googleOverrides.label ? googleOverrides.label(person, group) : { resourceName: person };
    },
  };
  const handle = createHrContactsHandler({ now: () => now, timeoutMs: options.timeoutMs || 500, googleFactory: () => google });
  const input = { sync_id: crypto.randomUUID(), first_name: 'TestFirst', last_name: 'TestLast', email: 'private-applicant@example.com', phone: '+1 202 555 0100' };
  const request = (body, { path = '/', method = 'POST', headers = {} } = {}) => handle(new Request('https://hr-contacts.internal' + path, {
    method, headers: { 'Content-Type': 'application/json', ...headers }, ...(method === 'GET' ? {} : { body }),
  }), env);
  const call = (value = input, options) => request(JSON.stringify(value), options);
  return { sqlite, env, input, call, request, events, advance: milliseconds => { now += milliseconds; } };
}

test('private Contacts input rejects extra HR data, malformed identifiers and unsafe fields before provider access', async t => {
  const f = fixture(t);
  for (const value of [
    { ...f.input, cv: 'Private CV' }, { ...f.input, cover_letter: 'Private letter' }, { ...f.input, rating: 5 },
    { ...f.input, sync_id: '-'.repeat(36) }, { ...f.input, first_name: ' ' }, { ...f.input, last_name: '' },
    { ...f.input, email: 'person@example.com\r\nBcc:other@example.com' }, { ...f.input, phone: '123\0private' },
  ]) assert.equal((await f.call(value)).status, 400);
  assert.equal((await f.request('{invalid-json')).status, 400);
  assert.equal((await f.request(JSON.stringify({ ...f.input, cover_letter: 'x'.repeat(9000) }))).status, 400);
  for (const options of [{ path: '/?group=other' }, { path: '/contacts' }, { method: 'GET' }, { headers: { 'Content-Encoding': 'gzip' } }, { headers: { 'Content-Type': 'text/plain' } }]) assert.equal((await f.call(f.input, options)).status, 400);
  assert.deepEqual(f.events, []);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS count FROM hr_contact_receipts').get().count, 0);
});

test('the exact Applicant group is validated before any person lookup or contact mutation', async t => {
  const f = fixture(t, { group: async () => { throw Object.assign(Error('Private label response'), { code: 'google_applicant_group_mismatch' }); } });
  const response = await f.call();
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('X-HR-Error-Code'), 'google_applicant_group_mismatch');
  assert.deepEqual(f.events.map(event => event.kind), ['group']);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS count FROM hr_contact_owners').get().count, 0);
  assert.equal(f.sqlite.prepare('SELECT status FROM hr_contact_receipts').get().status, 'pending');
});

test('successful Contacts receipts are idempotent, fingerprint collisions fail closed and storage contains hashes only', async t => {
  const f = fixture(t);
  assert.equal((await f.call()).status, 200);
  assert.equal((await f.call(Object.fromEntries(Object.entries(f.input).reverse()))).status, 200);
  const collision = await f.call({ ...f.input, email: 'other@example.com' });
  assert.equal(collision.status, 409);
  assert.equal(collision.headers.get('X-HR-Error-Code'), 'hr_contact_conflict');
  assert.deepEqual(f.events.map(event => event.kind), ['group', 'resolve', 'label']);
  const receipt = f.sqlite.prepare('SELECT * FROM hr_contact_receipts').get();
  const owner = f.sqlite.prepare('SELECT * FROM hr_contact_owners').get();
  assert.equal(receipt.status, 'synced');
  assert.equal(receipt.resource_name, owner.resource_name);
  assert.match(receipt.fingerprint, /^[a-f0-9]{64}$/);
  assert.match(owner.email_hash, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify({ receipt, owner }), /TestFirst|TestLast|private-applicant|202 555|Private CV|Private letter/);
  assert.equal(f.events[1].known, null);
  assert.deepEqual(f.events[1].input, { first_name: f.input.first_name, last_name: f.input.last_name, email: f.input.email, phone: f.input.phone });
});

test('concurrent application jobs for the same email share durable contact ownership and cannot both create', async t => {
  let enterResolve, releaseResolve;
  const started = new Promise(resolve => { enterResolve = resolve; });
  const gate = new Promise(resolve => { releaseResolve = resolve; });
  let first = true;
  const f = fixture(t, { resolve: async (_input, known) => {
    if (first) { first = false; enterResolve(); await gate; }
    return { resourceName: known || 'people/one-person' };
  } });
  const secondInput = { ...f.input, sync_id: crypto.randomUUID(), email: f.input.email.toUpperCase() };
  const firstCall = f.call();
  await started;
  const busy = await f.call(secondInput);
  assert.equal(busy.status, 503);
  assert.equal(busy.headers.get('X-HR-Error-Code'), 'hr_contacts_busy');
  releaseResolve();
  assert.equal((await firstCall).status, 200);
  f.advance(61_000);
  assert.equal((await f.call(secondInput)).status, 200);
  assert.deepEqual(f.events.filter(event => event.kind === 'resolve').map(event => event.known), [null, 'people/one-person']);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS count FROM hr_contact_owners').get().count, 1);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS count FROM hr_contact_receipts WHERE status='synced'").get().count, 2);
});

test('a resolved person is durable before label changes and a failed label retries with the same person ID', async t => {
  let labels = 0;
  const f = fixture(t, { label: async (person, group) => {
    assert.equal(person, 'people/applicant');
    assert.equal(group, groupName);
    assert.equal(f.sqlite.prepare('SELECT resource_name FROM hr_contact_owners').get().resource_name, person);
    assert.equal(f.sqlite.prepare('SELECT resource_name FROM hr_contact_receipts').get().resource_name, person);
    if (++labels === 1) throw Object.assign(Error('Private membership diagnostics'), { code: 'google_http_503' });
    return { resourceName: person };
  } });
  assert.equal((await f.call()).status, 503);
  assert.equal(f.sqlite.prepare('SELECT status FROM hr_contact_receipts').get().status, 'pending');
  assert.equal((await f.call()).status, 503, 'Backoff prevents an immediate provider retry');
  f.advance(61_000);
  assert.equal((await f.call()).status, 200);
  assert.deepEqual(f.events.filter(event => event.kind === 'resolve').map(event => event.known), [null, 'people/applicant']);
  assert.equal(labels, 2);
});

test('an uncertain create blocks both the receipt and later jobs for that email until reconciliation', async t => {
  const f = fixture(t, { resolve: async () => { throw Object.assign(Error('Private uncertain mutation'), { code: 'google_network_error', ambiguous: true }); } });
  for (const input of [f.input, f.input, { ...f.input, sync_id: crypto.randomUUID() }]) {
    f.advance(61_000);
    const response = await f.call(input);
    assert.equal(response.status, 409);
    assert.equal(response.headers.get('X-HR-Error-Code'), 'hr_contacts_ambiguous');
    assert.deepEqual(await response.json(), { error: 'hr_contacts_unavailable' });
  }
  assert.equal(f.events.filter(event => event.kind === 'resolve').length, 1);
  assert.equal(f.events.filter(event => event.kind === 'label').length, 0);
  assert.equal(f.sqlite.prepare('SELECT state FROM hr_contact_owners').get().state, 'ambiguous');
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS count FROM hr_contact_receipts WHERE status='ambiguous'").get().count, 2);
});

test('a timeout before any mutation stays retryable while a timeout during unresolved creation stays ambiguous', async t => {
  const forever = () => new Promise(() => {});
  const before = fixture(t, { group: forever }, { timeoutMs: 15 });
  const readTimeout = await before.call();
  assert.equal(readTimeout.status, 503);
  assert.equal(readTimeout.headers.get('X-HR-Error-Code'), 'google_operation_timeout');
  assert.equal(before.sqlite.prepare('SELECT status FROM hr_contact_receipts').get().status, 'pending');
  assert.equal(before.sqlite.prepare('SELECT COUNT(*) AS count FROM hr_contact_owners').get().count, 0);
  const during = fixture(t, { resolve: forever }, { timeoutMs: 15 });
  const createTimeout = await during.call();
  assert.equal(createTimeout.status, 409);
  assert.equal(createTimeout.headers.get('X-HR-Error-Code'), 'hr_contacts_ambiguous');
  assert.equal(during.sqlite.prepare('SELECT state FROM hr_contact_owners').get().state, 'ambiguous');
  assert.equal(during.sqlite.prepare('SELECT status FROM hr_contact_receipts').get().status, 'ambiguous');
});

test('authorization errors expose only an allowlisted recovery code and never provider details or personal data', async t => {
  for (const [error, expected] of [
    [Object.assign(Error('Private invalid_grant details'), { code: 'google_http_400', authorization: true }), 'google_authorization_required'],
    [Object.assign(Error('Private payload'), { code: 'private-applicant@example.com' }), 'delivery_unavailable'],
  ]) {
    const f = fixture(t, { group: async () => { throw error; } });
    const response = await f.call();
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('X-HR-Error-Code'), expected);
    assert.equal(response.headers.get('Retry-After'), '60');
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
    assert.deepEqual(await response.json(), { error: 'hr_contacts_unavailable' });
    assert.equal(f.sqlite.prepare('SELECT last_error FROM hr_contact_receipts').get().last_error, expected);
    assert.doesNotMatch(JSON.stringify([...response.headers]) + JSON.stringify(f.sqlite.prepare('SELECT * FROM hr_contact_receipts').all()), /Private|invalid_grant|private-applicant/);
  }
});

test('failure to persist a created owner cannot permit a blind second creation from another application', async t => {
  let fail = true;
  const f = fixture(t, {}, { beforeQuery: sql => {
    if (fail && sql.startsWith('UPDATE hr_contact_owners SET resource_name=')) { fail = false; throw Error('Isolated durable owner write failure'); }
  } });
  assert.equal((await f.call()).status, 409);
  f.advance(61_000);
  assert.equal((await f.call({ ...f.input, sync_id: crypto.randomUUID() })).status, 409);
  assert.equal(f.events.filter(event => event.kind === 'resolve').length, 1);
  assert.equal(f.events.filter(event => event.kind === 'label').length, 0);
  assert.equal(f.sqlite.prepare('SELECT state FROM hr_contact_owners').get().state, 'ambiguous');
});

test('an owner checkpoint survives a failed receipt checkpoint and lets a retry reuse the known person', async t => {
  let fail = true;
  const f = fixture(t, {}, { beforeQuery: sql => {
    if (fail && sql.startsWith('UPDATE hr_contact_receipts SET resource_name=')) { fail = false; throw Error('Isolated durable receipt write failure'); }
  } });
  assert.equal((await f.call()).status, 503);
  assert.equal(f.sqlite.prepare('SELECT resource_name FROM hr_contact_owners').get().resource_name, 'people/applicant');
  assert.equal(f.sqlite.prepare('SELECT resource_name FROM hr_contact_receipts').get().resource_name, null);
  f.advance(61_000);
  assert.equal((await f.call()).status, 200);
  assert.deepEqual(f.events.filter(event => event.kind === 'resolve').map(event => event.known), [null, 'people/applicant']);
  assert.equal(f.events.filter(event => event.kind === 'label').length, 1);
});

test('an expired unresolved receipt lease cannot silently restart possible contact creation', async t => {
  const f = fixture(t, { group: async () => { throw Error('Before mutation'); } });
  await f.call();
  f.sqlite.prepare("UPDATE hr_contact_receipts SET status='syncing',lease_token='old-worker',lease_until=0").run();
  const response = await f.call();
  assert.equal(response.status, 409);
  assert.equal(response.headers.get('X-HR-Error-Code'), 'hr_contacts_ambiguous');
  assert.deepEqual(f.events.map(event => event.kind), ['group']);
});

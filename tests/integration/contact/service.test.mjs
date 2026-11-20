import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ContactStore } from '../../../server/contact/store.mjs';
import { CATEGORIES, createContactService, validateSubmission } from '../../../server/contact/service.mjs';

const secret = 'unit-test-secret-never-use-in-production-0123456789';
const ip = '192.0.2.10';
const form = overrides => ({
  submissionId: randomUUID(), category: 'general', name: 'ليلى Example',
  email: 'customer@example.com', phone: '+1 (303) 555-0100',
  message: 'Please contact me about Rayan FM.\nThank you.', website: '',
  ...overrides,
});

function fixture(t, { google: injectedGoogle } = {}) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'rayan-contact-test-'));
  const calls = [];
  const logs = [];
  const clock = { value: Date.parse('2026-11-15T12:00:00Z') };
  const now = () => clock.value;
  const google = injectedGoogle || Object.fromEntries([
    ['notifyStaff', 'staff'], ['confirmCustomer', 'confirmation'], ['ensureContact', 'contact'],
  ].map(([method, kind]) => [method, async (inquiry, knownResourceName) => {
    calls.push({ kind: kind === 'contact' && knownResourceName ? 'contact-verification' : kind, inquiry, knownResourceName });
    return kind === 'contact' ? { resourceName: knownResourceName || 'people/contact-id' } : { id: `${kind}-message-id` };
  }]));
  const f = { directory, calls, logs, clock, google };
  function open() {
    f.store = new ContactStore(directory, { now });
    f.service = createContactService({ store: f.store, google, secret, now, logger: { error: value => logs.push(value) } });
  }
  open();
  f.advance = ms => { clock.value += ms; };
  f.body = (overrides, address = ip) => {
    const challengeToken = f.service.challenge(address).token;
    f.advance(2000);
    return form({ challengeToken, ...overrides });
  };
  f.accept = (overrides, address = ip) => {
    const body = f.body(overrides, address);
    return { body, ...f.service.accept(body, address) };
  };
  f.actions = reference => Object.fromEntries(f.store.db.prepare('SELECT * FROM actions WHERE reference=?').all(reference).map(action => [action.kind, action]));
  f.reopen = async () => { await f.service.close(); open(); };
  t.after(async () => { await f.service.close(); rmSync(directory, { recursive: true, force: true }); });
  return f;
}

test('every permitted category is saved before processing with three separate action records', async t => {
  const f = fixture(t);
  for (const category of CATEGORIES) {
    const { reference } = f.accept({ category, email: `${category}@example.com` });
    assert.match(reference, /^RFM-20261115-[A-F\d]+$/);
    const inquiry = f.store.db.prepare('SELECT * FROM inquiries WHERE reference=?').get(reference);
    assert.equal(inquiry.category, category);
    assert.equal(inquiry.message, form().message);
    assert.deepEqual(Object.values(f.actions(reference)).map(action => action.status), ['pending', 'pending', 'pending']);
  }
  assert.equal(f.calls.length, 0);
  await f.service.processPending();
  assert.equal(f.calls.length, 9);
  assert.deepEqual(new Set(f.calls.map(call => call.inquiry.category)), new Set(CATEGORIES));
});

test('normalizes contact fields and allows optional phone plus multiline message', () => {
  const input = validateSubmission(form({ name: '  Layla Example  ', email: ' CUSTOMER@Example.COM ', phone: undefined }));
  assert.equal(input.name, 'Layla Example');
  assert.equal(input.email, 'customer@example.com');
  assert.equal(input.phone, '');
  assert.ok(input.message.includes('\n'));
  assert.equal(Object.hasOwn(input, 'birthday'), false);
});

test('accepts an optional birthday with or without a year and normalizes its field order', () => {
  const at = Date.parse('2026-11-15T12:00:00Z');
  for (const birthday of [{ day: 29, month: 2 }, { day: 29, month: 2, year: 2000 }, { day: 1, month: 1, year: 1 }, { day: 15, month: 11, year: 2026 }]) {
    assert.deepEqual(validateSubmission(form({ birthday }), at).birthday, birthday);
  }
  assert.equal(JSON.stringify(validateSubmission(form({ birthday: { year: 2000, month: 2, day: 29 } }), at).birthday), '{"day":29,"month":2,"year":2000}');
});

for (const birthday of [
  null, '', [], {}, { day: 1 }, { month: 1 }, { year: 2000 },
  { day: '1', month: 1 }, { day: 1.5, month: 1 }, { day: 1, month: '1' },
  { day: 0, month: 1 }, { day: 32, month: 1 }, { day: 1, month: 0 }, { day: 1, month: 13 },
  { day: 31, month: 4 }, { day: 30, month: 2 }, { day: 29, month: 2, year: 1900 },
  { day: 29, month: 2, year: 2025 }, { day: 1, month: 1, year: 0 }, { day: 1, month: 1, year: -1 },
  { day: 1, month: 1, year: null }, { day: 1, month: 1, year: '2000' }, { day: 1, month: 1, year: 2000.5 },
  { day: 16, month: 11, year: 2026 }, { day: 1, month: 1, year: 2027 },
]) {
  test(`rejects invalid birthday ${JSON.stringify(birthday)}`, () => {
    assert.throws(() => validateSubmission(form({ birthday }), Date.parse('2026-11-15T12:00:00Z')), { status: 400, code: 'invalid_fields' });
  });
}

test('birthdays survive restart and reach all background actions without adding an omitted year', async t => {
  const f = fixture(t);
  const birthday = { day: 29, month: 2 };
  const { body, reference } = f.accept({ birthday });
  assert.deepEqual(JSON.parse(f.store.db.prepare('SELECT birthday FROM inquiries WHERE reference=?').get(reference).birthday), birthday);
  await f.reopen();
  assert.deepEqual(f.service.accept(body, ip), { reference, duplicate: true });
  assert.throws(() => f.service.accept({ ...body, birthday: { ...birthday, year: 2000 } }, ip), { status: 409, code: 'submission_conflict' });
  await f.service.processPending();
  assert.equal(f.calls.length, 3);
  assert.ok(f.calls.every(call => JSON.stringify(call.inquiry.birthday) === JSON.stringify(birthday)));
});

test('SQLite upgrades existing inquiries without changing saved replays or pending actions', async t => {
  const f = fixture(t);
  const { body, reference } = f.accept();
  // Emulate the schema used before optional birthdays were introduced.
  f.store.db.exec('ALTER TABLE inquiries DROP COLUMN birthday');
  await f.reopen();
  assert.equal(f.store.db.prepare('SELECT birthday FROM inquiries WHERE reference=?').get(reference).birthday, null);
  assert.deepEqual(f.service.accept(body, ip), { reference, duplicate: true });
  await f.service.processPending();
  assert.equal(f.calls.length, 3);
  assert.ok(f.calls.every(call => !Object.hasOwn(call.inquiry, 'birthday')));
  assert.ok(f.accept({ birthday: { day: 10, month: 5, year: 1990 } }).reference);
});

for (const [description, overrides] of [
  ['unknown category', { category: 'billing' }],
  ['prototype category', { category: '__proto__' }],
  ['missing name', { name: undefined }],
  ['short name', { name: 'A' }],
  ['long name', { name: 'a'.repeat(121) }],
  ['name control character', { name: 'Layla\0Example' }],
  ['email injection', { email: 'person@example.com\r\nBcc: bad@example.com' }],
  ['invalid email', { email: 'not-an-email' }],
  ['multiple emails', { email: 'a@example.com,b@example.com' }],
  ['email dot error', { email: 'a..b@example.com' }],
  ['email local part above 64 characters', { email: `${'x'.repeat(65)}@example.com` }],
  ['email domain label starting with a hyphen', { email: 'person@foo.-bar.com' }],
  ['email domain label ending with a hyphen', { email: 'person@foo-.com' }],
  ['email domain label above 63 characters', { email: `person@${'x'.repeat(64)}.com` }],
  ['email domain label with an underscore', { email: 'person@foo_bar.com' }],
  ['long email', { email: `${'x'.repeat(250)}@example.com` }],
  ['invalid phone', { phone: 'call-me-now' }],
  ['phone injection', { phone: '12345\nBcc: bad' }],
  ['long phone', { phone: '1'.repeat(41) }],
  ['short message', { message: 'short' }],
  ['long message', { message: 'x'.repeat(5001) }],
  ['message control character', { message: 'hello there\0test' }],
  ['honeypot', { website: 'https://spam.example' }],
  ['invalid idempotency id', { submissionId: '123' }],
]) {
  test(`rejects ${description}`, () => assert.throws(() => validateSubmission(form(overrides)), { status: 400, code: 'invalid_fields' }));
}

test('rejects arrays and scalar request bodies', () => {
  for (const body of [null, undefined, [], 'hello', 1]) assert.throws(() => validateSubmission(body), { status: 400, code: 'invalid_fields' });
});

test('allows email domain-label and local-part boundary lengths', () => {
  const email = `${'a'.repeat(64)}@${'b'.repeat(63)}.example.com`;
  assert.equal(validateSubmission(form({ email })).email, email);
  assert.equal(validateSubmission(form({ email: 'person@a.b.example.com' })).email, 'person@a.b.example.com');
});

test('challenges reject missing, tampered, extra component, wrong IP, young and expired tokens', t => {
  const f = fixture(t);
  const { token } = f.service.challenge(ip);
  const body = form({ challengeToken: token });
  assert.throws(() => f.service.accept(body, ip), { code: 'invalid_challenge' });
  f.advance(1999);
  assert.throws(() => f.service.accept(body, ip), { code: 'invalid_challenge' });
  f.advance(1);
  const [payload, signature] = token.split('.');
  const changed = `${payload}.${signature[0] === '0' ? '1' : '0'}${signature.slice(1)}`;
  for (const challengeToken of [undefined, changed, `${token}.extra`, 'x'.repeat(1025)]) {
    assert.throws(() => f.service.accept({ ...body, challengeToken }, ip), { code: 'invalid_challenge' });
  }
  assert.throws(() => f.service.accept(body, '192.0.2.11'), { code: 'invalid_challenge' });
  f.advance(3600001);
  assert.throws(() => f.service.accept(body, ip), { code: 'invalid_challenge' });
});

test('one challenge cannot accept two different submissions', t => {
  const f = fixture(t);
  const body = f.body();
  f.service.accept(body, ip);
  assert.throws(() => f.service.accept({ ...body, submissionId: randomUUID() }, ip), { status: 400, code: 'challenge_used' });
});

test('exact duplicate recovers its reference before challenge checks and exhausted rate limits', async t => {
  const f = fixture(t);
  const { body, reference } = f.accept();
  for (let index = 1; index < 10; index++) f.accept();
  assert.throws(() => f.accept(), { status: 429, code: 'rate_limited' });
  assert.deepEqual(f.service.accept({ ...body, challengeToken: 'not-valid' }, ip), { reference, duplicate: true });
  f.advance(3600001);
  assert.deepEqual(f.service.accept({ ...body, challengeToken: 'not-valid' }, ip), { reference, duplicate: true });
  await f.service.processPending();
  const firstCalls = f.calls.filter(call => call.inquiry.reference === reference);
  assert.equal(firstCalls.length, 3);
  f.service.accept(body, ip);
  await f.service.processPending();
  assert.equal(f.calls.filter(call => call.inquiry.reference === reference).length, 3);
});

test('reusing a submission ID for changed content returns a conflict, even with an invalid challenge', t => {
  const f = fixture(t);
  const { body } = f.accept();
  assert.throws(() => f.service.accept({ ...body, message: 'A completely different message.', challengeToken: 'bad' }, ip), { status: 409, code: 'submission_conflict' });
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS total FROM inquiries').get().total, 1);
});

test('submission rate limits are durable, with separate per-IP and per-email limits', async t => {
  const f = fixture(t);
  for (let index = 0; index < 10; index++) f.accept({ email: `person${index}@example.com` });
  await f.reopen();
  assert.throws(() => f.accept({ email: 'new-person@example.com' }), { status: 429, code: 'rate_limited' });
  for (let index = 0; index < 10; index++) f.accept({ email: 'other@example.com' }, `192.0.2.${20 + index}`);
  await f.reopen();
  assert.throws(() => f.accept({ email: 'other@example.com' }, '192.0.2.30'), { status: 429, code: 'rate_limited' });
  assert.ok(f.accept({ email: 'fresh@example.com' }, '192.0.2.30').reference);
});

test('per-email daily quota accepts twenty across separate IPs and rejects the twenty-first after hourly reset', async t => {
  const f = fixture(t);
  for (let group = 0; group < 2; group++) {
    for (let index = 0; index < 10; index++) f.accept({}, `192.0.2.${40 + group * 10 + index}`);
    f.advance(3600001);
  }
  await f.reopen();
  assert.throws(() => f.accept({}, '192.0.2.60'), { status: 429, code: 'rate_limited' });
  assert.ok(f.accept({ email: 'daily-independent@example.com' }, '192.0.2.60').reference);
  f.advance(86400001);
  assert.ok(f.accept({}, '192.0.2.60').reference);
});

test('per-IP daily quota remains twenty when customers use different email addresses', async t => {
  const f = fixture(t);
  for (let group = 0; group < 2; group++) {
    for (let index = 0; index < 10; index++) f.accept({ email: `daily${group * 10 + index}@example.com` });
    f.advance(3600001);
  }
  await f.reopen();
  assert.throws(() => f.accept({ email: 'daily21@example.com' }), { status: 429, code: 'rate_limited' });
  assert.ok(f.accept({ email: 'daily21@example.com' }, '192.0.2.61').reference);
});

test('challenge issuance rate is bounded and resets after its window', t => {
  const f = fixture(t);
  for (let index = 0; index < 30; index++) f.service.challenge(ip);
  assert.throws(() => f.service.challenge(ip), { status: 429, code: 'rate_limited' });
  assert.ok(f.service.challenge('192.0.2.11').token);
  f.advance(3600000);
  assert.ok(f.service.challenge(ip).token);
});

test('pending work and submission references survive restart', async t => {
  const f = fixture(t);
  const { body, reference } = f.accept();
  await f.reopen();
  assert.deepEqual(f.service.accept(body, ip), { reference, duplicate: true });
  await f.service.processPending();
  const actions = f.actions(reference);
  assert.deepEqual(Object.values(actions).map(action => action.status), ['done', 'done', 'done']);
  assert.equal(actions.contact.result_id, 'people/contact-id');
  assert.equal(actions.staff.result_id, 'staff-message-id');
  await f.reopen();
  await f.service.processPending();
  assert.equal(f.calls.length, 3);
});

test('saved Google contact IDs are forwarded for verification across inquiries and process restarts', async t => {
  const f = fixture(t);
  const first = f.accept();
  await f.service.processPending();
  const contactId = f.actions(first.reference).contact.result_id;
  assert.equal(contactId, 'people/contact-id');
  await f.reopen();
  f.google.ensureContact = async (inquiry, knownResourceName) => {
    assert.equal(knownResourceName, contactId);
    f.calls.push({ kind: 'contact-verification', inquiry, knownResourceName });
    return { resourceName: knownResourceName };
  };
  const second = f.accept({ name: 'A Different Name', phone: '+1 303 555 0199' });
  await f.service.processPending();
  const actions = f.actions(second.reference);
  assert.equal(actions.contact.status, 'done');
  assert.equal(actions.contact.result_id, contactId);
  assert.equal(f.calls.filter(call => call.kind === 'contact').length, 1);
  assert.deepEqual(f.calls.filter(call => call.kind.startsWith('contact')).map(call => call.knownResourceName), [null, contactId]);
  assert.equal(f.calls.filter(call => call.kind === 'staff').length, 2);
  assert.equal(f.calls.filter(call => call.kind === 'confirmation').length, 2);
});

test('saved-contact verification failures remain retryable without repeating successful emails', async t => {
  const f = fixture(t);
  const first = f.accept();
  await f.service.processPending();
  const knownId = f.actions(first.reference).contact.result_id;
  await f.reopen();
  let fail = true;
  f.google.ensureContact = async (inquiry, knownResourceName) => {
    assert.equal(knownResourceName, knownId);
    f.calls.push({ kind: 'contact-verification', inquiry, knownResourceName });
    if (fail) throw Object.assign(new Error('Private verification failure'), { code: 'google_http_503' });
    return { resourceName: 'people/replacement-contact' };
  };
  const second = f.accept();
  await f.service.processPending();
  const actions = f.actions(second.reference);
  assert.equal(actions.contact.status, 'failed');
  assert.equal(actions.contact.result_id, null);
  assert.equal(actions.staff.status, 'done');
  assert.equal(actions.confirmation.status, 'done');
  await f.service.processPending();
  assert.equal(f.calls.filter(call => call.kind === 'contact-verification').length, 1);
  fail = false;
  f.advance(30000);
  await f.service.processPending();
  assert.equal(f.actions(second.reference).contact.status, 'done');
  assert.equal(f.actions(second.reference).contact.result_id, 'people/replacement-contact');
  assert.equal(f.actions(second.reference).contact.attempts, 2);
  assert.equal(f.calls.filter(call => call.kind === 'contact-verification').length, 2);
  assert.equal(f.calls.filter(call => call.kind === 'staff').length, 2);
  assert.equal(f.calls.filter(call => call.kind === 'confirmation').length, 2);
  assert.equal(f.actions(first.reference).contact.result_id, knownId);
});

test('mail-only resolution flags cannot mark a failed contact as completed', t => {
  const f = fixture(t);
  const { reference } = f.accept();
  f.store.finishAction(reference, 'contact', { status: 'failed', error: 'google_http_503' });
  for (const resolution of ['sent', 'not-sent']) {
    assert.throws(() => f.store.retry(reference, 'contact', resolution));
    assert.equal(f.actions(reference).contact.status, 'failed');
    assert.equal(f.actions(reference).contact.result_id, null);
  }
  f.store.retry(reference, 'contact');
  assert.equal(f.actions(reference).contact.status, 'pending');
});

test('invalid pseudo-contact IDs are not reused for later inquiries', async t => {
  const f = fixture(t);
  const first = f.accept();
  f.store.finishAction(first.reference, 'contact', { status: 'done', resultId: 'operator-verified' });
  assert.equal(f.store.contactId(form().email), null);
  await f.reopen();
  const second = f.accept({ name: 'Second Inquiry Name' });
  await f.service.processPending();
  assert.equal(f.calls.filter(call => call.kind === 'contact').length, 1);
  assert.equal(f.actions(second.reference).contact.result_id, 'people/contact-id');
  assert.equal(f.store.contactId(form().email), 'people/contact-id');
});

test('Contacts failure does not block either email and retries only the failed action', async t => {
  const f = fixture(t);
  let failContact = true;
  f.google.ensureContact = async inquiry => {
    f.calls.push({ kind: 'contact', inquiry });
    if (failContact) throw Object.assign(new Error('Private upstream details'), { code: 'google_http_503' });
    return { resourceName: 'people/recovered' };
  };
  const { reference } = f.accept();
  await f.service.processPending();
  let actions = f.actions(reference);
  assert.equal(actions.staff.status, 'done');
  assert.equal(actions.confirmation.status, 'done');
  assert.equal(actions.contact.status, 'failed');
  await f.service.processPending();
  assert.equal(f.calls.length, 3);
  f.advance(30000);
  failContact = false;
  await f.service.processPending();
  actions = f.actions(reference);
  assert.equal(actions.contact.status, 'done');
  assert.equal(actions.contact.attempts, 2);
  assert.equal(f.calls.filter(call => call.kind === 'staff').length, 1);
  assert.equal(f.calls.filter(call => call.kind === 'confirmation').length, 1);
  assert.equal(f.logs.length, 1);
  for (const secretValue of ['Private upstream details', form().email, form().name, form().message]) assert.ok(!f.logs[0].includes(secretValue));
});

test('uncertain email outcomes require review and cannot be resent automatically', async t => {
  const f = fixture(t);
  f.google.notifyStaff = async inquiry => {
    f.calls.push({ kind: 'staff', inquiry });
    throw Object.assign(new Error('timeout'), { code: 'google_network_error', ambiguous: true });
  };
  const { reference } = f.accept();
  await f.service.processPending();
  assert.equal(f.actions(reference).staff.status, 'review');
  assert.equal(f.actions(reference).confirmation.status, 'done');
  f.advance(86400001);
  await f.service.processPending();
  assert.equal(f.calls.filter(call => call.kind === 'staff').length, 1);
  assert.throws(() => f.store.retry(reference, 'staff'), /Verify delivery/);
  assert.throws(() => f.store.retry(reference, 'confirmation'), /Successful actions cannot be retried/);
  f.store.retry(reference, 'staff', 'sent');
  await f.service.processPending();
  assert.equal(f.actions(reference).staff.status, 'done');
  assert.equal(f.calls.filter(call => call.kind === 'staff').length, 1);
});

test('an operator can retry a reviewed mail only after verifying it was not sent', async t => {
  const f = fixture(t);
  const { reference } = f.accept();
  f.store.finishAction(reference, 'staff', { status: 'review' });
  f.store.retry(reference, 'staff', 'not-sent');
  await f.service.processPending();
  assert.equal(f.actions(reference).staff.status, 'done');
  assert.equal(f.calls.filter(call => call.kind === 'staff').length, 1);
});

test('interrupted mail goes to review after restart; interrupted contact is retried', async t => {
  const f = fixture(t);
  const { reference } = f.accept();
  for (const kind of ['staff', 'confirmation', 'contact']) f.store.beginAction(reference, kind);
  await f.reopen();
  await f.service.processPending();
  const actions = f.actions(reference);
  assert.equal(actions.staff.status, 'review');
  assert.equal(actions.confirmation.status, 'review');
  assert.equal(actions.contact.status, 'done');
  assert.deepEqual(f.calls.map(call => call.kind), ['contact']);
});

test('worker lease prevents two service instances from performing the same work', async t => {
  const f = fixture(t);
  f.accept();
  assert.equal(f.store.acquireWorker('other-process'), true);
  await f.service.processPending();
  assert.equal(f.calls.length, 0);
  f.advance(120001);
  await f.service.processPending();
  assert.equal(f.calls.length, 3);
});

test('confirmation attempts allow ten per hour and twenty per day, deferring only unsent confirmations', async t => {
  const f = fixture(t);
  f.google.confirmCustomer = async inquiry => {
    f.calls.push({ kind: 'confirmation', inquiry });
    throw Object.assign(new Error('Google rate limited'), { code: 'google_http_429' });
  };
  const inquiries = Array.from({ length: 10 }, () => f.accept());
  await f.service.processPending();
  assert.equal(f.calls.filter(call => call.kind === 'confirmation').length, 10);
  f.advance(30000);
  await f.service.processPending();
  assert.equal(f.calls.filter(call => call.kind === 'confirmation').length, 10);
  for (const { reference } of inquiries) {
    const actions = f.actions(reference);
    assert.equal(actions.confirmation.status, 'failed');
    assert.equal(actions.confirmation.attempts, 1);
    assert.ok(actions.confirmation.available_at >= f.clock.value + 3600000);
    assert.equal(actions.staff.status, 'done');
    assert.equal(actions.contact.status, 'done');
  }
  // The next hour permits the ten failed attempts to succeed without repeating
  // either the staff notifications or the already-saved Google contact.
  f.advance(3600001);
  f.google.confirmCustomer = async inquiry => {
    f.calls.push({ kind: 'confirmation', inquiry });
    return { id: 'confirmation-recovered' };
  };
  await f.service.processPending();
  assert.equal(f.calls.filter(call => call.kind === 'confirmation').length, 20);
  assert.equal(f.calls.filter(call => call.kind === 'staff').length, 10);
  assert.equal(f.calls.filter(call => call.kind === 'contact').length, 1);
  for (const { reference } of inquiries) assert.equal(f.actions(reference).confirmation.status, 'done');

  f.advance(3600001);
  const next = f.accept();
  await f.service.processPending();
  assert.equal(f.calls.filter(call => call.kind === 'confirmation').length, 20);
  assert.equal(f.actions(next.reference).confirmation.status, 'pending');
  assert.equal(f.actions(next.reference).confirmation.attempts, 0);
  assert.ok(f.actions(next.reference).confirmation.available_at >= f.clock.value + 3600000);
  assert.equal(f.actions(next.reference).staff.status, 'done');
  assert.equal(f.actions(next.reference).contact.status, 'done');
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS total FROM inquiries').get().total, 11);

  f.advance(86400001);
  await f.service.processPending();
  assert.equal(f.actions(next.reference).confirmation.status, 'done');
  assert.equal(f.calls.filter(call => call.kind === 'confirmation').length, 21);
  assert.equal(f.calls.filter(call => call.kind === 'staff').length, 11);
  assert.equal(f.calls.filter(call => call.kind === 'contact').length, 1);
});

test('simultaneous processPending calls share work rather than sending duplicates', async t => {
  const f = fixture(t);
  f.accept();
  await Promise.all([f.service.processPending(), f.service.processPending(), f.service.processPending()]);
  assert.equal(f.calls.length, 3);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { ContactError } from '../../../server/contact/errors.mjs';
import { createWorkerContactService } from '../../../server/contact/worker-service.mjs';

const secret = 'worker-unit-test-secret-never-use-in-production-0123456789';
const ip = '192.0.2.10';
const form = overrides => ({
  submissionId: randomUUID(), category: 'general', name: 'ليلى Example',
  email: 'customer@example.com', phone: '', message: 'Please contact me about Rayan FM.', website: '',
  ...overrides,
});

// An asynchronous contract fake. The D1 adapter has separate database tests;
// these tests exercise service ordering and ownership around awaited calls.
class Store {
  constructor(now) {
    this.now = now;
    this.rows = [];
    this.actions = new Map();
    this.contacts = new Map();
    this.challenges = new Map();
    this.events = [];
    this.lease = null;
  }
  owns(owner) { return this.lease?.owner === owner && this.lease.expires > this.now(); }
  async consumeChallengeRate(key) {
    this.events.push(['challengeRate', key]);
    const previous = this.challenges.get(key);
    const rate = previous?.expires > this.now() ? previous : { count: 0, expires: this.now() + 3600000 };
    if (rate.count >= 30) throw new ContactError(429, 'rate_limited');
    rate.count++;
    this.challenges.set(key, rate);
  }
  async replay(submissionId, payloadHash) {
    this.events.push(['replay', submissionId]);
    const row = this.rows.find(item => item.submission_id === submissionId);
    if (!row) return null;
    if (row.payload_hash !== payloadHash) throw new ContactError(409, 'submission_conflict');
    return { reference: row.reference, duplicate: true };
  }
  async accept(input, metadata) {
    this.events.push(['accept', metadata]);
    if (this.rows.some(row => row.challenge_nonce === metadata.challengeNonce)) throw new ContactError(400, 'challenge_used');
    const reference = `RFM-TEST-${this.rows.length + 1}`;
    this.rows.push({ ...input, reference, created_at: this.now(), submission_id: metadata.submissionId, payload_hash: metadata.payloadHash, challenge_nonce: metadata.challengeNonce });
    this.actions.set(reference, Object.fromEntries(['staff', 'confirmation', 'contact'].map(kind => [kind, { status: 'pending', attempts: 0, available_at: this.now() }])));
    return { reference, duplicate: false };
  }
  async acquireWorker(owner) {
    this.events.push(['acquire', owner]);
    if (this.lease?.expires > this.now()) return false;
    this.lease = { owner, expires: this.now() + 180000 };
    return true;
  }
  async renewWorker(owner) {
    this.events.push(['renew', owner]);
    if (!this.owns(owner)) return false;
    this.lease.expires = this.now() + 180000;
    return true;
  }
  async releaseWorker(owner) {
    this.events.push(['release', owner]);
    if (this.lease?.owner === owner) this.lease = null;
  }
  async ready() {
    this.events.push(['ready']);
    return this.rows.filter(row => Object.values(this.actions.get(row.reference)).some(action => ['pending', 'failed'].includes(action.status) && action.available_at <= this.now())).slice(0, 1);
  }
  async beginAction(reference, kind, owner) {
    this.events.push(['begin', kind, owner]);
    if (!this.owns(owner)) return null;
    const action = this.actions.get(reference)[kind];
    if (!['pending', 'failed'].includes(action.status) || action.available_at > this.now()) return null;
    action.status = 'processing';
    action.attempts++;
    return { ...action };
  }
  async finishAction(reference, kind, result, owner) {
    this.events.push(['finish', kind, owner, result]);
    if (!this.owns(owner)) return false;
    Object.assign(this.actions.get(reference)[kind], result, { available_at: this.now() + (result.delay || 0) });
    if (kind === 'contact' && result.status === 'done' && result.resultId) this.contacts.set(this.rows.find(row => row.reference === reference).email, result.resultId);
    return true;
  }
  async contactId(email) { this.events.push(['contactId']); return this.contacts.get(email) || null; }
}

function fixture(serviceOptions = {}) {
  const clock = { value: Date.parse('2026-11-15T12:00:00Z') };
  const now = () => clock.value;
  const store = new Store(now);
  const calls = [];
  const logs = [];
  const google = Object.fromEntries([
    ['notifyStaff', 'staff'], ['confirmCustomer', 'confirmation'], ['ensureContact', 'contact'],
  ].map(([method, kind]) => [method, async (inquiry, knownResourceName) => {
    calls.push({ kind: kind === 'contact' && knownResourceName ? 'contact-verification' : kind, inquiry, knownResourceName });
    store.events.push(['google', kind]);
    return kind === 'contact' ? { resourceName: knownResourceName || 'people/worker-contact' } : { id: `${kind}-message` };
  }]));
  const options = { store, google, secret, now, logger: { error: value => logs.push(value) }, ...serviceOptions };
  const service = createWorkerContactService(options);
  const f = {
    clock, store, google, calls, logs, service,
    anotherService: () => createWorkerContactService(options),
    advance(ms) { clock.value += ms; },
    async body(overrides, address = ip) {
      const { token } = await service.challenge(address);
      f.advance(2000);
      return form({ challengeToken: token, ...overrides });
    },
    async accept(overrides, address = ip) {
      const body = await f.body(overrides, address);
      return { body, ...await service.accept(body, address) };
    },
  };
  return f;
}

test('Worker intake validates, normalizes and awaits durable save without starting Google work', async () => {
  const f = fixture();
  const { body, reference, duplicate } = await f.accept({ category: 'support', name: '  Layla Example  ', email: ' CUSTOMER@Example.COM ', phone: '+1 (303) 555-0100' });
  assert.equal(duplicate, false);
  const row = f.store.rows[0];
  assert.equal(row.reference, reference);
  assert.equal(row.name, 'Layla Example');
  assert.equal(row.email, 'customer@example.com');
  assert.equal(row.category, 'support');
  const metadata = f.store.events.find(([event]) => event === 'accept')[1];
  assert.equal(metadata.submissionId, body.submissionId);
  assert.match(metadata.ipHash, /^[a-f\d]{64}$/);
  assert.match(metadata.payloadHash, /^[a-f\d]{64}$/);
  assert.match(metadata.challengeNonce, /^[a-f\d]{48}$/);
  assert.equal(f.calls.length, 0);
  assert.ok(Object.values(f.store.actions.get(reference)).every(action => action.status === 'pending'));
});

test('Worker saves a yearless birthday and forwards it unchanged to Google actions', async () => {
  const f = fixture({ maxActions: 3 });
  const birthday = { day: 29, month: 2 };
  const { body, reference } = await f.accept({ birthday });
  assert.deepEqual(f.store.rows[0].birthday, birthday);
  assert.deepEqual(await f.service.accept(body, ip), { reference, duplicate: true });
  await assert.rejects(f.service.accept({ ...body, birthday: { ...birthday, year: 2000 } }, ip), { status: 409, code: 'submission_conflict' });
  await f.service.processPending();
  assert.equal(f.calls.length, 3);
  assert.ok(f.calls.every(call => JSON.stringify(call.inquiry.birthday) === JSON.stringify(birthday)));
});

test('Worker rejects a birthday after its current date before touching storage', async () => {
  const f = fixture();
  await assert.rejects(f.service.accept(form({ birthday: { day: 16, month: 11, year: 2026 } }), ip), { status: 400, code: 'invalid_fields' });
  assert.equal(f.store.events.length, 0);
});

test('Worker invalid input is rejected before touching the durable store', async () => {
  const f = fixture();
  for (const body of [null, [], form({ category: '__proto__' }), form({ email: 'person@example.com\r\nBcc: bad@example.com' })]) {
    await assert.rejects(f.service.accept(body, ip), { status: 400, code: 'invalid_fields' });
  }
  assert.equal(f.store.events.length, 0);
});

test('Worker challenge issuance uses a shared durable rate limit across service instances', async () => {
  const f = fixture();
  for (let index = 0; index < 30; index++) await f.anotherService().challenge(ip);
  await assert.rejects(f.service.challenge(ip), { status: 429, code: 'rate_limited' });
  assert.ok((await f.service.challenge('192.0.2.11')).token);
  const keys = f.store.events.filter(([event]) => event === 'challengeRate').map(([, key]) => key);
  assert.ok(keys.every(key => /^[a-f\d]{64}$/.test(key)));
  assert.equal(new Set(keys.slice(0, 31)).size, 1);
  f.advance(3600000);
  assert.ok((await f.service.challenge(ip)).token);
});

test('Worker challenges reject missing, young, tampered, cross-IP and expired tokens', async () => {
  const f = fixture();
  const { token } = await f.service.challenge(ip);
  const body = form({ challengeToken: token });
  await assert.rejects(f.service.accept(body, ip), { code: 'invalid_challenge' });
  f.advance(1999);
  await assert.rejects(f.service.accept(body, ip), { code: 'invalid_challenge' });
  f.advance(1);
  const [payload, signature] = token.split('.');
  const tampered = `${payload}.${signature[0] === '0' ? '1' : '0'}${signature.slice(1)}`;
  for (const challengeToken of [undefined, tampered, `${token}.extra`, 'x'.repeat(1025)]) {
    await assert.rejects(f.service.accept({ ...body, challengeToken }, ip), { code: 'invalid_challenge' });
  }
  await assert.rejects(f.service.accept(body, '192.0.2.11'), { code: 'invalid_challenge' });
  f.advance(3600001);
  await assert.rejects(f.service.accept(body, ip), { code: 'invalid_challenge' });
  assert.equal(f.store.rows.length, 0);
});

test('Worker malformed signed payloads still produce a validation error', async () => {
  const f = fixture();
  for (const value of [null, [], { at: f.clock.value - 2000, ip: 'wrong', nonce: 'nonce' }]) {
    const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
    const signature = createHmac('sha256', secret).update(payload).digest('hex');
    await assert.rejects(f.service.accept(form({ challengeToken: `${payload}.${signature}` }), ip), { status: 400, code: 'invalid_challenge' });
  }
});

test('Worker idempotent replay recovers a saved reference before challenge checking', async () => {
  const f = fixture();
  const { body, reference } = await f.accept();
  f.advance(3600001);
  const replay = await f.anotherService().accept({ ...body, challengeToken: 'lost-token' }, '192.0.2.200');
  assert.deepEqual(replay, { reference, duplicate: true });
  assert.equal(f.store.events.filter(([event]) => event === 'accept').length, 1);
  await assert.rejects(f.service.accept({ ...body, message: 'Different content using the same submission ID.', challengeToken: 'bad' }, ip), { status: 409, code: 'submission_conflict' });
  assert.equal(f.store.rows.length, 1);
});

test('Worker intake propagates durable-save failures without claiming acceptance', async () => {
  const f = fixture();
  const body = await f.body();
  f.store.accept = async () => { throw new Error('D1 unavailable'); };
  await assert.rejects(f.service.accept(body, ip), /D1 unavailable/);
  assert.equal(f.store.rows.length, 0);
  assert.equal(f.calls.length, 0);
});

test('Worker defaults to one action per invocation and reports when the durable outbox is idle', async () => {
  const f = fixture();
  const { reference } = await f.accept();
  for (const [index, kind] of ['staff', 'confirmation', 'contact'].entries()) {
    assert.equal(await f.anotherService().processPending(), 'processed');
    assert.equal(f.calls.length, index + 1);
    assert.equal(f.calls[index].kind, kind);
    const actions = f.store.actions.get(reference);
    assert.equal(actions[kind].status, 'done');
    for (const remaining of ['staff', 'confirmation', 'contact'].slice(index + 1)) assert.equal(actions[remaining].status, 'pending');
  }
  assert.equal(await f.anotherService().processPending(), 'idle');
  assert.deepEqual(f.calls.map(call => call.kind), ['staff', 'confirmation', 'contact']);
  assert.ok(Object.values(f.store.actions.get(reference)).every(action => action.attempts === 1));
});

test('Worker action budget accepts only integers from one to three', () => {
  for (const maxActions of [0, 4, -1, 1.5, NaN, Infinity, '1', null]) {
    assert.throws(() => fixture({ maxActions }), /maxActions must be an integer between 1 and 3/);
  }
});

test('Worker optional two-action budget counts only started and durably finished actions', async () => {
  const f = fixture({ maxActions: 2 });
  const { reference } = await f.accept();
  await f.service.processPending();
  assert.deepEqual(f.calls.map(call => call.kind), ['staff', 'confirmation']);
  assert.equal(f.store.actions.get(reference).contact.status, 'pending');
  await f.service.processPending();
  assert.deepEqual(f.calls.map(call => call.kind), ['staff', 'confirmation', 'contact']);
});

test('Worker immediate queue invocations skip backoff and finish independent actions before retrying staff', async () => {
  const f = fixture();
  f.google.notifyStaff = async inquiry => {
    f.calls.push({ kind: 'staff', inquiry });
    throw Object.assign(new Error('Rejected'), { code: 'google_http_429' });
  };
  const { reference } = await f.accept();
  const actions = f.store.actions.get(reference);
  assert.equal(await f.service.processPending(), 'processed');
  assert.equal(actions.staff.status, 'failed');
  assert.equal(actions.confirmation.status, 'pending');
  assert.equal(f.calls.length, 1);
  f.advance(1000);
  assert.equal(await f.service.processPending(), 'processed');
  assert.equal(actions.staff.attempts, 1);
  assert.equal(actions.confirmation.status, 'done');
  assert.equal(actions.contact.status, 'pending');
  f.advance(1000);
  assert.equal(await f.service.processPending(), 'processed');
  assert.equal(actions.contact.status, 'done');
  assert.deepEqual(f.calls.map(call => call.kind), ['staff', 'confirmation', 'contact']);
  assert.equal(await f.service.processPending(), 'idle');
  f.advance(28000);
  await f.service.processPending();
  assert.deepEqual(f.calls.map(call => call.kind), ['staff', 'confirmation', 'contact', 'staff']);
});

test('Worker default budget counts review outcomes and leaves confirmation for the next tick', async () => {
  const f = fixture();
  f.google.notifyStaff = async () => { throw Object.assign(new Error('Uncertain send'), { code: 'google_network_error', ambiguous: true }); };
  const { reference } = await f.accept();
  const actions = f.store.actions.get(reference);
  await f.service.processPending();
  assert.equal(actions.staff.status, 'review');
  assert.equal(actions.confirmation.status, 'pending');
  await f.service.processPending();
  assert.equal(actions.staff.attempts, 1);
  assert.equal(actions.confirmation.status, 'done');
  assert.equal(actions.contact.status, 'pending');
});

test('Worker default contact failure preserves both completed email actions across retries', async () => {
  const f = fixture();
  f.google.ensureContact = async inquiry => {
    f.calls.push({ kind: 'contact', inquiry });
    throw Object.assign(new Error('Temporary contact failure'), { code: 'google_http_503' });
  };
  const { reference } = await f.accept();
  for (let tick = 0; tick < 3; tick++) await f.service.processPending();
  const actions = f.store.actions.get(reference);
  assert.equal(actions.staff.status, 'done');
  assert.equal(actions.confirmation.status, 'done');
  assert.equal(actions.contact.status, 'failed');
  f.advance(30000);
  await f.service.processPending();
  assert.deepEqual(f.calls.map(call => call.kind), ['staff', 'confirmation', 'contact', 'contact']);
  assert.equal(actions.staff.attempts, 1);
  assert.equal(actions.confirmation.attempts, 1);
});

test('Worker cron renews around each Google operation and fences every action write', async () => {
  const f = fixture({ maxActions: 3 });
  const { reference } = await f.accept();
  f.store.events.length = 0;
  await f.service.processPending();
  assert.deepEqual(f.calls.map(call => call.kind), ['staff', 'confirmation', 'contact']);
  assert.ok(f.calls.every(call => call.inquiry.createdAt === '2026-11-15T12:00:02.000Z'));
  assert.deepEqual(f.store.events.map(([event, detail]) => ['begin', 'finish', 'google'].includes(event) ? `${event}:${detail}` : event), [
    'acquire', 'ready', 'renew', 'begin:staff', 'google:staff', 'renew', 'finish:staff',
    'renew', 'begin:confirmation', 'google:confirmation', 'renew', 'finish:confirmation',
    'renew', 'begin:contact', 'contactId', 'google:contact', 'renew', 'finish:contact', 'release',
  ]);
  const owner = f.store.events[0][1];
  for (const [event, , actionOwner] of f.store.events.filter(([event]) => ['begin', 'finish'].includes(event))) assert.equal(actionOwner, owner, event);
  const actions = f.store.actions.get(reference);
  assert.equal(actions.staff.resultId, 'staff-message');
  assert.equal(actions.confirmation.resultId, 'confirmation-message');
  assert.equal(actions.contact.resultId, 'people/worker-contact');
  await f.service.processPending();
  assert.equal(f.calls.length, 3);
});

test('Worker cron processes at most one inquiry and verifies durable contact IDs on the next invocation', async () => {
  const f = fixture({ maxActions: 3 });
  const first = await f.accept();
  const second = await f.accept();
  await f.service.processPending();
  assert.ok(Object.values(f.store.actions.get(first.reference)).every(action => action.status === 'done'));
  assert.ok(Object.values(f.store.actions.get(second.reference)).every(action => action.status === 'pending'));
  await f.anotherService().processPending();
  assert.equal(f.calls.filter(call => call.kind === 'contact').length, 1);
  assert.deepEqual(f.calls.filter(call => call.kind.startsWith('contact')).map(call => call.knownResourceName), [null, 'people/worker-contact']);
  assert.equal(f.calls.filter(call => call.kind === 'staff').length, 2);
  assert.equal(f.calls.filter(call => call.kind === 'confirmation').length, 2);
  assert.equal(f.store.actions.get(second.reference).contact.resultId, 'people/worker-contact');
});

test('Worker saved-contact verification failures retry only the contact action', async () => {
  const f = fixture({ maxActions: 3 });
  const first = await f.accept();
  await f.service.processPending();
  const knownId = f.store.actions.get(first.reference).contact.resultId;
  let fail = true;
  f.google.ensureContact = async (inquiry, knownResourceName) => {
    assert.equal(knownResourceName, knownId);
    f.calls.push({ kind: 'contact-verification', inquiry, knownResourceName });
    if (fail) throw Object.assign(new Error('Private verification failure'), { code: 'google_http_503' });
    return { resourceName: 'people/worker-replacement' };
  };
  const second = await f.accept();
  await f.anotherService().processPending();
  const actions = f.store.actions.get(second.reference);
  assert.equal(actions.contact.status, 'failed');
  assert.equal(actions.contact.resultId, undefined);
  assert.equal(actions.staff.status, 'done');
  assert.equal(actions.confirmation.status, 'done');
  await f.anotherService().processPending();
  assert.equal(f.calls.filter(call => call.kind === 'contact-verification').length, 1);
  fail = false;
  f.advance(30000);
  await f.anotherService().processPending();
  assert.equal(actions.contact.status, 'done');
  assert.equal(actions.contact.resultId, 'people/worker-replacement');
  assert.equal(actions.contact.attempts, 2);
  assert.equal(f.calls.filter(call => call.kind === 'contact-verification').length, 2);
  assert.equal(f.calls.filter(call => call.kind === 'staff').length, 2);
  assert.equal(f.calls.filter(call => call.kind === 'confirmation').length, 2);
  assert.equal(f.store.actions.get(first.reference).contact.resultId, knownId);
});

test('Worker Google failures are independent and only failed actions are retried', async () => {
  const f = fixture({ maxActions: 3 });
  const originalContact = f.google.ensureContact;
  let fail = true;
  f.google.ensureContact = async inquiry => {
    if (!fail) return originalContact(inquiry);
    f.calls.push({ kind: 'contact', inquiry });
    throw Object.assign(new Error('Private Google details customer@example.com'), { code: 'google_http_503' });
  };
  const { reference } = await f.accept();
  await f.service.processPending();
  const actions = f.store.actions.get(reference);
  assert.equal(actions.staff.status, 'done');
  assert.equal(actions.confirmation.status, 'done');
  assert.equal(actions.contact.status, 'failed');
  assert.equal(actions.contact.delay, 30000);
  await f.service.processPending();
  assert.equal(f.calls.length, 3);
  fail = false;
  f.advance(30000);
  await f.anotherService().processPending();
  assert.equal(f.calls.length, 4);
  assert.equal(actions.contact.status, 'done');
  assert.equal(actions.contact.attempts, 2);
  assert.deepEqual(f.logs.map(JSON.parse), [{ event: 'contact_action_failed', reference, kind: 'contact', status: 'failed', code: 'google_http_503' }]);
});

test('Worker staff failure does not prevent confirmation or contact processing', async () => {
  const f = fixture({ maxActions: 3 });
  f.google.notifyStaff = async () => { throw Object.assign(new Error('Rejected'), { code: 'google_http_429' }); };
  const { reference } = await f.accept();
  await f.service.processPending();
  assert.equal(f.store.actions.get(reference).staff.status, 'failed');
  assert.equal(f.store.actions.get(reference).confirmation.status, 'done');
  assert.equal(f.store.actions.get(reference).contact.status, 'done');
});

test('Worker uncertain email outcomes require review and are never automatically repeated', async () => {
  const f = fixture({ maxActions: 3 });
  let sent = 0;
  f.google.notifyStaff = async () => { sent++; throw Object.assign(new Error('Timeout'), { code: 'google_network_error', ambiguous: true }); };
  const { reference } = await f.accept();
  await f.service.processPending();
  assert.equal(f.store.actions.get(reference).staff.status, 'review');
  f.advance(86400000);
  await f.anotherService().processPending();
  assert.equal(sent, 1);
  assert.equal(f.store.actions.get(reference).confirmation.status, 'done');
});

test('Worker failure logging discards arbitrary Google error bodies and invalid error codes', async () => {
  const f = fixture();
  f.google.notifyStaff = async () => { throw Object.assign(new Error('Private body and token'), { code: 'customer@example.com private token' }); };
  const { reference } = await f.accept();
  await f.service.processPending();
  assert.deepEqual(JSON.parse(f.logs[0]), { event: 'contact_action_failed', reference, kind: 'staff', status: 'failed', code: 'processing_failed' });
});

test('Worker invocations in one isolate use distinct owners and the durable lease prevents duplicate work', async () => {
  const f = fixture({ maxActions: 3 });
  await f.accept();
  let entered;
  const started = new Promise(resolve => { entered = resolve; });
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const original = f.google.notifyStaff;
  f.google.notifyStaff = async inquiry => { entered(); await held; return original(inquiry); };
  const first = f.service.processPending();
  await started;
  await f.service.processPending();
  const owners = f.store.events.filter(([event]) => event === 'acquire').map(([, owner]) => owner);
  assert.equal(owners.length, 2);
  assert.notEqual(owners[0], owners[1]);
  assert.equal(f.store.events.filter(([event]) => event === 'ready').length, 1);
  release();
  await first;
  assert.deepEqual(f.calls.map(call => call.kind), ['staff', 'confirmation', 'contact']);
});

test('Worker respects another live lease without reading work or releasing its owner', async () => {
  const f = fixture();
  await f.accept();
  f.store.lease = { owner: 'another-worker', expires: f.clock.value + 180000 };
  f.store.events.length = 0;
  assert.equal(await f.service.processPending(), 'busy');
  assert.deepEqual(f.store.events.map(([event]) => event), ['acquire']);
  assert.equal(f.store.lease.owner, 'another-worker');
  assert.equal(f.calls.length, 0);
});

test('Worker stops before beginning actions if its first renewal fails', async () => {
  const f = fixture();
  const { reference } = await f.accept();
  f.store.renewWorker = async () => false;
  assert.equal(await f.service.processPending(), 'retry');
  assert.equal(f.calls.length, 0);
  assert.ok(Object.values(f.store.actions.get(reference)).every(action => action.status === 'pending'));
});

test('Worker losing ownership during Google calls does not finish or start more actions', async () => {
  const f = fixture();
  const { reference } = await f.accept();
  f.google.notifyStaff = async () => {
    f.store.lease = { owner: 'new-worker', expires: f.clock.value + 180000 };
    return { id: 'possibly-sent-message' };
  };
  await f.service.processPending();
  assert.equal(f.store.actions.get(reference).staff.status, 'processing');
  assert.equal(f.store.actions.get(reference).confirmation.status, 'pending');
  assert.equal(f.store.events.filter(([event]) => event === 'finish').length, 0);
  assert.equal(f.store.lease.owner, 'new-worker');
});

test('Worker lease expiration during Google calls leaves mail for interrupted-send review', async () => {
  const f = fixture();
  const { reference } = await f.accept();
  f.google.notifyStaff = async () => { f.advance(180001); return { id: 'possibly-sent-message' }; };
  await f.service.processPending();
  assert.equal(f.store.actions.get(reference).staff.status, 'processing');
  assert.equal(f.store.actions.get(reference).confirmation.status, 'pending');
  assert.equal(f.store.events.filter(([event]) => event === 'finish').length, 0);
});

test('Worker renews after long operations before persisting success', async () => {
  const f = fixture({ maxActions: 3 });
  const { reference } = await f.accept();
  f.google.notifyStaff = async () => { f.advance(179999); return { id: 'staff-success' }; };
  await f.service.processPending();
  assert.ok(Object.values(f.store.actions.get(reference)).every(action => action.status === 'done'));
});

test('Worker stops when its final action write loses the ownership fence', async () => {
  const f = fixture();
  const { reference } = await f.accept();
  f.store.finishAction = async () => {
    f.store.lease = { owner: 'replacement-worker', expires: f.clock.value + 180000 };
    return false;
  };
  await f.service.processPending();
  assert.deepEqual(f.calls.map(call => call.kind), ['staff']);
  assert.equal(f.store.actions.get(reference).staff.status, 'processing');
  assert.equal(f.store.actions.get(reference).confirmation.status, 'pending');
  assert.equal(f.store.lease.owner, 'replacement-worker');
});

test('Worker durable-write failures stop processing and log no customer data', async () => {
  const f = fixture();
  const { reference } = await f.accept();
  f.store.finishAction = async () => { throw new Error('D1 private failure customer@example.com'); };
  assert.equal(await f.service.processPending(), 'retry');
  assert.deepEqual(f.calls.map(call => call.kind), ['staff']);
  assert.equal(f.store.actions.get(reference).staff.status, 'processing');
  assert.deepEqual(f.logs.map(JSON.parse), [{ event: 'contact_worker_failed' }]);
  assert.equal(f.store.lease, null);
});

test('Worker lease errors are sanitized and never release an unacquired lease', async () => {
  const f = fixture();
  f.store.acquireWorker = async () => { throw new Error('Private D1 details'); };
  await f.service.processPending();
  assert.deepEqual(f.logs.map(JSON.parse), [{ event: 'contact_worker_failed' }]);
  assert.equal(f.store.events.filter(([event]) => event === 'release').length, 0);
  assert.equal(f.calls.length, 0);
});

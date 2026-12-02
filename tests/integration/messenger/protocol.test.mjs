import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMessengerWorker } from '../../../server/messenger/worker.mjs';
import { createConversation } from '../../../server/messenger/conversation.mjs';
import { normalizeEvents, verifySignature, verifyChallenge } from '../../../server/messenger/webhook.mjs';
import { PAGE_ID, WINDOW_MS, configurationStatus } from '../../../server/messenger/config.mjs';
import { MessengerError } from '../../../server/messenger/errors.mjs';

const now = Date.parse('2026-12-02T17:00:00Z');
const psid = '123456789';
const secret = 'test-app-secret-32-characters-long';
const env = { MESSENGER_PAGE_ID: PAGE_ID, MESSENGER_APP_ID: '1195285190109115', MESSENGER_GRAPH_VERSION: 'v27.0', MESSENGER_APP_SECRET: secret,
  MESSENGER_VERIFY_TOKEN: 'test-verification-token', MESSENGER_ADMIN_SECRET: 'test-internal-secret-32-characters-long',
  MESSENGER_PAGE_ACCESS_TOKEN: 'test-page-token-32-characters-long', MESSENGER_DB: { prepare() {} }, MESSENGER_SEND_ENABLED: 'false' };
const event = (properties = {}) => ({ sender: { id: psid }, recipient: { id: PAGE_ID }, timestamp: now - 1000, message: { mid: 'm_one', text: 'START' }, ...properties });
const envelope = (...events) => ({ object: 'page', entry: [{ id: PAGE_ID, messaging: events }] });
async function signed(body) {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
  return { bytes, signature: `sha256=${signature}` };
}

test('webhook verification checks exact secret and HMAC covers the unmodified bytes', async () => {
  assert.equal(verifyChallenge(env, new URL('https://worker.example/webhooks/messenger?hub.mode=subscribe&hub.verify_token=test-verification-token&hub.challenge=12345')), '12345');
  assert.throws(() => verifyChallenge(env, new URL('https://worker.example/webhooks/messenger?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345')), /webhook_verification_failed/);
  const { bytes, signature } = await signed(envelope(event()));
  await verifySignature(bytes, signature, secret);
  await assert.rejects(verifySignature(new TextEncoder().encode('{}'), signature, secret), /signature_invalid/);
  await assert.rejects(verifySignature(bytes, 'sha1=invalid', secret), /signature_invalid/);
});

test('only the configured Page and user interactions establish eligibility; private free text is discarded', async () => {
  const events = await normalizeEvents(envelope(
    event(), event({ message: { mid: 'echo', is_echo: true, text: 'START' } }),
    event({ read: { watermark: now } }), event({ delivery: { mids: ['m_one'] } }),
    event({ timestamp: now + 120000 }), event({ recipient: { id: '999' } }),
    event({ message: { mid: 'private', text: 'A private medical or personal message', quick_reply: { payload: 'unrecognized-private-value' } } }),
  ), { now });
  assert.equal(events.length, 2);
  assert.equal(events[0].text, 'START');
  assert.equal(events[1].text, '');
  assert.equal(events[1].payload, '');
  assert.equal(events[0].id, (await normalizeEvents(envelope(event()), { now }))[0].id);
  assert.equal((await normalizeEvents(envelope(event({ message: { mid: 'stop', text: '  إلغاء   الاشتراك  ' } })), { now }))[0].unsubscribe, true);
  await assert.rejects(normalizeEvents({ object: 'page', entry: [{ id: '999', messaging: [] }] }, { now }), /page_mismatch/);
});

test('invalid signatures never reach storage and durable ingestion survives queue wake-up failure', async () => {
  const calls = { durable: 0, queue: 0 };
  const store = { async createInboxEvents(events) { calls.durable++; assert.equal(events.length, 1); return { createdIds: events.map(item => item.id) }; } };
  const worker = createMessengerWorker({ storeFactory: () => store, now: () => now, logger: { error() {} } });
  const { bytes, signature } = await signed(envelope(event()));
  const make = signature => new Request('https://worker.example/webhooks/messenger', { method: 'POST', body: bytes, headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signature } });
  const settings = { ...env, MESSENGER_QUEUE: { async send() { calls.queue++; throw new Error('queue temporarily unavailable'); } } };
  assert.equal((await worker.fetch(make('sha256=' + '0'.repeat(64)), settings)).status, 403);
  assert.equal(calls.durable, 0);
  const background = [];
  const response = await worker.fetch(make(signature), settings, { waitUntil(task) { background.push(task); } });
  assert.equal(response.status, 200);
  await Promise.all(background);
  assert.equal(calls.durable, 1);
  assert.equal(calls.queue, 1);
  assert.deepEqual(await response.json(), { received: true });
});

test('webhook HMAC and Page rejections log only fixed code/status metadata without private request data', async () => {
  const logs = [];
  let storageCalls = 0;
  const worker = createMessengerWorker({ storeFactory() { storageCalls++; throw new Error('must not access'); }, now: () => now, logger: { error(value) { logs.push(JSON.parse(value)); } } });
  const privateText = 'private-body-must-not-be-logged';
  const privateHeader = 'private-header-must-not-be-logged';
  const body = envelope(event({ message: { mid: 'private-mid-must-not-be-logged', text: privateText } }));
  const valid = await signed(body);
  const invalidSignature = 'sha256=' + '0'.repeat(64);
  const make = (bytes, signature) => new Request('https://worker.example/webhooks/messenger', { method: 'POST', body: bytes,
    headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signature, 'X-Private-Test': privateHeader } });
  assert.equal((await worker.fetch(make(valid.bytes, invalidSignature), env)).status, 403);
  const wrongPage = await signed({ ...body, entry: [{ ...body.entry[0], id: '999' }] });
  assert.equal((await worker.fetch(make(wrongPage.bytes, wrongPage.signature), env)).status, 403);
  assert.deepEqual(logs, [
    { event: 'messenger_webhook_rejected', code: 'messenger_signature_invalid', status: 403 },
    { event: 'messenger_webhook_rejected', code: 'messenger_page_mismatch', status: 403, pageEnvelope: 'other_page' },
  ]);
  assert.equal(storageCalls, 0);
  const serialized = JSON.stringify(logs);
  for (const privateValue of [privateText, privateHeader, psid, valid.signature, wrongPage.signature, invalidSignature, secret, 'worker.example']) assert.equal(serialized.includes(privateValue), false);
});

test('verified webhook rejection classifies only fixed Page envelope enums without logging IDs or payloads', async () => {
  const privateText = 'private-envelope-body-must-not-be-logged';
  const base = envelope(event({ message: { mid: 'private-event-id', text: privateText } }));
  const cases = [
    { body: { ...base, entry: [{ ...base.entry[0], id: 0 }] }, kind: 'fixture_zero', code: 'messenger_page_mismatch', status: 403 },
    { body: { ...base, object: 'invalid' }, kind: 'intended_page', code: 'messenger_invalid_webhook', status: 400 },
    { body: { ...base, entry: [base.entry[0], { ...base.entry[0], id: '0' }] }, kind: 'other_page', code: 'messenger_page_mismatch', status: 403 },
    { body: { object: 'page', entry: null }, kind: 'invalid', code: 'messenger_invalid_webhook', status: 400 },
  ];
  for (const item of cases) {
    const logs = [];
    const worker = createMessengerWorker({ now: () => now, logger: { error(value) { logs.push(JSON.parse(value)); } }, storeFactory() { throw new Error('must not access'); } });
    const { bytes, signature } = await signed(item.body);
    const response = await worker.fetch(new Request('https://worker.example/webhooks/messenger', { method: 'POST', body: bytes,
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signature, 'X-Private-Test': privateText } }), env);
    assert.equal(response.status, item.status);
    assert.deepEqual(logs, [{ event: 'messenger_webhook_rejected', code: item.code, status: item.status, pageEnvelope: item.kind }]);
    const serialized = JSON.stringify(logs);
    for (const value of [PAGE_ID, psid, privateText, signature, 'private-event-id', secret]) assert.equal(serialized.includes(value), false);
  }
});

test('rejection diagnostics stay on POST webhooks and require an exact allowlisted error/status pair', async () => {
  const logs = [];
  let failure = new MessengerError('unlisted_private_error', 403);
  const worker = createMessengerWorker({ storeFactory() { throw failure; }, now: () => now, logger: { error(value) { logs.push(JSON.parse(value)); } } });
  assert.equal((await worker.fetch(new Request('https://worker.example/webhooks/messenger?hub.mode=subscribe&hub.verify_token=private-query-must-not-be-logged&hub.challenge=1'), env)).status, 403);
  assert.equal((await worker.fetch(new Request('https://worker.example/internal/admin/contacts'), env)).status, 403);
  assert.equal((await worker.fetch(new Request('https://worker.example/other', { method: 'POST' }), env)).status, 404);
  const { bytes, signature } = await signed(envelope(event()));
  const make = () => new Request('https://worker.example/webhooks/messenger', { method: 'POST', body: bytes, headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signature } });
  assert.equal((await worker.fetch(make(), env)).status, 403);
  failure = new MessengerError('signature_invalid', 400);
  assert.equal((await worker.fetch(make(), env)).status, 400);
  assert.deepEqual(logs, []);
});

test('webhook acknowledges after durable commit without waiting for a stalled queue', async () => {
  let finish;
  const stalled = new Promise(resolve => { finish = resolve; });
  const worker = createMessengerWorker({ storeFactory: () => ({ async createInboxEvents(events) { return { createdIds: events.map(item => item.id) }; } }), now: () => now });
  const { bytes, signature } = await signed(envelope(event()));
  const tasks = [];
  const response = await worker.fetch(new Request('https://worker.example/webhooks/messenger', { method: 'POST', body: bytes, headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signature } }),
    { ...env, MESSENGER_QUEUE: { send: () => stalled } }, { waitUntil(task) { tasks.push(task); } });
  assert.equal(response.status, 200);
  finish(); await Promise.all(tasks);
});

test('internal admin authentication happens before any database access and health exposes no secret', async () => {
  let reads = 0;
  const worker = createMessengerWorker({ storeFactory() { reads++; throw new Error('must not access'); }, logger: { error() {} } });
  const denied = await worker.fetch(new Request('https://worker.example/internal/admin/contacts'), env);
  assert.equal(denied.status, 403);
  assert.equal(reads, 0);
  const health = await worker.fetch(new Request('https://worker.example/health'), env);
  const text = await health.text();
  assert.equal(text.includes(secret), false);
  assert.equal(text.includes('test-page-token'), false);
  assert.equal(configurationStatus({ ...env, MESSENGER_DAILY_SEND_LIMIT: '5000' }).dailySendLimit, 0);
});

test('the provider connection check is an authenticated read with no accepted target overrides', async () => {
  let calls = 0;
  const report = { pageVerified: true, appSubscribed: true, requiredFieldsSubscribed: true };
  const worker = createMessengerWorker({ storeFactory: () => ({}), connectionCheck: async settings => {
    assert.equal(settings, env); calls++; return report;
  } });
  const endpoint = 'https://worker.example/internal/admin/connection';
  const headers = { Authorization: `Bearer ${env.MESSENGER_ADMIN_SECRET}` };
  assert.equal((await worker.fetch(new Request(endpoint), env)).status, 403);
  assert.equal((await worker.fetch(new Request(endpoint + '?url=https://other.example', { headers }), env)).status, 400);
  assert.equal((await worker.fetch(new Request(endpoint, { method: 'POST', headers }), env)).status, 405);
  assert.equal(calls, 0);
  const response = await worker.fetch(new Request(endpoint, { headers }), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), report);
  assert.equal(calls, 1);
});

function conversationFixture() {
  const calls = { confirms: [], subscribed: [], unsubscribed: [], responses: [], removed: [] };
  let status = 'subscribed';
  const store = {
    async getContact() { return { status }; },
    async listTemplates() { return []; },
    async subscribeContact(value) { calls.subscribed.push(value); status = 'subscribed'; },
    async confirmTopic(value) { calls.confirms.push(value); },
    async unsubscribeContact(value) { calls.unsubscribed.push(value); status = 'unsubscribed'; },
    async removeTopic(value) { calls.removed.push(value); },
    async enqueueResponse(value) { calls.responses.push(value); return { id: 'outbox-id' }; },
  };
  return { calls, engine: createConversation({ store, now: () => now }), input: (value = {}) => ({ id: 'event-id', pageId: PAGE_ID, psid, eventAt: now - 1000, kind: 'message', ...value }) };
}

test('topic selection asks for consent; only explicit confirmation writes a topic and stable evidence', async () => {
  const { engine, input, calls } = conversationFixture();
  await engine.process(input({ payload: 'RAYAN:TOPIC:episodes:v1' }));
  assert.equal(calls.confirms.length, 0);
  assert.match(calls.responses.at(-1).message.text, /هل توافقون/);
  await engine.process(input({ payload: 'RAYAN:MENU:v1' }));
  assert.equal(calls.confirms.length, 0);
  await engine.process(input({ payload: 'RAYAN:CONFIRM:episodes:v1' }));
  assert.equal(calls.confirms.length, 1);
  assert.equal(calls.confirms[0].topic, 'episodes');
  assert.equal(calls.confirms[0].eventId, 'event-id');
  assert.equal(calls.responses.at(-1).dedupeKey, 'reply:event-id');
  assert.equal(calls.responses.at(-1).reason, 'reply');
});

test('unsubscribe suppresses unrelated messages; explicit reentry has no automatic topic confirmation', async () => {
  const { engine, input, calls } = conversationFixture();
  await engine.process(input({ text: 'STOP' }));
  assert.equal(calls.responses.at(-1).reason, 'optout_ack');
  const count = calls.responses.length;
  await engine.process(input({ text: 'random' }));
  assert.equal(calls.responses.length, count);
  await engine.process(input({ text: 'اشتراك' }));
  assert.equal(calls.subscribed.length, 1);
  assert.equal(calls.confirms.length, 0);
  assert.equal(calls.responses.at(-1).message.quick_replies.length, 7);
  await engine.process(input({ text: 'START', eventAt: now - WINDOW_MS - 1 }));
  assert.equal(calls.subscribed.length, 1);
});

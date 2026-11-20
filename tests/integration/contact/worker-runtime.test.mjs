import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { D1ContactStore } from '../../../server/contact/d1-store.mjs';

const require = createRequire(import.meta.url);
const { build } = require('esbuild');
const { Miniflare, convertV4MiniflareOptions } = require('miniflare');
const { unstable_splitSqlQuery } = require('wrangler');

async function runtimeFixture(t, handleOutbound, { queues = false } = {}) {
  const directory = mkdtempSync(path.join(tmpdir(), 'rayan-contact-worker-runtime-'));
  const bundle = await build({
    entryPoints: ['server/contact/worker.mjs'], bundle: true, write: false,
    platform: 'neutral', external: ['node:*'], format: 'esm', target: 'es2022', logLevel: 'silent',
  });
  const outbound = [];
  const runtime = new Miniflare(convertV4MiniflareOptions({
    name: 'rayan-contact-runtime-test', modules: true, script: bundle.outputFiles[0].text,
    compatibilityDate: '2026-11-15', compatibilityFlags: ['nodejs_compat'],
    d1Databases: { CONTACT_DB: 'local-contact-runtime-test' }, d1Persist: directory,
    ...(queues ? {
      queueProducers: { CONTACT_QUEUE: 'local-contact-wakeups' },
      queueConsumers: { 'local-contact-wakeups': { maxBatchSize: 1, maxBatchTimeout: 0, maxRetries: 1 } },
    } : {}),
    cf: false, host: '127.0.0.1', port: 0,
    bindings: {
      CONTACT_ALLOWED_ORIGINS: 'https://rayanfm.net,https://www.rayanfm.net',
      GOOGLE_AUTHORIZED_EMAIL: 'rayanfm90.2@gmail.com',
      GOOGLE_CLIENT_ID: 'fake-test-client', GOOGLE_CLIENT_SECRET: 'fake-test-secret',
      GOOGLE_REFRESH_TOKEN: 'fake-test-refresh',
      CONTACT_CHALLENGE_SECRET: 'fake-local-challenge-secret-at-least-32-characters',
    },
    outboundService: async request => {
      outbound.push({ url: request.url, method: request.method });
      if (handleOutbound) return handleOutbound(request);
      return new Response('External network access is blocked in this test.', { status: 503 });
    },
  }));
  t.after(async () => { await runtime.dispose(); rmSync(directory, { recursive: true, force: true }); });
  const db = await runtime.getD1Database('CONTACT_DB');
  const migrations = new URL('../../../deployment/cloudflare/migrations/', import.meta.url);
  for (const name of readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
    const migration = readFileSync(new URL(name, migrations), 'utf8');
    await db.batch(unstable_splitSqlQuery(migration).map(sql => db.prepare(sql)));
  }
  return { runtime, db, outbound };
}

async function waitForActions(db, reference, complete) {
  const deadline = Date.now() + 10000;
  let actions;
  do {
    actions = (await db.prepare('SELECT kind,status,attempts,result_id,last_error FROM actions WHERE reference=? ORDER BY kind').bind(reference).all()).results;
    if (complete(actions)) return actions;
    await new Promise(resolve => setTimeout(resolve, 25));
  } while (Date.now() < deadline);
  assert.fail(`Queued work did not settle: ${JSON.stringify(actions)}`);
}

test('real workerd/D1 runtime saves and replays inquiries without invoking Google', { timeout: 30000 }, async t => {
  const { runtime, db, outbound } = await runtimeFixture(t);
  const health = await runtime.dispatchFetch('https://contact-runtime.example.com/api/health');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });
  const headers = { Origin: 'https://rayanfm.net', 'CF-Connecting-IP': '203.0.113.10' };
  const challenge = await runtime.dispatchFetch('https://contact-runtime.example.com/api/contact/challenge', { headers });
  assert.equal(challenge.status, 200);
  assert.equal(challenge.headers.get('Access-Control-Allow-Origin'), headers.Origin);
  const { token } = await challenge.json();
  assert.equal(typeof token, 'string');
  // Exercise the actual server-side minimum challenge age instead of patching
  // production code or supplying a bypass for the runtime test.
  await new Promise(resolve => setTimeout(resolve, 2100));
  const body = {
    category: 'general', name: 'Runtime Test Listener', email: 'runtime-test@example.com', phone: '',
    message: 'This isolated runtime inquiry is never delivered.', website: '',
    submissionId: crypto.randomUUID(), challengeToken: token,
  };
  const submit = data => runtime.dispatchFetch('https://contact-runtime.example.com/api/contact', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  const accepted = await submit(body);
  assert.equal(accepted.status, 202);
  const result = await accepted.json();
  assert.equal(result.success, true);
  assert.match(result.reference, /^RFM-\d{8}-[A-F\d]+$/);
  const replay = await submit({ ...body, challengeToken: 'lost-or-expired-token' });
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), result);
  assert.equal((await db.prepare('SELECT COUNT(*) AS total FROM inquiries').first()).total, 1);
  const actions = (await db.prepare('SELECT kind,status FROM actions ORDER BY kind').all()).results;
  assert.deepEqual(actions, [
    { kind: 'confirmation', status: 'pending' }, { kind: 'contact', status: 'pending' }, { kind: 'staff', status: 'pending' },
  ]);

  // Validate RETURNING, trigger visibility and fencing against D1's real API,
  // without starting cron processing or calling any external Google operation.
  let now = Date.now();
  const store = new D1ContactStore(db, { now: () => now });
  assert.equal(await store.acquireWorker('runtime-owner-a'), true);
  assert.ok(await store.beginAction(result.reference, 'staff', 'runtime-owner-a'));
  assert.equal(await store.acquireWorker('runtime-owner-b'), false);
  now += 180001;
  assert.equal(await store.finishAction(result.reference, 'staff', { status: 'done' }, 'runtime-owner-a'), false);
  assert.equal(await store.acquireWorker('runtime-owner-b'), true);
  assert.equal((await db.prepare("SELECT status FROM actions WHERE reference=? AND kind='staff'").bind(result.reference).first()).status, 'review');
  assert.equal(await store.releaseWorker('runtime-owner-b'), true);
  assert.deepEqual(outbound, []);
});

test('real workerd/D1 intake allows ten submissions per hour and twenty per day', { timeout: 30000 }, async t => {
  for (const scope of ['email', 'ip', 'both']) {
    await t.test(`${scope} limits reject only after the permitted submissions are saved`, async t => {
      const { db, outbound } = await runtimeFixture(t);
      let now = Date.UTC(2026, 10, 15, 12);
      const store = new D1ContactStore(db, { now: () => now });
      const accept = index => store.accept({
        category: 'general', name: 'Local Rate Limit Listener', phone: '',
        email: scope === 'ip' ? `runtime-rate-${index}@example.com` : 'runtime-rate@example.com',
        message: 'This local runtime submission never invokes an external API.',
      }, {
        submissionId: crypto.randomUUID(), payloadHash: `runtime-rate-${index}`,
        ipHash: scope === 'email' ? `runtime-rate-ip-${index}` : 'runtime-rate-ip',
        challengeNonce: crypto.randomUUID(),
      });
      const limited = error => error.status === 429 && error.code === 'rate_limited';
      for (let index = 0; index < 10; index++) assert.equal((await accept(index)).duplicate, false);
      await assert.rejects(accept(10), limited);
      assert.equal((await db.prepare('SELECT COUNT(*) AS total FROM inquiries').first()).total, 10);

      // Expire the first hourly window without expiring the daily window.
      now += 3600001;
      for (let index = 10; index < 20; index++) assert.equal((await accept(index)).duplicate, false);
      // A fresh hourly window isolates the daily limit from the hourly limit.
      now += 3600001;
      await assert.rejects(accept(20), limited);
      assert.equal((await db.prepare('SELECT COUNT(*) AS total FROM inquiries').first()).total, 20);
      assert.equal((await db.prepare('SELECT COUNT(*) AS total FROM actions').first()).total, 60);
      assert.equal((await db.prepare('SELECT COUNT(*) AS total FROM rate_events').first()).total, 60);
      assert.deepEqual(outbound, []);
    });
  }
});

test('real scheduled workerd processing drains one mocked Google action per tick exactly once', { timeout: 30000 }, async t => {
  const email = 'runtime-cron-test@example.com';
  const sent = [];
  const updated = [];
  const existing = {
    resourceName: 'people/runtime-existing', emailAddresses: [{ value: email }],
    metadata: { sources: [{ type: 'CONTACT', id: 'runtime-existing', etag: 'runtime-v1' }] },
    biographies: [{ value: 'Existing station note.', contentType: 'TEXT_PLAIN' }],
  };
  const json = data => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
  const { runtime, db, outbound } = await runtimeFixture(t, async request => {
    const url = new URL(request.url);
    if (request.url === 'https://oauth2.googleapis.com/token') {
      assert.equal(request.method, 'POST');
      const body = new URLSearchParams(await request.text());
      assert.equal(body.get('client_id'), 'fake-test-client');
      assert.equal(body.get('refresh_token'), 'fake-test-refresh');
      return json({ access_token: 'fake-runtime-access', expires_in: 3600, scope: 'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/contacts' });
    }
    assert.equal(request.headers.get('Authorization'), 'Bearer fake-runtime-access');
    if (request.url === 'https://openidconnect.googleapis.com/v1/userinfo') {
      return json({ email: 'rayanfm90.2@gmail.com', email_verified: true });
    }
    if (request.url === 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send') {
      assert.equal(request.method, 'POST');
      const body = await request.json();
      sent.push(Buffer.from(body.raw, 'base64url').toString('utf8'));
      return json({ id: `mock-runtime-message-${sent.length}` });
    }
    if (url.origin === 'https://people.googleapis.com' && url.pathname === '/v1/people/me/connections') {
      assert.equal(request.method, 'GET');
      return json({ connections: [existing] });
    }
    if (url.origin === 'https://people.googleapis.com' && url.pathname === '/v1/people/runtime-existing:updateContact') {
      assert.equal(request.method, 'PATCH');
      const body = await request.json();
      updated.push(body);
      assert.equal(url.searchParams.get('updatePersonFields'), 'biographies,birthdays');
      return json({ ...existing, ...body, metadata: { sources: [{ type: 'CONTACT', id: 'runtime-existing', etag: 'runtime-v2' }] } });
    }
    return new Response('Unexpected outbound requests are blocked.', { status: 503 });
  });
  const store = new D1ContactStore(db);
  const result = await store.accept({
    category: 'support', name: 'Runtime Cron Listener', email, phone: '',
    birthday: { day: 15, month: 6, year: 1990 },
    message: 'This fake local inquiry exercises the scheduled Google wrapper.',
  }, { submissionId: crypto.randomUUID(), payloadHash: 'runtime-cron-payload', ipHash: 'runtime-cron-ip', challengeNonce: 'runtime-cron-nonce' });
  const worker = await runtime.getWorker();
  const savedActions = async () => (await db.prepare('SELECT kind,status,attempts,result_id,last_error FROM actions WHERE reference=? ORDER BY kind').bind(result.reference).all()).results;
  const progression = async () => (await savedActions()).map(({ kind, status, attempts }) => [kind, status, attempts]);
  await worker.scheduled({ cron: '* * * * *' });
  assert.deepEqual(await progression(), [['confirmation', 'pending', 0], ['contact', 'pending', 0], ['staff', 'done', 1]]);
  assert.equal(outbound.length, 3);
  assert.equal(sent.length, 1);
  await worker.scheduled({ cron: '* * * * *' });
  assert.deepEqual(await progression(), [['confirmation', 'done', 1], ['contact', 'pending', 0], ['staff', 'done', 1]]);
  assert.equal(outbound.length, 6);
  assert.equal(sent.length, 2);
  await worker.scheduled({ cron: '* * * * *' });
  const actions = await savedActions();
  assert.deepEqual(actions, [
    { kind: 'confirmation', status: 'done', attempts: 1, result_id: 'mock-runtime-message-2', last_error: null },
    { kind: 'contact', status: 'done', attempts: 1, result_id: 'people/runtime-existing', last_error: null },
    { kind: 'staff', status: 'done', attempts: 1, result_id: 'mock-runtime-message-1', last_error: null },
  ]);
  assert.equal(sent.length, 2);
  assert.equal(updated.length, 1);
  assert.deepEqual(updated[0].biographies, [{ value: `Existing station note.\n\nReference number: ${result.reference}`, contentType: 'TEXT_PLAIN' }]);
  assert.deepEqual(updated[0].birthdays, [{ date: { day: 15, month: 6, year: 1990 } }]);
  assert.equal(updated[0].names, undefined);
  assert.equal(updated[0].phoneNumbers, undefined);
  assert.match(sent[0], /To: inquiries@rayanfm\.net/);
  assert.match(sent[0], /Reply-To: runtime-cron-test@example\.com/);
  assert.match(sent[1], /To: runtime-cron-test@example\.com/);
  assert.match(sent[1], /Reply-To: inquiries@rayanfm\.net/);
  const calls = outbound.length;
  assert.equal(calls, 10);
  for (const index of [0, 3, 6]) {
    assert.equal(outbound[index].url, 'https://oauth2.googleapis.com/token');
    assert.equal(outbound[index + 1].url, 'https://openidconnect.googleapis.com/v1/userinfo');
  }
  await worker.scheduled({ cron: '* * * * *' });
  assert.equal(outbound.length, calls);
  assert.equal(sent.length, 2);
});

function queuedGoogleMock({ beforeRequest = async () => {}, failContactRead = false, lookupPerson, createdResourceName = 'people/runtime-queue-created' } = {}) {
  const sent = [];
  const created = [];
  const updated = [];
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  let contactReads = 0;
  return {
    sent, created, updated,
    async handle(request) {
      await beforeRequest();
      if (request.url === 'https://oauth2.googleapis.com/token') {
        return json({ access_token: 'fake-queue-access', expires_in: 3600, scope: 'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/contacts' });
      }
      assert.equal(request.headers.get('Authorization'), 'Bearer fake-queue-access');
      if (request.url === 'https://openidconnect.googleapis.com/v1/userinfo') {
        return json({ email: 'rayanfm90.2@gmail.com', email_verified: true });
      }
      if (request.url === 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send') {
        sent.push(Buffer.from((await request.json()).raw, 'base64url').toString('utf8'));
        return json({ id: `mock-queue-message-${sent.length}` });
      }
      const url = new URL(request.url);
      if (url.origin === 'https://people.googleapis.com' && url.pathname.endsWith(':updateContact')) {
        assert.equal(request.method, 'PATCH');
        const body = await request.json();
        updated.push(body);
        return json({ ...body, resourceName: url.pathname.slice('/v1/'.length).replace(':updateContact', '') });
      }
      if (url.origin === 'https://people.googleapis.com' && url.pathname.startsWith('/v1/people/') && url.pathname !== '/v1/people/me/connections') {
        assert.equal(request.method, 'GET');
        if (lookupPerson) return lookupPerson(request);
        return new Response('Unexpected cached-person lookup is blocked.', { status: 503 });
      }
      if (url.origin === 'https://people.googleapis.com' && url.pathname === '/v1/people/me/connections') {
        contactReads++;
        if (failContactRead && contactReads === 1) return json({ error: { message: 'Mock Google outage' } }, 503);
        return json({ connections: [] });
      }
      if (url.origin === 'https://people.googleapis.com' && url.pathname === '/v1/people:createContact') {
        assert.equal(request.method, 'POST');
        created.push(await request.json());
        return json({ resourceName: createdResourceName });
      }
      return new Response('Unexpected outbound requests are blocked.', { status: 503 });
    },
  };
}

test('real workerd Queue drains a saved form promptly and duplicate wakeups do not repeat Google actions', { timeout: 30000 }, async t => {
  let db;
  const google = queuedGoogleMock({ beforeRequest: async () => {
    // Every mocked Google call must happen after durable intake, including the
    // first token request triggered by the HTTP handler's queue publication.
    assert.equal((await db.prepare('SELECT COUNT(*) AS total FROM inquiries').first()).total, 1);
  } });
  const fixture = await runtimeFixture(t, request => google.handle(request), { queues: true });
  ({ db } = fixture);
  const { runtime, outbound } = fixture;
  const headers = { Origin: 'https://rayanfm.net', 'CF-Connecting-IP': '203.0.113.11' };
  const challenge = await runtime.dispatchFetch('https://contact-runtime.example.com/api/contact/challenge', { headers });
  const { token } = await challenge.json();
  await new Promise(resolve => setTimeout(resolve, 2100));
  const body = {
    category: 'career', name: 'Queue Runtime Listener', email: 'runtime-queue@example.com', phone: '+12025550123',
    birthday: { day: 29, month: 2 },
    message: 'This local-only form uses a real Queue and mocked Google APIs.', website: '',
    submissionId: crypto.randomUUID(), challengeToken: token,
  };
  const submit = data => runtime.dispatchFetch('https://contact-runtime.example.com/api/contact', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  const accepted = await submit(body);
  assert.equal(accepted.status, 202);
  const result = await accepted.json();
  const actions = await waitForActions(db, result.reference, rows => rows.length === 3 && rows.every(row => row.status === 'done'));
  assert.deepEqual(actions.map(({ kind, attempts }) => [kind, attempts]), [['confirmation', 1], ['contact', 1], ['staff', 1]]);
  assert.equal(google.sent.length, 2);
  assert.equal(google.created.length, 1);
  assert.deepEqual(google.created[0], {
    names: [{ givenName: body.name }], emailAddresses: [{ value: body.email }], phoneNumbers: [{ value: body.phone }],
    biographies: [{ value: `Reference number: ${result.reference}`, contentType: 'TEXT_PLAIN' }],
    birthdays: [{ date: { day: 29, month: 2, year: 0 } }],
  });
  assert.match(google.sent[0], /To: inquiries@rayanfm\.net/);
  assert.match(google.sent[1], /To: runtime-queue@example\.com/);
  assert.match(google.sent[1], /Reply-To: inquiries@rayanfm\.net/);
  const calls = outbound.length;
  assert.equal((await submit({ ...body, challengeToken: 'expired-token' })).status, 200);
  const queue = await runtime.getQueueProducer('CONTACT_QUEUE');
  await queue.send({ type: 'contact-wakeup' });
  await queue.send({ type: 'contact-wakeup' });
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(outbound.length, calls);
  assert.equal(google.sent.length, 2);
  assert.equal(google.created.length, 1);
});

test('real Queue leaves a failed Contacts action retryable without repeating successful email actions', { timeout: 30000 }, async t => {
  const google = queuedGoogleMock({ failContactRead: true });
  const { runtime, db, outbound } = await runtimeFixture(t, request => google.handle(request), { queues: true });
  const store = new D1ContactStore(db);
  const result = await store.accept({
    category: 'support', name: 'Queue Retry Listener', email: 'runtime-queue-retry@example.com', phone: '',
    message: 'A mocked Contacts failure must leave both email actions successful.',
  }, { submissionId: crypto.randomUUID(), payloadHash: 'runtime-queue-retry', ipHash: 'runtime-queue-ip', challengeNonce: 'runtime-queue-nonce' });
  const queue = await runtime.getQueueProducer('CONTACT_QUEUE');
  await queue.send({ type: 'contact-wakeup' });
  const failed = await waitForActions(db, result.reference, rows => rows.length === 3 && rows.every(row => row.status === (row.kind === 'contact' ? 'failed' : 'done')));
  assert.deepEqual(failed.map(({ kind, attempts }) => [kind, attempts]), [['confirmation', 1], ['contact', 1], ['staff', 1]]);
  assert.equal(google.sent.length, 2);
  assert.equal(google.created.length, 0);
  const calls = outbound.length;
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(outbound.length, calls, 'A deferred failed action must not cause an immediate retry loop');

  // Bring only the failed local action forward, avoiding a real 30-second retry
  // wait while still exercising D1 claims and the production Queue consumer.
  await db.prepare("UPDATE actions SET available_at=0 WHERE reference=? AND kind='contact'").bind(result.reference).run();
  await queue.send({ type: 'contact-wakeup' });
  const retried = await waitForActions(db, result.reference, rows => rows.length === 3 && rows.every(row => row.status === 'done'));
  assert.deepEqual(retried.map(({ kind, attempts }) => [kind, attempts]), [['confirmation', 1], ['contact', 2], ['staff', 1]]);
  assert.equal(google.sent.length, 2);
  assert.equal(google.created.length, 1);
});

async function savedInquiry(store, email, marker) {
  return store.accept({
    category: 'general', name: 'Cached Contact Runtime Listener', email, phone: '',
    message: 'This isolated inquiry verifies a previously stored Google contact ID.',
  }, {
    submissionId: crypto.randomUUID(), payloadHash: `runtime-cached-${marker}`,
    ipHash: `runtime-cached-ip-${marker}`, challengeNonce: crypto.randomUUID(),
  });
}

async function seedCompletedContact(db, store, email, resourceName) {
  const previous = await savedInquiry(store, email, 'previous');
  await db.prepare(`UPDATE actions SET status='done', attempts=1,
    result_id=CASE WHEN kind='contact' THEN ? ELSE 'mock-previous-message' END,
    updated_at=? WHERE reference=?`).bind(resourceName, Date.now() - 1000, previous.reference).run();
  return previous;
}

test('real Queue replaces a deleted cached contact and verifies the replacement on the next inquiry', { timeout: 30000 }, async t => {
  const email = 'runtime-cached-contact@example.com';
  const lookups = [];
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  const google = queuedGoogleMock({
    createdResourceName: 'people/runtime-replacement',
    lookupPerson(request) {
      const url = new URL(request.url);
      lookups.push(url.pathname);
      if (url.pathname === '/v1/people/runtime-deleted') return json({ error: { code: 404 } }, 404);
      if (url.pathname === '/v1/people/runtime-replacement') return json({
        resourceName: 'people/runtime-replacement',
        metadata: { sources: [{ type: 'CONTACT', id: 'runtime-replacement', etag: 'runtime-v1' }] },
        emailAddresses: [{ value: email, metadata: { source: { type: 'CONTACT', id: 'runtime-replacement' } } }],
      });
      return new Response('Unexpected cached contact ID is blocked.', { status: 503 });
    },
  });
  const { runtime, db, outbound } = await runtimeFixture(t, request => google.handle(request), { queues: true });
  const store = new D1ContactStore(db);
  await seedCompletedContact(db, store, email, 'people/runtime-deleted');
  const result = await savedInquiry(store, email, 'replacement');
  const queue = await runtime.getQueueProducer('CONTACT_QUEUE');
  await queue.send({ type: 'contact-wakeup' });
  const replaced = await waitForActions(db, result.reference, rows => rows.length === 3 && rows.every(row => row.status === 'done'));
  assert.equal(replaced.find(row => row.kind === 'contact').result_id, 'people/runtime-replacement');
  assert.deepEqual(lookups, ['/v1/people/runtime-deleted']);
  assert.equal(google.created.length, 1);
  assert.equal(google.sent.length, 2);
  const calls = outbound.length;
  await queue.send({ type: 'contact-wakeup' });
  await queue.send({ type: 'contact-wakeup' });
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(outbound.length, calls);

  const next = await savedInquiry(store, email, 'reuse');
  await queue.send({ type: 'contact-wakeup' });
  const reused = await waitForActions(db, next.reference, rows => rows.length === 3 && rows.every(row => row.status === 'done'));
  assert.equal(reused.find(row => row.kind === 'contact').result_id, 'people/runtime-replacement');
  assert.deepEqual(lookups, ['/v1/people/runtime-deleted', '/v1/people/runtime-replacement']);
  assert.equal(google.created.length, 1, 'A verified replacement must be reused without creating another contact');
  assert.equal(google.updated.length, 1);
  assert.ok(google.updated[0].biographies[0].value.includes(`Reference number: ${next.reference}`));
  assert.equal(google.sent.length, 4);
  assert.equal(outbound.filter(call => new URL(call.url).pathname === '/v1/people/me/connections').length, 1);
});

test('real Queue keeps a cached-contact lookup outage retryable without creating a duplicate or repeating emails', { timeout: 30000 }, async t => {
  const email = 'runtime-cached-outage@example.com';
  let unavailable = true;
  const lookups = [];
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  const google = queuedGoogleMock({ lookupPerson(request) {
    const url = new URL(request.url);
    lookups.push(url.pathname);
    assert.equal(url.pathname, '/v1/people/runtime-known');
    if (unavailable) return json({ error: { code: 503 } }, 503);
    return json({
      resourceName: 'people/runtime-known', metadata: { sources: [{ type: 'CONTACT', id: 'runtime-known', etag: 'runtime-v1' }] },
      emailAddresses: [{ value: email, metadata: { source: { type: 'CONTACT', id: 'runtime-known' } } }],
    });
  } });
  const { runtime, db, outbound } = await runtimeFixture(t, request => google.handle(request), { queues: true });
  const store = new D1ContactStore(db);
  await seedCompletedContact(db, store, email, 'people/runtime-known');
  const result = await savedInquiry(store, email, 'outage');
  const queue = await runtime.getQueueProducer('CONTACT_QUEUE');
  await queue.send({ type: 'contact-wakeup' });
  const failed = await waitForActions(db, result.reference, rows => rows.length === 3 && rows.every(row => row.status === (row.kind === 'contact' ? 'failed' : 'done')));
  assert.deepEqual(failed.map(({ kind, attempts }) => [kind, attempts]), [['confirmation', 1], ['contact', 1], ['staff', 1]]);
  assert.equal(failed.find(row => row.kind === 'contact').last_error, 'google_http_503');
  assert.equal(google.sent.length, 2);
  assert.equal(google.created.length, 0);
  assert.equal(outbound.filter(call => new URL(call.url).pathname === '/v1/people/me/connections').length, 0);
  const calls = outbound.length;
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(outbound.length, calls);

  unavailable = false;
  await db.prepare("UPDATE actions SET available_at=0 WHERE reference=? AND kind='contact'").bind(result.reference).run();
  await queue.send({ type: 'contact-wakeup' });
  const recovered = await waitForActions(db, result.reference, rows => rows.length === 3 && rows.every(row => row.status === 'done'));
  assert.deepEqual(recovered.map(({ kind, attempts }) => [kind, attempts]), [['confirmation', 1], ['contact', 2], ['staff', 1]]);
  assert.equal(recovered.find(row => row.kind === 'contact').result_id, 'people/runtime-known');
  assert.deepEqual(lookups, ['/v1/people/runtime-known', '/v1/people/runtime-known']);
  assert.equal(google.sent.length, 2);
  assert.equal(google.created.length, 0);
  assert.equal(outbound.filter(call => new URL(call.url).pathname === '/v1/people/me/connections').length, 0);
});

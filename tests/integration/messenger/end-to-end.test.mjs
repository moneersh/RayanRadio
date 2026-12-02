import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { MessengerStore } from '../../../server/messenger/store.mjs';
import { createMessengerWorker } from '../../../server/messenger/worker.mjs';
import { createMessengerDelivery } from '../../../server/messenger/delivery.mjs';
import { createConversation } from '../../../server/messenger/conversation.mjs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { csrfToken } from '../../../server/cms/auth.mjs';
import { PAGE_ID } from '../../../server/messenger/config.mjs';

function d1(sqlite) {
  const statement = (sql, values = []) => ({
    bind: (...args) => statement(sql, args),
    async first() { const row = sqlite.prepare(sql).get(...values); return row ? { ...row } : null; },
    async all() { return { results: sqlite.prepare(sql).all(...values).map(row => ({ ...row })) }; },
    async run() { const prepared = sqlite.prepare(sql); if (prepared.columns().length) return { results: prepared.all(...values).map(row => ({ ...row })), meta: { changes: 0 } }; const value = prepared.run(...values); return { meta: { changes: Number(value.changes) } }; },
  });
  return { prepare: sql => statement(sql), async batch(items) { sqlite.exec('BEGIN'); try { const results = []; for (const item of items) results.push(await item.run()); sqlite.exec('COMMIT'); return results; } catch (error) { sqlite.exec('ROLLBACK'); throw error; } } };
}

test('signed webhook → durable queue → Arabic consent → protected CMS campaign → STOP → deletion', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../../../deployment/messenger/migrations/0001_messenger.sql', import.meta.url), 'utf8'));
  let clock = Date.parse('2026-12-02T18:00:00Z');
  const now = () => clock;
  let sequence = 0;
  const store = new MessengerStore(d1(sqlite), { now, pageId: PAGE_ID, erasureSecret: 'test-internal-secret-32-characters-long', idFactory: () => `job-${++sequence}` });
  const queued = [], provider = [];
  const env = {
    MESSENGER_PAGE_ID: PAGE_ID, MESSENGER_APP_ID: '1195285190109115', MESSENGER_GRAPH_VERSION: 'v27.0', MESSENGER_DB: {},
    MESSENGER_APP_SECRET: 'test-app-secret-32-characters-long', MESSENGER_VERIFY_TOKEN: 'test-verification-token',
    MESSENGER_ADMIN_SECRET: 'test-internal-secret-32-characters-long', MESSENGER_PAGE_ACCESS_TOKEN: 'test-page-token-32-characters-long',
    MESSENGER_SEND_ENABLED: 'true', MESSENGER_DAILY_SEND_LIMIT: '200',
    MESSENGER_QUEUE: { async send(body) { queued.push(body); }, async sendBatch(items) { queued.push(...items.map(item => item.body)); } },
  };
  const worker = createMessengerWorker({ storeFactory: () => store, now,
    conversationFactory: value => createConversation({ store: value, now }),
    deliveryFactory: value => createMessengerDelivery({ store: value, now, fetchImpl: async (_url, options) => {
      const body = JSON.parse(options.body); provider.push(body); return Response.json({ recipient_id: body.recipient.id, message_id: `mid-${provider.length}` });
    } }), logger: { error() {} },
  });
  async function drain() {
    for (let count = 0; queued.length && count < 100; count++) {
      const body = queued.shift(); let acknowledged = false;
      await worker.queue({ messages: [{ body, ack() { acknowledged = true; }, retry() { throw new Error('unexpected queue retry'); } }] }, env);
      assert.equal(acknowledged, true);
    }
    assert.equal(queued.length, 0);
  }
  async function incoming({ text, payload, mid = `in-${++sequence}`, drainQueue = true }) {
    clock += 100;
    const bytes = new TextEncoder().encode(JSON.stringify({ object: 'page', entry: [{ id: PAGE_ID, messaging: [{ sender: { id: '123456789' }, recipient: { id: PAGE_ID }, timestamp: clock,
      message: { mid, ...(text ? { text } : {}), ...(payload ? { quick_reply: { payload } } : {}) } }] }] }));
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.MESSENGER_APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const signature = Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
    const tasks = [];
    const response = await worker.fetch(new Request('https://worker.example/webhooks/messenger', { method: 'POST', body: bytes,
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': `sha256=${signature}` } }), env, { waitUntil(task) { tasks.push(task); } });
    assert.equal(response.status, 200, await response.text());
    await Promise.all(tasks);
    if (drainQueue) await drain();
    return mid;
  }
  const identity = { email: 'rayanfm90.2@gmail.com', sub: 'test-manager', token: 'test-cms-access-token' };
  const cmsEnv = { CMS_DB: {}, CMS_CSRF_SECRET: 'test-csrf-secret-32-characters-long', MESSENGER_ADMIN_SECRET: env.MESSENGER_ADMIN_SECRET,
    MESSENGER_SERVICE: { fetch: request => worker.fetch(request, env) } };
  const cms = createCmsWorker({ authenticate: async () => identity, storeFactory: () => ({ async consumeWriteRate() {} }), logger: { error() {} } });
  const token = await csrfToken(identity, cmsEnv);
  async function admin(path, method = 'GET', body) {
    const response = await cms.fetch(new Request(`https://admin.rayanfm.net/api/admin/messenger${path}`, { method,
      headers: { Origin: 'https://admin.rayanfm.net', 'Content-Type': 'application/json', 'X-CSRF-Token': token },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body || {}) }),
    }), cmsEnv);
    const result = await response.json(); assert.equal(response.status, 200, JSON.stringify(result)); return result;
  }
  await incoming({ text: 'START' });
  assert.equal(provider.at(-1).message.quick_replies.length, 7);
  const contacts = await admin('/contacts');
  assert.deepEqual(contacts.contacts[0].topics, []);
  await incoming({ payload: 'RAYAN:TOPIC:weekly:v1' });
  assert.match(provider.at(-1).message.text, /هل توافقون/);
  assert.deepEqual((await admin('/contacts')).contacts[0].topics, []);
  const confirmed = await incoming({ payload: 'RAYAN:CONFIRM:weekly:v1' });
  assert.deepEqual((await admin('/contacts')).contacts[0].topics, ['weekly']);
  const count = provider.length;
  await incoming({ payload: 'RAYAN:CONFIRM:weekly:v1', mid: confirmed });
  assert.equal(provider.length, count);
  const status = await admin('/status');
  assert.equal(status.stats.contacts, 1);
  assert.equal(status.stats.topics.weekly, 1);
  const campaign = await admin('/campaigns', 'POST', { name: 'نشرة اختبار', topic: 'weekly', text: 'أخبار ريان FM', url: 'https://rayanfm.net/' });
  const preview = await admin(`/campaigns/${campaign.id}/preview`, 'POST');
  assert.equal(preview.eligibleCount, 1); assert.equal(preview.excludedCount, 0);
  assert.equal((await admin(`/campaigns/${campaign.id}/approve`, 'POST', { expectedRevision: campaign.revision })).status, 'scheduled');
  await worker.scheduled({}, env); await drain();
  assert.equal(provider.at(-1).messaging_type, 'UPDATE');
  assert.equal((await admin('/campaigns')).campaigns[0].counts.sent, 1);
  const future = await admin('/campaigns', 'POST', { name: 'إيقاف قبل الإرسال', topic: 'weekly', text: 'اختبار' });
  await admin(`/campaigns/${future.id}/approve`, 'POST', { expectedRevision: future.revision });
  await worker.scheduled({}, env); // Its queued campaign must lose eligibility as soon as STOP is ingested.
  const sends = provider.length;
  await incoming({ text: 'STOP', drainQueue: false });
  assert.equal((await admin('/contacts')).contacts[0].status, 'unsubscribed');
  assert.deepEqual((await admin('/contacts')).contacts[0].topics, []);
  await drain();
  assert.equal(provider.length, sends + 1); // Only the direct opt-out acknowledgement.
  assert.match(provider.at(-1).message.text, /تم إلغاء اشتراككم/);
  assert.equal(provider.at(-1).messaging_type, 'RESPONSE');
  const id = (await admin('/contacts')).contacts[0].id;
  await admin(`/contacts/${id}`, 'DELETE');
  assert.equal((await admin('/contacts')).contacts.length, 0);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM messenger_consent_events').get().n, 0);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM messenger_webhook_events').get().n, 0);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM messenger_outbox').get().n, 0);
  sqlite.close();
});

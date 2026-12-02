import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { MessengerStore, MESSENGER_WINDOW_MS } from '../../../server/messenger/store.mjs';
import {
  createMessengerDelivery,
  messengerSendConfiguration,
} from '../../../server/messenger/delivery.mjs';

const pageId = '160133870515753',
  psid = '100001',
  actor = 'manager@example.test';
const migration = readFileSync(
  new URL('../../../deployment/messenger/migrations/0001_messenger.sql', import.meta.url),
  'utf8',
);
function d1(sqlite) {
  let queries = 0;
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    async first() {
      queries++;
      const row = sqlite.prepare(sql).get(...args);
      return row ? { ...row } : null;
    },
    async all() {
      queries++;
      return {
        results: sqlite
          .prepare(sql)
          .all(...args)
          .map((row) => ({ ...row })),
      };
    },
    async run() {
      queries++;
      const prepared = sqlite.prepare(sql);
      if (prepared.columns().length)
        return { results: prepared.all(...args).map((row) => ({ ...row })), meta: { changes: 0 } };
      const result = prepared.run(...args);
      return { results: [], meta: { changes: Number(result.changes) } };
    },
  });
  return {
    prepare: (sql) => statement(sql),
    async batch(items) {
      sqlite.exec('BEGIN');
      try {
        const result = [];
        for (const item of items) result.push(await item.run());
        sqlite.exec('COMMIT');
        return result;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
    count: () => queries,
    reset: () => {
      queries = 0;
    },
  };
}
function setup() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(migration);
  const db = d1(sqlite);
  let time = Date.UTC(2026, 11, 2, 18),
    sequence = 0,
    mode = 'ok';
  const calls = [];
  const store = new MessengerStore(db, {
    now: () => time,
    idFactory: () => `id-${++sequence}`,
    erasureSecret: 'fixture-erasure-secret-more-than-32-characters',
  });
  const env = {
    MESSENGER_PAGE_ID: pageId,
    MESSENGER_GRAPH_VERSION: 'v27.0',
    MESSENGER_PAGE_ACCESS_TOKEN: 'fixture-private-page-token',
    MESSENGER_SEND_ENABLED: 'true',
    MESSENGER_DAILY_SEND_LIMIT: '200',
  };
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    const payload = JSON.parse(options.body);
    if (mode === 'network') throw new Error('may already have accepted fixture-private-page-token');
    if (mode === 'ambiguous') return new Response('<html>unknown outcome</html>', { status: 200 });
    if (mode === 'server')
      return Response.json(
        { error: { code: 2, message: env.MESSENGER_PAGE_ACCESS_TOKEN } },
        { status: 503 },
      );
    if (mode === 'throttle')
      return Response.json(
        { error: { code: 613, message: env.MESSENGER_PAGE_ACCESS_TOKEN } },
        { status: 429, headers: { 'Retry-After': '2' } },
      );
    if (mode === 'denied')
      return Response.json(
        { error: { code: 200, message: env.MESSENGER_PAGE_ACCESS_TOKEN } },
        { status: 403 },
      );
    return Response.json({ recipient_id: payload.recipient.id, message_id: `mid-${calls.length}` });
  };
  const delivery = createMessengerDelivery({ store, fetchImpl, now: () => time });
  const info = (extras = {}) => ({
    pageId,
    psid,
    eventAt: time,
    eventId: `event-${++sequence}`,
    ...extras,
  });
  const contact = async (extras = {}) => {
    const input = info(extras);
    await store.touchContact(input);
    return input;
  };
  const reply = async (extras = {}) => {
    const input = await contact(extras);
    return store.enqueueResponse({
      ...input,
      dedupeKey: `reply:${input.eventId}`,
      message: { text: 'أهلاً بكم' },
      ...extras,
    });
  };
  const row = (id) => ({ ...sqlite.prepare('SELECT * FROM messenger_outbox WHERE id=?').get(id) });
  return {
    sqlite,
    db,
    store,
    delivery,
    env,
    calls,
    info,
    contact,
    reply,
    row,
    now: () => time,
    advance: (ms) => {
      time += ms;
    },
    setMode: (value) => {
      mode = value;
    },
  };
}

test('bulk webhook intake is atomic, bounded and idempotent; STOP is applied before queue processing', async () => {
  const c = setup(),
    events = Array.from({ length: 100 }, (_, i) => ({
      id: `mid-${i}`,
      pageId,
      psid: String(200000 + i),
      eventAt: c.now() - 100,
      kind: 'message',
      text: '',
      payload: '',
    }));
  c.db.reset();
  const created = await c.store.createInboxEvents(events);
  assert.equal(created.createdIds.length, 100);
  assert.equal(c.db.count(), 7);
  const prior = c.sqlite
    .prepare('SELECT revision,last_interaction_at FROM messenger_contacts WHERE psid=?')
    .get('200000');
  assert.deepEqual(await c.store.createInboxEvents(events), { createdIds: [] });
  assert.deepEqual(
    c.sqlite
      .prepare('SELECT revision,last_interaction_at FROM messenger_contacts WHERE psid=?')
      .get('200000'),
    prior,
  );
  const input = c.info();
  await c.store.confirmTopic({ ...input, topic: 'weekly' });
  const job = await c.reply();
  c.advance(10);
  const stop = { ...c.info(), id: 'stop-1', kind: 'message', text: 'stop', unsubscribe: true };
  await c.store.createInboxEvents([stop]);
  assert.equal((await c.store.getContact({ pageId, psid })).status, 'unsubscribed');
  assert.deepEqual((await c.store.getContact({ pageId, psid })).topics, []);
  assert.equal(c.row(job.id).status, 'skipped');
  await assert.rejects(
    c.store.createInboxEvents([
      { ...events[0], id: 'new-valid' },
      { ...events[1], id: 'future', eventAt: c.now() + 1 },
    ]),
    { code: 'messenger_invalid_event' },
  );
  assert.equal(
    c.sqlite.prepare("SELECT COUNT(*) n FROM messenger_webhook_events WHERE id='new-valid'").get()
      .n,
    0,
  );
});

test('newer START and consent survive delayed STOP; old confirmation cannot resurrect an opt-out', async () => {
  const c = setup(),
    first = c.info();
  await c.store.confirmTopic({ ...first, topic: 'breaking_news' });
  c.advance(1000);
  const stop = c.info();
  await c.store.unsubscribeContact(stop);
  assert.equal(await c.store.confirmTopic({ ...first, topic: 'weekly' }), false);
  c.advance(1000);
  const start = c.info();
  await c.store.subscribeContact(start);
  c.advance(10);
  await c.store.confirmTopic({ ...c.info(), topic: 'episodes' });
  await c.store.unsubscribeContact(stop);
  const contact = await c.store.getContact({ pageId, psid });
  assert.equal(contact.status, 'subscribed');
  assert.deepEqual(contact.topics, ['episodes']);
  assert.equal(await c.store.confirmTopic({ ...stop, topic: 'weekly' }), false);
  assert.equal(
    c.sqlite
      .prepare("SELECT COUNT(*) n FROM messenger_consent_events WHERE action='unsubscribe'")
      .get().n,
    1,
  );
  const event = c.info();
  await c.store.confirmTopic({ ...event, topic: 'weekly' });
  await c.store.confirmTopic({ ...event, topic: 'weekly' });
  assert.equal(
    c.sqlite
      .prepare('SELECT COUNT(*) n FROM messenger_consent_events WHERE id=?')
      .get(`confirm:${event.eventId}:weekly`).n,
    1,
  );
});

test('processed inbox erases command content; failed processing does not erase unrelated preferences', async () => {
  const c = setup(),
    input = { ...c.info(), id: 'incoming', kind: 'postback', payload: 'RAYAN_CONFIRM_weekly' };
  await c.store.createInboxEvent(input);
  const claim = await c.store.claimInboxEvent(input.id);
  assert.equal(claim.payload, input.payload);
  assert.equal(await c.store.claimInboxEvent(input.id), null);
  await c.store.completeInboxEvent(input.id);
  assert.equal(
    c.sqlite.prepare('SELECT command_json FROM messenger_webhook_events WHERE id=?').get(input.id)
      .command_json,
    '{}',
  );
  assert.equal(await c.store.claimInboxEvent(input.id), null);
  const templates = await c.store.listTemplates();
  assert.ok(templates.find((item) => item.id === 'welcome').text.includes('\n'));
  assert.ok(!templates.find((item) => item.id === 'welcome').text.includes('\\n'));
});

test('delivery is disabled by default and fixed to the authorized Page/version', async () => {
  const c = setup(),
    job = await c.reply();
  delete c.env.MESSENGER_SEND_ENABLED;
  assert.equal((await c.delivery.deliverOutbox(job.id, c.env)).code, 'sending_disabled');
  assert.equal(c.row(job.id).attempt_count, 0);
  assert.equal(c.calls.length, 0);
  c.env.MESSENGER_SEND_ENABLED = 'true';
  c.env.MESSENGER_PAGE_ID = '999';
  assert.equal((await c.delivery.deliverOutbox(job.id, c.env)).code, 'sending_not_configured');
  assert.equal(c.calls.length, 0);
});

test('private test recipient mode sends only to exact allowlisted recipients and exposes no identifiers', async () => {
  const c = setup();
  c.env.MESSENGER_TEST_RECIPIENTS = ` ${psid},100005 `;
  const allowed = await c.reply(),
    excluded = await c.reply({ psid: '100002' });
  assert.equal((await c.delivery.deliverOutbox(allowed.id, c.env)).status, 'sent');
  assert.equal((await c.delivery.deliverOutbox(excluded.id, c.env)).code, 'test_recipient_only');
  assert.equal(c.row(excluded.id).status, 'skipped');
  assert.equal(c.calls.length, 1);
  const config = messengerSendConfiguration(c.env);
  assert.equal(config.testMode, true);
  assert.equal(JSON.stringify(config).includes(psid), false);
  assert.equal(JSON.stringify(config).includes('100005'), false);
});

test('malformed nonempty test recipient settings fail closed before claiming or sending', async () => {
  for (const value of [' ', '123,', '123,,456', 'abc', 123]) {
    const c = setup(),
      job = await c.reply();
    c.env.MESSENGER_TEST_RECIPIENTS = value;
    assert.equal(messengerSendConfiguration(c.env).testMode, true);
    assert.equal(messengerSendConfiguration(c.env).configured, false);
    assert.equal((await c.delivery.deliverOutbox(job.id, c.env)).code, 'sending_not_configured');
    assert.equal(c.row(job.id).attempt_count, 0);
    assert.equal(c.calls.length, 0);
  }
});

test('concurrent duplicate queue delivery sends once with Bearer credentials and no token URL', async () => {
  const c = setup(),
    job = await c.reply();
  const results = await Promise.all([
    c.delivery.deliverOutbox(job.id, c.env),
    c.delivery.deliverOutbox(job.id, c.env),
  ]);
  assert.equal(results.filter((item) => item.status === 'sent').length, 1);
  assert.equal(c.calls.length, 1);
  assert.equal(c.row(job.id).status, 'sent');
  const call = c.calls[0];
  assert.equal(call.url, `https://graph.facebook.com/v27.0/${pageId}/messages`);
  assert.equal(call.options.headers.Authorization, `Bearer ${c.env.MESSENGER_PAGE_ACCESS_TOKEN}`);
  assert.equal(call.options.redirect, 'manual');
  assert.equal(JSON.parse(call.options.body).messaging_type, 'RESPONSE');
  assert.equal(call.url.includes(c.env.MESSENGER_PAGE_ACCESS_TOKEN), false);
});

test('exact 24-hour cutoff is closed; receipts and old delayed responses do not extend eligibility', async () => {
  const c = setup(),
    job = await c.reply();
  c.advance(MESSENGER_WINDOW_MS);
  assert.equal((await c.delivery.deliverOutbox(job.id, c.env)).code, 'window_closed');
  assert.equal(c.calls.length, 0);
  const active = setup(),
    old = await active.reply();
  active.advance(1);
  await active.store.unsubscribeContact(active.info());
  active.advance(1);
  await active.store.subscribeContact(active.info());
  active.sqlite.prepare("UPDATE messenger_outbox SET status='pending' WHERE id=?").run(old.id);
  assert.equal(
    (await active.delivery.deliverOutbox(old.id, active.env)).code,
    'superseded_by_optout',
  );
  assert.equal(active.calls.length, 0);
});

test('only a fresh explicit opt-out acknowledgement bypasses native opt-out, and never for campaigns', async () => {
  const c = setup(),
    stop = await c.contact();
  await c.store.unsubscribeContact(stop);
  const ack = await c.store.enqueueResponse({
    ...stop,
    dedupeKey: 'ack',
    message: { text: 'تم إلغاء اشتراككم' },
    reason: 'optout_ack',
  });
  assert.equal((await c.delivery.deliverOutbox(ack.id, c.env)).status, 'sent');
  c.advance(1);
  const stale = await c.store.enqueueResponse({
    ...stop,
    dedupeKey: 'old-ack',
    message: { text: 'قديم' },
    reason: 'optout_ack',
  });
  await c.store.unsubscribeContact(c.info());
  assert.equal((await c.delivery.deliverOutbox(stale.id, c.env)).code, 'stale_optout_ack');
});

test('send-time recheck catches unsubscribe and deletion after budget reservation', async () => {
  for (const action of ['stop', 'delete']) {
    const c = setup(),
      job = await c.reply(),
      reserve = c.store.reserveDailyBudget.bind(c.store);
    c.store.reserveDailyBudget = async (limit) => {
      const result = await reserve(limit);
      if (action === 'stop') {
        c.advance(1);
        await c.store.unsubscribeContact(c.info());
      } else await c.store.deleteContact((await c.store.getContact({ pageId, psid })).id, actor);
      return result;
    };
    const result = await c.delivery.deliverOutbox(job.id, c.env);
    assert.equal(result.status, 'skipped');
    assert.equal(c.calls.length, 0);
  }
});

test('campaigns need explicit revision approval, bounded fanout, topic consent and live eligibility', async () => {
  const c = setup();
  for (let i = 0; i < 45; i++)
    await c.store.confirmTopic({ ...c.info({ psid: String(300000 + i) }), topic: 'weekly' });
  const draft = await c.store.draftCampaign(
    {
      name: 'النشرة',
      topic: 'weekly',
      text: 'أخبار ريان',
      url: 'https://rayanfm.net/news',
      scheduledAt: c.now(),
    },
    actor,
  );
  assert.equal((await c.store.previewCampaign(draft.id)).eligible, 45);
  await c.store.prepareDueCampaigns();
  assert.equal((await c.store.pendingOutboxIds()).length, 0);
  await assert.rejects(c.store.approveCampaign(draft.id, { expectedRevision: 0 }, actor), {
    code: 'messenger_revision_required',
  });
  await c.store.approveCampaign(draft.id, { expectedRevision: draft.revision }, actor);
  await assert.rejects(
    c.store.approveCampaign(draft.id, { expectedRevision: draft.revision }, actor),
    { code: 'messenger_revision_conflict' },
  );
  c.db.reset();
  await c.store.prepareDueCampaigns({ limit: 1, batchSize: 20 });
  assert.ok(c.db.count() <= 6);
  assert.equal(c.sqlite.prepare('SELECT COUNT(*) n FROM messenger_outbox').get().n, 20);
  await c.store.prepareDueCampaigns({ limit: 1, batchSize: 20 });
  await c.store.prepareDueCampaigns({ limit: 1, batchSize: 20 });
  assert.equal(c.sqlite.prepare('SELECT COUNT(*) n FROM messenger_outbox').get().n, 45);
  for (const row of c.sqlite.prepare('SELECT id,psid FROM messenger_outbox').all()) {
    assert.match(row.id, /^[A-Za-z0-9_-]{1,100}$/);
    assert.equal(row.id.includes(row.psid), false);
  }
  const job = (await c.store.pendingOutboxIds(1))[0];
  await c.store.updateCampaignStatus(draft.id, 'pause', actor);
  assert.equal((await c.delivery.deliverOutbox(job, c.env)).code, 'campaign_paused');
  assert.equal(c.calls.length, 0);
  for (let i = 0; i < 5; i++) {
    c.advance(60001);
    assert.equal((await c.delivery.deliverOutbox(job, c.env)).code, 'campaign_paused');
  }
  assert.equal(c.row(job).attempt_count, 0);
  await c.store.updateCampaignStatus(draft.id, 'resume', actor);
  await c.store.prepareDueCampaigns();
  c.advance(60001);
  assert.equal((await c.delivery.deliverOutbox(job, c.env)).status, 'sent');
  assert.equal(JSON.parse(c.calls[0].options.body).messaging_type, 'UPDATE');
  await c.store.updateCampaignStatus(draft.id, 'cancel', actor);
  assert.equal((await c.store.getCampaign(draft.id)).status, 'cancelled');
  assert.equal(
    c.sqlite
      .prepare("SELECT COUNT(*) n FROM messenger_outbox WHERE status IN ('pending','retry')")
      .get().n,
    0,
  );
});

test('large CMS lists stay within the free D1 query allowance', async () => {
  const c = setup();
  for (let i = 0; i < 100; i++) {
    await c.store.touchContact(c.info({ psid: String(400000 + i) }));
    await c.store.draftCampaign({ name: `Draft ${i}`, topic: 'weekly', text: 'أخبار ريان' }, actor);
  }
  c.db.reset();
  assert.equal((await c.store.listContacts()).length, 100);
  assert.equal(c.db.count(), 1);
  c.db.reset();
  assert.equal((await c.store.listCampaigns()).length, 100);
  assert.equal(c.db.count(), 1);
});

test('campaign eligibility expires at send time and topic removal cancels queued recipients', async () => {
  const c = setup(),
    info = c.info();
  await c.store.confirmTopic({ ...info, topic: 'weekly' });
  const draft = await c.store.draftCampaign(
    { name: 'News', topic: 'weekly', text: 'أخبار ريان' },
    actor,
  );
  await c.store.approveCampaign(draft.id, { expectedRevision: draft.revision }, actor);
  await c.store.prepareDueCampaigns();
  const job = (await c.store.pendingOutboxIds())[0];
  await c.store.removeTopic({ ...c.info(), topic: 'weekly' });
  assert.equal(c.row(job).status, 'skipped');
  assert.equal(c.calls.length, 0);
  c.advance(1);
  await c.store.confirmTopic({ ...c.info(), topic: 'weekly' });
  const next = await c.store.draftCampaign(
    { name: 'Later', topic: 'weekly', text: 'أخبار أخرى' },
    actor,
  );
  await c.store.approveCampaign(next.id, { expectedRevision: next.revision }, actor);
  await c.store.prepareDueCampaigns();
  const expiring = (await c.store.pendingOutboxIds())[0];
  c.advance(MESSENGER_WINDOW_MS);
  assert.equal((await c.delivery.deliverOutbox(expiring, c.env)).code, 'window_closed');
  assert.equal(c.calls.length, 0);
});

test('ambiguous network/server/success responses stop for review and are never replayed automatically', async () => {
  for (const mode of ['network', 'server', 'ambiguous']) {
    const c = setup(),
      job = await c.reply();
    c.setMode(mode);
    assert.equal((await c.delivery.deliverOutbox(job.id, c.env)).status, 'review_required');
    assert.equal((await c.delivery.deliverOutbox(job.id, c.env)).status, 'ignored');
    assert.equal(c.calls.length, 1);
    assert.equal(
      JSON.stringify(c.sqlite.prepare('SELECT * FROM messenger_delivery_logs').all()).includes(
        c.env.MESSENGER_PAGE_ACCESS_TOKEN,
      ),
      false,
    );
  }
});

test('a deadline bounds an unresponsive fetch even when the provider ignores AbortSignal', async () => {
  const c = setup(),
    job = await c.reply();
  let calls = 0,
    signal;
  const delivery = createMessengerDelivery({
    store: c.store,
    now: c.now,
    timeoutMs: 15,
    fetchImpl: (_url, options) => {
      calls++;
      signal = options.signal;
      return new Promise(() => {});
    },
  });
  const started = performance.now();
  assert.equal((await delivery.deliverOutbox(job.id, c.env)).status, 'review_required');
  assert.ok(performance.now() - started < 1000);
  assert.equal(signal.aborted, true);
  assert.equal(c.row(job.id).last_code, 'ambiguous_transport');
  assert.equal((await delivery.deliverOutbox(job.id, c.env)).status, 'ignored');
  assert.equal(calls, 1);
});

test('the same deadline covers a stalled response body and cancels the reader', async () => {
  const c = setup(),
    job = await c.reply();
  let cancelled = false,
    calls = 0;
  const delivery = createMessengerDelivery({
    store: c.store,
    now: c.now,
    timeoutMs: 15,
    fetchImpl: async () => {
      calls++;
      return new Response(
        new ReadableStream({
          cancel() {
            cancelled = true;
          },
        }),
        { status: 200 },
      );
    },
  });
  const started = performance.now();
  assert.equal((await delivery.deliverOutbox(job.id, c.env)).status, 'review_required');
  assert.ok(performance.now() - started < 1000);
  assert.equal(cancelled, true);
  assert.equal(calls, 1);
});

test('provider bodies are bounded by streamed bytes before full buffering', async () => {
  for (const declared of [false, true]) {
    const c = setup(),
      job = await c.reply();
    let readText = false,
      pulls = 0;
    const delivery = createMessengerDelivery({
      store: c.store,
      now: c.now,
      timeoutMs: 100,
      fetchImpl: async () => {
        const response = new Response(
          new ReadableStream({
            pull(controller) {
              pulls++;
              controller.enqueue(new Uint8Array(32769));
              if (pulls === 3) controller.close();
            },
          }),
          { status: 200, headers: declared ? { 'Content-Length': '1000000' } : {} },
        );
        response.text = async () => {
          readText = true;
          throw new Error('Unbounded text must not be read');
        };
        return response;
      },
    });
    assert.equal((await delivery.deliverOutbox(job.id, c.env)).status, 'review_required');
    assert.equal(c.row(job.id).last_code, 'ambiguous_transport');
    assert.equal(readText, false);
    assert.ok(pulls <= 3);
    assert.equal((await delivery.deliverOutbox(job.id, c.env)).status, 'ignored');
  }
});

test('interrupted sending leases require review while inbox leases can safely replay deduplicated jobs', async () => {
  const c = setup(),
    job = await c.reply();
  await c.store.claimOutbox(job.id);
  c.advance(60001);
  assert.equal(await c.store.recoverStaleLeases(), 1);
  assert.equal(c.row(job.id).status, 'review_required');
  assert.equal(c.calls.length, 0);
  const event = { ...c.info(), id: 'recover-event', kind: 'message', text: 'start' };
  await c.store.createInboxEvent(event);
  await c.store.claimInboxEvent(event.id);
  c.advance(60001);
  assert.ok((await c.store.pendingInboxIds()).includes(event.id));
  assert.equal((await c.store.claimInboxEvent(event.id)).id, event.id);
});

test('poison inbox processing stops after three attempts and erases retained control text', async () => {
  const c = setup(),
    event = { ...c.info(), id: 'poison-event', kind: 'message', text: 'start' };
  await c.store.createInboxEvent(event);
  for (let i = 0; i < 3; i++) {
    assert.equal((await c.store.claimInboxEvent(event.id)).id, event.id);
    c.advance(60001);
  }
  assert.equal(await c.store.claimInboxEvent(event.id), null);
  assert.deepEqual(await c.store.pendingInboxIds(), []);
  await c.store.recoverStaleLeases();
  const row = c.sqlite.prepare('SELECT * FROM messenger_webhook_events WHERE id=?').get(event.id);
  assert.equal(row.status, 'failed');
  assert.equal(row.attempt_count, 3);
  assert.equal(row.command_json, '{}');
  assert.equal(row.error_code, 'attempt_limit');
});

test('out-of-order topic removal and confirmation cannot undo newer topic intent', async () => {
  const c = setup(),
    original = c.info();
  await c.store.confirmTopic({ ...original, topic: 'weekly' });
  c.advance(10);
  const removed = c.info();
  await c.store.removeTopic({ ...removed, topic: 'weekly' });
  assert.equal(await c.store.confirmTopic({ ...original, topic: 'weekly' }), false);
  assert.deepEqual((await c.store.getContact({ pageId, psid })).topics, []);
  assert.equal(await c.store.confirmTopic({ ...removed, topic: 'weekly' }), false);
  c.advance(10);
  await c.store.confirmTopic({ ...c.info(), topic: 'weekly' });
  assert.equal(
    await c.store.removeTopic({ ...removed, eventId: 'old-distinct-remove', topic: 'weekly' }),
    false,
  );
  assert.deepEqual((await c.store.getContact({ pageId, psid })).topics, ['weekly']);
});

test('the full recovery path stays below 50 D1 statements even with expired campaign leases', async () => {
  const c = setup();
  for (let i = 0; i < 6; i++)
    await c.store.confirmTopic({ ...c.info({ psid: String(500000 + i) }), topic: 'weekly' });
  const draft = await c.store.draftCampaign(
    { name: 'Recovery', topic: 'weekly', text: 'أخبار' },
    actor,
  );
  await c.store.approveCampaign(draft.id, { expectedRevision: draft.revision }, actor);
  await c.store.prepareDueCampaigns();
  const ids = await c.store.pendingOutboxIds(6);
  for (const id of ids) await c.store.claimOutbox(id);
  c.advance(60001);
  c.db.reset();
  assert.equal(await c.store.recoverStaleLeases(), 5);
  await c.store.prepareDueCampaigns({ limit: 1, batchSize: 20 });
  await c.store.pendingInboxIds(5);
  await c.store.pendingOutboxIds(5);
  await c.store.purge();
  assert.ok(c.db.count() < 50, `recovery used ${c.db.count()} statements`);
  assert.equal(
    c.sqlite.prepare("SELECT COUNT(*) n FROM messenger_outbox WHERE status='sending'").get().n,
    1,
  );
});

test('only explicit rejected throttling retries, respecting attempt and time limits', async () => {
  const c = setup(),
    job = await c.reply();
  c.setMode('throttle');
  assert.equal((await c.delivery.deliverOutbox(job.id, c.env)).status, 'retry');
  assert.equal(c.row(job.id).next_attempt_at, c.now() + 2000);
  assert.equal((await c.delivery.deliverOutbox(job.id, c.env)).status, 'ignored');
  c.advance(2000);
  assert.equal((await c.delivery.deliverOutbox(job.id, c.env)).status, 'retry');
  c.advance(2000);
  assert.equal((await c.delivery.deliverOutbox(job.id, c.env)).status, 'failed');
  assert.equal(c.calls.length, 3);
  const denied = setup(),
    other = await denied.reply();
  denied.setMode('denied');
  assert.equal((await denied.delivery.deliverOutbox(other.id, denied.env)).status, 'failed');
  assert.equal(denied.row(other.id).last_code, 'meta_200');
});

test('daily budget reservations cap attempts, including ambiguous outcomes', async () => {
  const c = setup();
  c.env.MESSENGER_DAILY_SEND_LIMIT = '1';
  const first = await c.reply();
  const second = await c.reply();
  assert.equal((await c.delivery.deliverOutbox(first.id, c.env)).status, 'sent');
  assert.equal((await c.delivery.deliverOutbox(second.id, c.env)).code, 'daily_limit');
  assert.equal(c.calls.length, 1);
  assert.equal(c.sqlite.prepare('SELECT reserved FROM messenger_daily_budget').get().reserved, 1);
  assert.equal(c.row(second.id).next_attempt_at, Date.UTC(2026, 11, 3));
});

test('contact deletion removes private event, preference and delivery identifiers while keeping a non-identifying audit', async () => {
  const c = setup(),
    input = c.info();
  await c.store.confirmTopic({ ...input, topic: 'weekly' });
  const job = await c.reply();
  await c.delivery.deliverOutbox(job.id, c.env);
  await c.store.createInboxEvent({
    ...c.info(),
    id: 'private-event',
    kind: 'message',
    text: 'start',
  });
  const contact = await c.store.getContact({ pageId, psid });
  await c.store.deleteContact(contact.id, actor);
  for (const table of [
    'messenger_contacts',
    'messenger_contact_topics',
    'messenger_consent_events',
    'messenger_webhook_events',
    'messenger_outbox',
    'messenger_delivery_logs',
  ])
    assert.equal(c.sqlite.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n, 0);
  assert.equal(JSON.stringify(await c.store.listAudit()).includes(psid), false);
  assert.equal((await c.store.listAudit())[0].action, 'contact_deleted');
});

test('deletion watermarks reject old webhook retries and allow only fresh interaction and confirmation', async () => {
  const c = setup(),
    event = {
      ...c.info(),
      id: 'erase-confirm',
      kind: 'postback',
      payload: 'RAYAN:CONFIRM:weekly:v1',
    };
  await c.store.createInboxEvent(event);
  const claimed = await c.store.claimInboxEvent(event.id);
  await c.store.confirmTopic({ ...claimed, topic: 'weekly', eventId: event.id });
  const contact = await c.store.getContact({ pageId, psid });
  await c.store.deleteContact(contact.id, actor);
  const marker = c.sqlite.prepare('SELECT * FROM messenger_erasure_markers').get();
  assert.deepEqual(Object.keys(marker).sort(), ['erased_at', 'expires_at', 'marker_hmac']);
  assert.match(marker.marker_hmac, /^[a-f0-9]{64}$/);
  assert.equal(marker.erased_at, c.now());
  assert.equal(marker.expires_at, c.now() + 7 * MESSENGER_WINDOW_MS);
  assert.deepEqual(await c.store.createInboxEvents([event]), { createdIds: [] });
  assert.equal(await c.store.getContact({ pageId, psid }), null);
  assert.equal(
    await c.store.confirmTopic({ ...claimed, topic: 'weekly', eventId: event.id }),
    false,
  );
  assert.equal(await c.store.subscribeContact(claimed), false);
  assert.equal(
    await c.store.enqueueResponse({
      ...claimed,
      dedupeKey: 'erased-reply',
      message: { text: 'old reply' },
    }),
    null,
  );
  assert.equal(c.sqlite.prepare('SELECT COUNT(*) n FROM messenger_outbox').get().n, 0);
  c.advance(1);
  const fresh = { ...c.info(), id: 'fresh-start', kind: 'message', text: 'start' };
  assert.equal((await c.store.createInboxEvent(fresh)).created, true);
  await c.store.subscribeContact({ ...fresh, eventId: fresh.id });
  assert.deepEqual((await c.store.getContact({ pageId, psid })).topics, []);
  assert.equal(
    await c.store.confirmTopic({ ...claimed, topic: 'weekly', eventId: 'replayed-agreement' }),
    false,
  );
  assert.deepEqual((await c.store.getContact({ pageId, psid })).topics, []);
  c.advance(1);
  assert.ok(await c.store.confirmTopic({ ...c.info(), topic: 'weekly' }));
  assert.deepEqual((await c.store.getContact({ pageId, psid })).topics, ['weekly']);
});

test('marker guard is inside mutations so a pre-delete queue claim cannot recreate preference state', async () => {
  const c = setup(),
    old = c.info();
  await c.store.confirmTopic({ ...old, topic: 'weekly' });
  const id = (await c.store.getContact({ pageId, psid })).id;
  const originalBatch = c.db.batch.bind(c.db);
  c.db.batch = async (statements) => {
    c.db.batch = originalBatch;
    await c.store.deleteContact(id, actor);
    c.advance(1);
    await c.store.touchContact(c.info());
    return originalBatch(statements);
  };
  assert.equal(
    await c.store.confirmTopic({ ...old, topic: 'weekly', eventId: 'late-claim' }),
    false,
  );
  const recreated = await c.store.getContact({ pageId, psid });
  assert.deepEqual(recreated.topics, []);
  assert.equal(recreated.confirmedAt, null);
  assert.equal(
    await c.store.enqueueResponse({ ...old, dedupeKey: 'late-reply', message: { text: 'old' } }),
    null,
  );
});

test('expired markers are purged without permitting ancient missing-contact imports; old STOP still applies to existing contacts', async () => {
  const c = setup(),
    old = { ...c.info(), id: 'expired-old', kind: 'postback', payload: 'RAYAN:CONFIRM:weekly:v1' };
  await c.store.touchContact(old);
  await c.store.deleteContact((await c.store.getContact({ pageId, psid })).id, actor);
  c.advance(7 * MESSENGER_WINDOW_MS + 1);
  await c.store.purge();
  assert.equal(c.sqlite.prepare('SELECT COUNT(*) n FROM messenger_erasure_markers').get().n, 0);
  assert.equal((await c.store.createInboxEvent(old)).created, false);
  assert.equal(
    (
      await c.store.createInboxEvent({
        ...old,
        id: 'ancient-stop',
        unsubscribe: true,
        kind: 'message',
        text: 'stop',
        payload: '',
      })
    ).created,
    false,
  );
  assert.equal(await c.store.getContact({ pageId, psid }), null);
  await c.store.touchContact(c.info());
  const priorWindow = (await c.store.getContact({ pageId, psid })).lastInteractionAt;
  assert.equal(
    (
      await c.store.createInboxEvent({
        ...old,
        id: 'old-stop-existing',
        unsubscribe: true,
        kind: 'message',
        text: 'stop',
        payload: '',
      })
    ).created,
    true,
  );
  assert.equal((await c.store.getContact({ pageId, psid })).status, 'unsubscribed');
  assert.equal((await c.store.getContact({ pageId, psid })).lastInteractionAt, priorWindow);
});

test('erasure key failure cannot partially delete a contact or retain a raw identifying marker', async () => {
  const c = setup();
  await c.store.touchContact(c.info());
  const contact = await c.store.getContact({ pageId, psid });
  const unconfigured = new MessengerStore(c.db, { now: c.now });
  await assert.rejects(unconfigured.deleteContact(contact.id, actor), {
    code: 'messenger_erasure_key_not_configured',
  });
  assert.ok(await c.store.getContact({ pageId, psid }));
  c.sqlite.exec(
    "CREATE TRIGGER fail_marker BEFORE INSERT ON messenger_erasure_markers BEGIN SELECT RAISE(ABORT,'fixture failure'); END;",
  );
  await assert.rejects(c.store.deleteContact(contact.id, actor));
  assert.ok(await c.store.getContact({ pageId, psid }));
  assert.equal(c.sqlite.prepare('SELECT COUNT(*) n FROM messenger_erasure_markers').get().n, 0);
});

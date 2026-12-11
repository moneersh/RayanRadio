import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createPublishingCenter } from '../../../server/cms/publishing.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const migration = readFileSync(new URL('../../../deployment/cms/migrations/0013_publishing.sql', import.meta.url), 'utf8');
const actor = 'editor@example.test';
const clock = Date.parse('2026-12-11T12:00:00Z');
const errorCode = (code, status = 400) => error => error instanceof CmsError && error.code === `publishing_${code}` && error.status === status;
const draft = (overrides = {}) => ({ title: 'A new programme', slug: 'a-new-programme', body: 'A public editorial announcement.', channels: ['website'], ...overrides });

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON; CREATE TABLE unrelated(value TEXT); INSERT INTO unrelated VALUES(\'preserved\');');
  sqlite.exec(migration);
  let at = clock, failAudit = false, failDeliveryId = null;
  const queries = [];
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    execute() {
      queries.push(sql);
      if (failAudit && sql.startsWith('INSERT INTO cms_publishing_audit')) throw new Error('fixture audit unavailable');
      if (failDeliveryId && sql.startsWith('UPDATE cms_publishing_deliveries SET status=') && args[0] === 'published' && args[9] === failDeliveryId) {
        failDeliveryId = null;
        throw new Error('fixture website commit unavailable');
      }
      return { results: sqlite.prepare(sql).all(...args).map(row => ({ ...row })) };
    },
    async first() { return this.execute().results[0] || null; },
    async all() { return this.execute(); },
    async run() { const result = sqlite.prepare(sql).run(...args); return { meta: { changes: Number(result.changes) }, results: [] }; },
  });
  const env = { CMS_PUBLISHING_ENABLED: 'true', CMS_DB: {
    prepare: sql => statement(sql),
    async batch(statements) {
      sqlite.exec('BEGIN');
      try { const result = statements.map(item => item.execute()); sqlite.exec('COMMIT'); return result; }
      catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    },
  } };
  const readiness = { enabled: true, channels: { website: { configured: true }, facebook: { configured: true }, instagram: { configured: true } } };
  const calls = [];
  let deliver = async (_env, post, delivery) => ({ status: 'published', externalId: `${delivery.channel}-${post.id}`, publicUrl: `https://example.test/${delivery.channel}/${post.id}` });
  const provider = { status: () => readiness, deliver: async (...args) => {
    calls.push({ post: args[1], delivery: args[2] });
    return deliver(...args);
  } };
  const center = createPublishingCenter({ now: () => at, provider });
  const create = input => center.create(env, draft(input), actor);
  const approve = async input => {
    let post = await create(input);
    post = await center.command(env, post.id, 'submit', { revision: post.revision }, actor);
    return center.command(env, post.id, 'approve', { revision: post.revision }, actor);
  };
  const schedule = async (input, scheduledAt = null) => {
    const post = await approve(input);
    return center.command(env, post.id, 'schedule', { revision: post.revision, scheduledAt }, actor);
  };
  return { sqlite, env, center, readiness, calls, create, approve, schedule, queries,
    time: () => at, advance: ms => { at += ms; }, setDeliver: value => { deliver = value; },
    failAudit: value => { failAudit = value; },
    failDelivery: id => { failDeliveryId = id; },
    auditCount: () => sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_audit').get().n,
    deliveryCount: () => sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_deliveries').get().n,
    close: () => sqlite.close(),
  };
}

test('publishing migration is additive and validates durable delivery states and uniqueness', async t => {
  const f = fixture(); t.after(f.close);
  assert.equal(f.sqlite.prepare('SELECT value FROM unrelated').get().value, 'preserved');
  const post = await f.schedule();
  assert.equal(post.deliveries.length, 1);
  assert.throws(() => f.sqlite.prepare("UPDATE cms_publishing_deliveries SET status='sent-twice'").run());
  assert.throws(() => f.sqlite.prepare("UPDATE cms_publishing_posts SET state='published'").run());
  assert.throws(() => f.sqlite.prepare(`INSERT INTO cms_publishing_deliveries(id,post_id,channel,next_attempt_at,created_at,updated_at,mutation_token)
    VALUES('duplicate',?,'website',?,?,?,'duplicate')`).run(post.id, clock, clock, clock));
});

test('drafts are private, typed content with no generated audience or provider identifiers', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.create({ summary: 'Summary', author: 'Station editor', facebookCaption: 'Private Facebook variant' });
  assert.equal(post.revision, 1); assert.equal(post.state, 'draft');
  assert.equal(post.author, 'Station editor'); assert.deepEqual(post.deliveries, []);
  assert.equal(f.auditCount(), 1); assert.equal(f.calls.length, 0);
  assert.deepEqual(await f.center.publicList(f.env), { posts: [], total: 0, nextOffset: null });
  await assert.rejects(f.center.publicGet(f.env, post.slug), errorCode('not_found', 404));
  await assert.rejects(f.center.get(f.env, 'missing'), errorCode('not_found', 404));
});

test('strict validation rejects unknown fields, unsafe images, duplicate channels and oversized copy before storage', async t => {
  const f = fixture(); t.after(f.close);
  for (const input of [
    { title: '' }, { title: 'x'.repeat(181) }, { body: 'x'.repeat(20001) }, { summary: 'x'.repeat(321) },
    { author: 'x'.repeat(121) }, { facebookCaption: 'x'.repeat(5001) }, { instagramCaption: 'x'.repeat(2201) },
    { slug: '../escape' }, { slug: 'Bad Slug' }, { channels: [] }, { channels: ['website', 'website'] }, { channels: ['messenger'] },
    { state: 'approved' }, { revision: 1 }, { body: 'bad\u0000content' },
    { imageUrl: 'https://attacker.test/media/test.jpg' }, { imageUrl: 'http://admin.rayanfm.net/media/test.jpg' },
    { imageUrl: 'https://secret@admin.rayanfm.net/media/test.jpg' }, { imageUrl: 'https://admin.rayanfm.net/media/test.jpg?token=secret' },
    { imageUrl: 'https://admin.rayanfm.net:8443/media/test.jpg' }, { imageUrl: 'https://admin.rayanfm.net/private/test.jpg' },
    { imageUrl: 'https://admin.rayanfm.net/media/test.JPG' }, { imageUrl: `https://admin.rayanfm.net/media/${'a'.repeat(101)}.jpg` },
    { channels: ['instagram'] }, { channels: ['instagram'], imageUrl: 'https://admin.rayanfm.net/media/test.webp' },
  ]) await assert.rejects(f.create(input), error => error instanceof CmsError && error.status === 400);
  assert.equal(f.auditCount(), 0); assert.equal(f.deliveryCount(), 0); assert.equal(f.calls.length, 0);
  const valid = await f.create({ channels: ['instagram'], imageUrl: 'https://admin.rayanfm.net/media/test.jpeg' });
  assert.equal(valid.imageUrl, 'https://admin.rayanfm.net/media/test.jpeg');
});

test('social caption fallback is validated before review and explicit shorter variants remain unchanged', async t => {
  const f = fixture(); t.after(f.close);
  for (const [channel, max] of [['facebook', 5000], ['instagram', 2200]]) {
    let post = await f.create({ slug: channel + '-long-body', channels: [channel], body: 'x'.repeat(max), imageUrl: 'https://admin.rayanfm.net/media/post.jpg' });
    const count = f.auditCount();
    await assert.rejects(f.center.command(f.env, post.id, 'submit', { revision: post.revision }, actor), errorCode(channel + '_caption_too_long'));
    assert.equal(f.auditCount(), count);
    const field = channel === 'facebook' ? 'facebookCaption' : 'instagramCaption';
    post = await f.center.update(f.env, post.id, draft({ slug: post.slug, channels: [channel], body: post.body,
      imageUrl: post.imageUrl, [field]: 'A concise reviewed caption.', revision: post.revision }), actor);
    post = await f.center.command(f.env, post.id, 'submit', { revision: post.revision }, actor);
    assert.equal(post.state, 'review'); assert.equal(post[field], 'A concise reviewed caption.');
    assert.equal(post.body.length, max, 'Long website/editorial copy is not silently truncated');
  }
});

test('updates use saved revisions and approved content must return to draft before editing', async t => {
  const f = fixture(); t.after(f.close);
  let post = await f.create();
  post = await f.center.update(f.env, post.id, draft({ revision: post.revision, title: 'Updated programme' }), actor);
  assert.equal(post.revision, 2);
  const audit = f.auditCount();
  await assert.rejects(f.center.update(f.env, post.id, draft({ revision: 1 }), actor), errorCode('revision_conflict', 409));
  assert.equal(f.auditCount(), audit);
  post = await f.center.command(f.env, post.id, 'submit', { revision: post.revision }, actor);
  post = await f.center.command(f.env, post.id, 'approve', { revision: post.revision }, actor);
  await assert.rejects(f.center.update(f.env, post.id, draft({ revision: post.revision }), actor), errorCode('draft_required', 409));
  post = await f.center.command(f.env, post.id, 'return', { revision: post.revision }, actor);
  assert.equal(post.state, 'draft');
  assert.equal(f.sqlite.prepare('SELECT approved_revision FROM cms_publishing_posts WHERE id=?').get(post.id).approved_revision, null);
  await assert.rejects(f.center.command(f.env, post.id, 'schedule', { revision: post.revision }, actor), errorCode('invalid_transition', 409));
  const edited = await f.center.update(f.env, post.id, draft({ revision: post.revision, body: 'Reviewed again after this edit.' }), actor);
  assert.equal(edited.state, 'draft');
});

test('simultaneous approvals have one CAS winner and one audit event with no deliveries', async t => {
  const f = fixture(); t.after(f.close);
  let post = await f.create();
  post = await f.center.command(f.env, post.id, 'submit', { revision: post.revision }, actor);
  const count = f.auditCount();
  const results = await Promise.allSettled([1, 2].map(() => f.center.command(f.env, post.id, 'approve', { revision: post.revision }, actor)));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'publishing_revision_conflict');
  assert.equal(f.auditCount(), count + 1); assert.equal(f.deliveryCount(), 0);
});

test('audit failure rolls back the draft mutation instead of accepting an unaudited write', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.create();
  f.failAudit(true);
  await assert.rejects(f.center.update(f.env, post.id, draft({ revision: post.revision, title: 'Must roll back' }), actor), errorCode('storage_unavailable', 503));
  f.failAudit(false);
  const saved = await f.center.get(f.env, post.id);
  assert.equal(saved.title, post.title); assert.equal(saved.revision, post.revision); assert.equal(f.auditCount(), 1);
});

test('schedule checks the kill switch and individual configured channels before creating jobs', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.approve({ channels: ['website', 'facebook'] }), count = f.auditCount();
  for (const flag of [undefined, 'false', true]) {
    f.env.CMS_PUBLISHING_ENABLED = flag;
    await assert.rejects(f.center.command(f.env, post.id, 'schedule', { revision: post.revision }, actor), errorCode('disabled', 409));
  }
  f.env.CMS_PUBLISHING_ENABLED = 'true'; f.readiness.channels.facebook.configured = false;
  await assert.rejects(f.center.command(f.env, post.id, 'schedule', { revision: post.revision }, actor), errorCode('channel_not_configured', 409));
  assert.equal(f.auditCount(), count); assert.equal(f.deliveryCount(), 0);
  assert.deepEqual(await f.center.tick({ ...f.env, CMS_PUBLISHING_ENABLED: 'false' }), { processed: 0 });
});

test('schedule validates dates, tolerates current client latency, and does not duplicate jobs on a stale command', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.approve(), count = f.auditCount();
  for (const scheduledAt of ['invalid', '2026-02-31T12:00:00Z', new Date(clock - 60001).toISOString(), new Date(clock + 181 * 86400000).toISOString()]) {
    await assert.rejects(f.center.command(f.env, post.id, 'schedule', { revision: post.revision, scheduledAt }, actor), errorCode('invalid_schedule'));
  }
  assert.equal(f.auditCount(), count); assert.equal(f.deliveryCount(), 0);
  const scheduled = await f.center.command(f.env, post.id, 'schedule', { revision: post.revision, scheduledAt: new Date(clock - 1000).toISOString() }, actor);
  assert.equal(scheduled.scheduledAt, new Date(clock).toISOString()); assert.equal(f.deliveryCount(), 1);
  await assert.rejects(f.center.command(f.env, post.id, 'schedule', { revision: post.revision }, actor), errorCode('revision_conflict', 409));
  assert.equal(f.auditCount(), count + 1); assert.equal(f.deliveryCount(), 1);
});

test('schedule requires a matching approval revision as well as approved state', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.approve(), count = f.auditCount();
  f.sqlite.prepare('UPDATE cms_publishing_posts SET approved_revision=1 WHERE id=?').run(post.id);
  await assert.rejects(f.center.command(f.env, post.id, 'schedule', { revision: post.revision }, actor), errorCode('approval_required', 409));
  assert.equal(f.auditCount(), count); assert.equal(f.deliveryCount(), 0); assert.equal(f.calls.length, 0);
});

test('simultaneous schedule requests insert one unique job per approved channel', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.approve({ channels: ['website', 'facebook'] }), count = f.auditCount();
  const results = await Promise.allSettled([1, 2].map(() => f.center.command(f.env, post.id, 'schedule', { revision: post.revision }, actor)));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'publishing_revision_conflict');
  assert.equal(f.deliveryCount(), 2); assert.equal(f.auditCount(), count + 1); assert.equal(f.calls.length, 0);
});

test('future website publication remains private until due and returns a sanitized public snapshot', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.schedule({ facebookCaption: 'Private channel variant', instagramCaption: 'Private channel variant' }, new Date(clock + 60000).toISOString());
  assert.equal((await f.center.publicList(f.env)).posts.length, 0);
  assert.deepEqual(await f.center.tick(f.env), { processed: 0 });
  f.advance(60000);
  assert.deepEqual(await f.center.tick(f.env), { processed: 1 });
  const published = await f.center.publicGet(f.env, post.slug);
  assert.deepEqual(Object.keys(published).sort(), ['author', 'body', 'id', 'imageUrl', 'publicUrl', 'publishedAt', 'slug', 'summary', 'title', 'updatedAt']);
  assert.equal(published.publicUrl, `https://rayanfm.net/news/${post.slug}/`);
  assert.equal(published.publishedAt, new Date(clock + 60000).toISOString());
  assert.equal(JSON.stringify(published).includes('Private channel variant'), false);
  assert.equal(f.calls.length, 0, 'Website publication is an atomic local operation, not a social request');
  assert.deepEqual(await f.center.tick(f.env), { processed: 0 });
});

test('concurrent ticks claim one social delivery and never issue a duplicate publish', async t => {
  const f = fixture(); t.after(f.close);
  let release;
  f.setDeliver(() => new Promise(resolve => { release = resolve; }));
  const post = await f.schedule({ channels: ['facebook'] });
  const first = f.center.tick(f.env);
  for (let attempt = 0; attempt < 30 && !release; attempt++) await Promise.resolve();
  assert.equal(f.calls.length, 1);
  const second = await f.center.tick(f.env);
  assert.deepEqual(second, { processed: 0 });
  release({ status: 'published', externalId: 'facebook-post-1', publicUrl: 'https://www.facebook.com/post-1' });
  await first;
  assert.equal((await f.center.get(f.env, post.id)).deliveries[0].status, 'published');
  assert.equal(f.calls.length, 1);
});

test('channel failures remain independent and manual retry never resends already published channels', async t => {
  const f = fixture(); t.after(f.close);
  let failFacebook = true;
  f.setDeliver(async (_env, _post, delivery) => {
    if (delivery.channel === 'facebook' && failFacebook) throw new CmsError('publishing_permission_required', 403);
    return { status: 'published', externalId: delivery.channel + '-post-1' };
  });
  const post = await f.schedule({ channels: ['instagram', 'facebook', 'website'], imageUrl: 'https://admin.rayanfm.net/media/post.jpg' });
  assert.deepEqual(await f.center.tick(f.env), { processed: 3 });
  let saved = await f.center.get(f.env, post.id);
  assert.deepEqual(saved.deliveries.map(item => item.status), ['published', 'failed', 'published']);
  assert.equal((await f.center.publicList(f.env)).posts.length, 1);
  failFacebook = false;
  saved = await f.center.command(f.env, post.id, 'retry', { revision: saved.revision }, actor);
  assert.deepEqual(saved.deliveries.map(item => item.status), ['published', 'queued', 'published']);
  await f.center.tick(f.env);
  assert.deepEqual(f.calls.map(item => item.delivery.channel), ['facebook', 'instagram', 'facebook']);
});

test('Facebook cannot publish a website link until that website delivery was committed successfully', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.schedule({ channels: ['website', 'facebook', 'instagram'], imageUrl: 'https://admin.rayanfm.net/media/post.jpg' });
  f.failDelivery(post.deliveries.find(item => item.channel === 'website').id);
  await f.center.tick(f.env);
  const saved = await f.center.get(f.env, post.id);
  assert.deepEqual(saved.deliveries.map(item => item.status), ['uncertain', 'queued', 'published']);
  assert.deepEqual(f.calls.map(item => item.delivery.channel), ['instagram']);
  await f.center.tick(f.env);
  assert.deepEqual(f.calls.map(item => item.delivery.channel), ['instagram']);
  assert.equal((await f.center.publicList(f.env)).posts.length, 0);
});

test('an unknown POST outcome is uncertain, safely redacted, and cannot be retried or cancelled', async t => {
  const f = fixture(); t.after(f.close);
  f.setDeliver(async () => { const error = new CmsError('publishing_transport_unknown', 502); error.ambiguous = true; error.message = 'private-token secret provider body'; throw error; });
  const post = await f.schedule({ channels: ['facebook'] });
  await f.center.tick(f.env);
  const saved = await f.center.get(f.env, post.id);
  assert.equal(saved.deliveries[0].status, 'uncertain'); assert.equal(saved.deliveries[0].error, 'publishing_transport_unknown');
  assert.equal(JSON.stringify(saved).includes('private-token'), false);
  await assert.rejects(f.center.command(f.env, post.id, 'retry', { revision: saved.revision }, actor), errorCode('revision_conflict', 409));
  await assert.rejects(f.center.command(f.env, post.id, 'cancel', { revision: saved.revision }, actor), errorCode('revision_conflict', 409));
  await f.center.tick(f.env); assert.equal(f.calls.length, 1);
});

test('expired processing leases become uncertain instead of blindly replaying an interrupted publish', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.schedule({ channels: ['facebook'] });
  f.sqlite.prepare("UPDATE cms_publishing_deliveries SET status='processing',lease_token='lost-process',lease_until=?,attempts=1 WHERE post_id=?").run(clock - 1, post.id);
  await f.center.tick(f.env);
  const saved = await f.center.get(f.env, post.id);
  assert.equal(saved.deliveries[0].status, 'uncertain'); assert.equal(saved.deliveries[0].error, 'publishing_interrupted_delivery');
  assert.equal(f.calls.length, 0);
});

test('a late worker completion cannot overwrite an expired lease or publish the job again', async t => {
  const f = fixture(); t.after(f.close);
  let release;
  f.setDeliver(() => new Promise(resolve => { release = resolve; }));
  const post = await f.schedule({ channels: ['facebook'] });
  const active = f.center.tick(f.env);
  for (let attempt = 0; attempt < 30 && !release; attempt++) await Promise.resolve();
  assert.equal(f.calls.length, 1);
  f.advance(121000);
  await f.center.tick(f.env);
  release({ status: 'published', externalId: 'accepted-after-lease-expiry' });
  await active;
  const saved = await f.center.get(f.env, post.id);
  assert.equal(saved.deliveries[0].status, 'uncertain'); assert.equal(saved.deliveries[0].externalId, null);
  await f.center.tick(f.env); assert.equal(f.calls.length, 1);
});

test('unrecognized provider success cannot become a confirmed published delivery', async t => {
  const f = fixture(); t.after(f.close);
  f.setDeliver(async () => ({ status: 'published' }));
  const post = await f.schedule({ channels: ['facebook'] });
  await f.center.tick(f.env);
  const saved = await f.center.get(f.env, post.id);
  assert.equal(saved.deliveries[0].status, 'uncertain');
  assert.equal(saved.deliveries[0].error, 'publishing_invalid_provider_result');
});

test('Instagram processing containers persist across ticks and are reused when publishing finishes', async t => {
  const f = fixture(); t.after(f.close);
  f.setDeliver(async (_env, _post, delivery) => delivery.containerId
    ? { status: 'published', externalId: 'instagram-post-1', containerId: delivery.containerId }
    : { status: 'waiting', containerId: 'instagram-container-1', delaySeconds: 30 });
  const post = await f.schedule({ channels: ['instagram'], imageUrl: 'https://admin.rayanfm.net/media/post.jpg' });
  await f.center.tick(f.env);
  assert.equal((await f.center.get(f.env, post.id)).deliveries[0].containerId, 'instagram-container-1');
  await f.center.tick(f.env); assert.equal(f.calls.length, 1);
  f.advance(30000); await f.center.tick(f.env);
  assert.equal(f.calls[1].delivery.containerId, 'instagram-container-1');
  assert.equal((await f.center.get(f.env, post.id)).deliveries[0].status, 'published');
});

test('explicit retry resets only a known rejected or unready Instagram container and its attempt budget', async t => {
  const f = fixture(); t.after(f.close);
  for (const code of ['publishing_container_rejected', 'publishing_container_not_ready', 'publishing_permission_denied']) {
    const post = await f.schedule({ slug: code.replaceAll('_', '-'), channels: ['instagram'], imageUrl: 'https://admin.rayanfm.net/media/post.jpg' });
    f.sqlite.prepare("UPDATE cms_publishing_deliveries SET status='failed',container_id='old-container',attempts=8,error_code=? WHERE post_id=?").run(code, post.id);
    const retried = await f.center.command(f.env, post.id, 'retry', { revision: post.revision }, actor);
    const job = retried.deliveries[0];
    assert.equal(job.status, 'queued');
    assert.equal(job.containerId, code === 'publishing_permission_denied' ? 'old-container' : null);
    assert.equal(job.attempts, code === 'publishing_permission_denied' ? 8 : 0);
  }
});

test('retrying a known failed channel leaves an uncertain channel untouched', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.schedule({ channels: ['facebook', 'instagram'], imageUrl: 'https://admin.rayanfm.net/media/post.jpg' });
  f.sqlite.prepare("UPDATE cms_publishing_deliveries SET status=CASE channel WHEN 'facebook' THEN 'failed' ELSE 'uncertain' END,error_code='publishing_provider_failed' WHERE post_id=?").run(post.id);
  const retried = await f.center.command(f.env, post.id, 'retry', { revision: post.revision }, actor);
  assert.deepEqual(retried.deliveries.map(item => item.status), ['queued', 'uncertain']);
});

test('queued jobs can be cancelled while active or published deliveries prevent cancellation', async t => {
  const f = fixture(); t.after(f.close);
  const queued = await f.schedule();
  const cancelled = await f.center.command(f.env, queued.id, 'cancel', { revision: queued.revision }, actor);
  assert.equal(cancelled.state, 'cancelled'); assert.equal(cancelled.deliveries[0].status, 'cancelled');
  assert.deepEqual(await f.center.tick(f.env), { processed: 0 });
  const published = await f.schedule({ slug: 'second-programme' });
  await f.center.tick(f.env);
  const count = f.auditCount();
  await assert.rejects(f.center.command(f.env, published.id, 'cancel', { revision: published.revision }, actor), errorCode('revision_conflict', 409));
  assert.equal(f.auditCount(), count);
});

test('cancellation loses atomically when a delivery already holds its processing lease', async t => {
  const f = fixture(); t.after(f.close);
  let release;
  f.setDeliver(() => new Promise(resolve => { release = resolve; }));
  const post = await f.schedule({ channels: ['facebook'] });
  const active = f.center.tick(f.env);
  for (let attempt = 0; attempt < 30 && !release; attempt++) await Promise.resolve();
  const count = f.auditCount();
  await assert.rejects(f.center.command(f.env, post.id, 'cancel', { revision: post.revision }, actor), errorCode('revision_conflict', 409));
  assert.equal(f.auditCount(), count);
  release({ status: 'published', externalId: 'processing-completed' });
  await active;
  assert.equal((await f.center.get(f.env, post.id)).deliveries[0].status, 'published');
});

test('each tick processes at most five due jobs with website ahead of social delivery', async t => {
  const f = fixture(); t.after(f.close);
  for (let index = 0; index < 6; index++) await f.schedule({ slug: `programme-${index}` });
  assert.deepEqual(await f.center.tick(f.env), { processed: 5 });
  assert.equal((await f.center.publicList(f.env)).posts.length, 5);
  assert.deepEqual(await f.center.tick(f.env), { processed: 1 });
});

test('public archives paginate deterministically without leaking unpublished or social-only posts', async t => {
  const f = fixture(); t.after(f.close);
  for (let index = 0; index < 101; index++) {
    const id = `public-${String(index).padStart(3, '0')}`;
    f.sqlite.prepare(`INSERT INTO cms_publishing_posts(id,title,slug,body,channels_json,state,created_at,updated_at,updated_by,mutation_token)
      VALUES(?,?,?,?,'["website"]','scheduled',?,?,?,?)`).run(id, id, id, 'Published body.', clock, clock, actor, id);
    f.sqlite.prepare(`INSERT INTO cms_publishing_deliveries(id,post_id,channel,status,next_attempt_at,published_at,created_at,updated_at,mutation_token)
      VALUES(?,?,'website','published',?,?,?,?,?)`).run(id, id, clock, clock, clock, clock, id);
  }
  await f.create({ slug: 'private-draft' });
  const first = await f.center.publicList(f.env);
  const next = await f.center.publicList(f.env, { offset: first.nextOffset });
  assert.equal(first.total, 101); assert.equal(first.posts.length, 100); assert.equal(first.nextOffset, 100);
  assert.equal(first.posts[0].id, 'public-000'); assert.equal(next.posts[0].id, 'public-100'); assert.equal(next.nextOffset, null);
  for (const offset of [-1, 1.5, '1', 1000001]) await assert.rejects(f.center.publicList(f.env, { offset }), errorCode('invalid_offset'));
});

test('the saved library exposes every older post through stable pages using at most three queries per page', async t => {
  const f = fixture(); t.after(f.close);
  for (let index = 0; index < 151; index++) {
    const id = `saved-${String(index).padStart(3, '0')}`;
    f.sqlite.prepare(`INSERT INTO cms_publishing_posts(id,title,slug,body,channels_json,state,created_at,updated_at,updated_by,mutation_token)
      VALUES(?,?,?,?,'["website","facebook"]','scheduled',?,?,?,?)`).run(id, id, id, 'Saved editorial text.', clock, clock, actor, id);
    for (const channel of ['facebook', 'website']) {
      f.sqlite.prepare(`INSERT INTO cms_publishing_deliveries(id,post_id,channel,status,next_attempt_at,created_at,updated_at,mutation_token)
        VALUES(?,?,?,'queued',?,?,?,?)`).run(`${id}-${channel}`, id, channel, clock, clock, clock, id);
    }
  }
  f.queries.length = 0;
  const first = await f.center.list(f.env);
  assert.equal(f.queries.length, 3); assert.equal(first.total, 151); assert.equal(first.posts.length, 100); assert.equal(first.nextOffset, 100);
  assert.equal(first.posts[0].id, 'saved-000'); assert.equal(first.posts.at(-1).id, 'saved-099');
  for (const post of first.posts) {
    assert.deepEqual(post.deliveries.map(job => job.channel), ['website', 'facebook']);
    assert.ok(post.deliveries.every(job => job.id.startsWith(post.id + '-')));
  }
  f.queries.length = 0;
  const second = await f.center.list(f.env, { offset: first.nextOffset });
  assert.equal(f.queries.length, 3); assert.equal(second.total, 151); assert.equal(second.posts.length, 51); assert.equal(second.nextOffset, null);
  assert.equal(second.posts[0].id, 'saved-100'); assert.equal(second.posts.at(-1).id, 'saved-150');
  assert.equal(new Set([...first.posts, ...second.posts].map(post => post.id)).size, 151);
  f.queries.length = 0;
  assert.deepEqual(await f.center.list(f.env, { offset: 1000 }), { posts: [], total: 151, nextOffset: null });
  assert.ok(f.queries.length <= 3);
  for (const offset of [-1, 1.5, '1', 1000001]) await assert.rejects(f.center.list(f.env, { offset }), errorCode('invalid_offset'));
});

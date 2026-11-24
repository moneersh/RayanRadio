import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createFacebookComments } from '../../../server/cms/facebook-comments.mjs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { csrfToken } from '../../../server/cms/auth.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const page = '160133870515753', post = `${page}_400`, id = '400_500';
const origin = 'https://admin.rayanfm.net';
const actor = { email: 'rayanfm90.2@gmail.com', sub: 'comments-manager', token: 'test-session' };
const migration = readFileSync(new URL('../../../deployment/cms/migrations/0006_facebook_comments.sql', import.meta.url), 'utf8');
const json = data => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
function d1(sqlite) {
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    async first() { const row = sqlite.prepare(sql).get(...args); return row ? { ...row } : null; },
    async all() { return { results: sqlite.prepare(sql).all(...args).map(row => ({ ...row })) }; },
    async run() { const result = sqlite.prepare(sql).run(...args); return { results: [], meta: { changes: Number(result.changes) } }; },
  });
  return { prepare: sql => statement(sql), async batch(statements) {
    sqlite.exec('BEGIN');
    try { const result = []; for (const item of statements) result.push(await item.run()); sqlite.exec('COMMIT'); return result; }
    catch (cause) { sqlite.exec('ROLLBACK'); throw cause; }
  } };
}
function setup() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(migration);
  let time = Date.UTC(2026, 10, 24, 15);
  const env = { CMS_DB: d1(sqlite), META_PAGE_ID: page, META_GRAPH_VERSION: 'v27.0', META_PAGE_ACCESS_TOKEN: 'private-fixture-token',
    CMS_CSRF_SECRET: 'test-csrf-secret-longer-than-32-characters', META_APP_SECRET: 'test-app-secret-32-characters-long', META_WEBHOOK_VERIFY_TOKEN: 'test-verify-token-32-characters-long' };
  const comment = { id, message: 'Thank you for your wonderful cultural programmes.', created_time: new Date(time - 3600000).toISOString(), is_hidden: false };
  const sourcePost = { id: post, permalink_url: `https://www.facebook.com/${post}?tracking=discarded`, created_time: new Date(time - DAY).toISOString(), is_hidden: false, is_published: true };
  const calls = [];
  let mode = 'normal';
  const fetchImpl = async (input, options) => {
    const url = new URL(input); calls.push({ url, options });
    assert.equal(url.origin, 'https://graph.facebook.com');
    assert.equal(url.searchParams.has('access_token'), false);
    assert.equal(options.headers.Authorization, 'Bearer private-fixture-token');
    assert.equal(options.redirect, 'manual');
    if (mode === 'permission') return new Response(JSON.stringify({ error: { code: 200, message: env.META_PAGE_ACCESS_TOKEN } }), { status: 403, headers: { 'Content-Type': 'application/json' } });
    if (url.pathname.endsWith('/me')) return json({ id: mode === 'wrong_page' ? '999' : page });
    if (url.searchParams.has('ids')) {
      const data = {};
      for (const key of url.searchParams.get('ids').split(',')) {
        if (key === post) data[key] = mode === 'private_post' ? { ...sourcePost, is_published: false } : sourcePost;
        else if (mode !== 'deleted') data[key] = comment;
      }
      return json(data);
    }
    if (url.pathname.endsWith('/published_posts')) return json({ data: [sourcePost] });
    if (url.pathname.endsWith('/comments')) {
      if (mode === 'partial') return json({ data: [], paging: { next: 'https://evil.example/?access_token=secret', cursors: { after: 'safe_cursor' } } });
      return json({ data: mode === 'deleted' ? [] : [comment] });
    }
    if (url.pathname.endsWith('/' + post)) return json(mode === 'private_post' ? { ...sourcePost, is_published: false } : sourcePost);
    if (url.pathname.endsWith('/' + id)) return json(comment);
    throw new Error('Unexpected fixture endpoint');
  };
  const logs = [];
  const helper = createFacebookComments({ fetchImpl, now: () => time, logger: { error: value => logs.push(value) } });
  const approve = async action => {
    const row = (await helper.list(env, { status: 'all' })).comments[0];
    return helper.moderate(env, row.id, { action: action || 'approve', revision: row.revision }, actor.email);
  };
  return { env, sqlite, helper, comment, calls, logs, approve, setMode: value => { mode = value; }, advance: milliseconds => { time += milliseconds; }, time: () => time };
}
const DAY = 86400000;

test('migration imports real provider text pending, anonymous and never public before explicit approval', async () => {
  const c = setup();
  assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
  await c.helper.synchronize(c.env, { probe: true });
  const report = await c.helper.list(c.env);
  assert.equal(report.comments.length, 1);
  assert.equal(report.comments[0].status, 'pending');
  assert.equal(report.sync.probeCount, 1);
  assert.equal(report.comments[0].postUrl, `https://www.facebook.com/${post}`);
  assert.equal(JSON.stringify(report).includes(c.env.META_PAGE_ACCESS_TOKEN), false);
  assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
  await c.approve();
  const data = await c.helper.publicData(c.env);
  assert.deepEqual(Object.keys(data.comments[0]).sort(), ['id', 'postUrl', 'text']);
  assert.equal(data.comments[0].text, c.comment.message);
  assert.equal(new Date(data.validUntil).getTime(), c.time() + 30 * 60000);
});
test('edits reset exact-text approval and pins before republishing', async () => {
  const c = setup(); await c.helper.synchronize(c.env); await c.approve(); await c.approve('pin');
  c.comment.message = 'A changed comment that requires a second review.';
  c.advance(61000); await c.helper.synchronize(c.env);
  const row = (await c.helper.list(c.env)).comments[0];
  assert.equal(row.status, 'pending'); assert.equal(row.pinned, false);
  assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
});
test('hidden, deleted and private-post comments disappear on detection', async t => {
  for (const mode of ['hidden', 'deleted', 'private_post']) await t.test(mode, async () => {
    const c = setup(); await c.helper.synchronize(c.env); await c.approve();
    if (mode === 'hidden') c.comment.is_hidden = true;
    else c.setMode(mode);
    c.advance(61000); await c.helper.synchronize(c.env);
    assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
  });
});
test('failed verification never extends validity, exposes tokens or returns stale comments', async () => {
  const c = setup(); await c.helper.synchronize(c.env); await c.approve();
  c.advance(31 * 60000); c.setMode('permission');
  await assert.rejects(c.helper.synchronize(c.env), { code: 'facebook_comments_permission_required' });
  assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
  assert.equal((await c.helper.status(c.env)).lastError, 'facebook_comments_permission_required');
  assert.equal(c.logs.join('').includes(c.env.META_PAGE_ACCESS_TOKEN), false);
});
test('partial scans persist a safe cursor and do not mark unseen comments deleted', async () => {
  const c = setup(); await c.helper.synchronize(c.env); c.advance(61000); c.setMode('partial');
  await c.helper.synchronize(c.env);
  const row = (await c.helper.list(c.env)).comments[0];
  assert.equal(row.sourceDeleted, false);
  assert.equal(c.sqlite.prepare('SELECT comment_cursor FROM cms_facebook_comment_posts').get().comment_cursor, 'safe_cursor');
  assert.equal(c.calls.some(call => call.url.hostname === 'evil.example'), false);
});
test('screening flags contact information and blocks approval', async () => {
  const c = setup(); c.comment.message = 'Call me at +1 303 555 0123 for more information.';
  await c.helper.synchronize(c.env);
  assert.equal((await c.helper.list(c.env)).comments[0].screeningReason, 'contact_details');
  await assert.rejects(c.approve(), { code: 'facebook_comments_not_eligible' });
});
test('oversized source comments are flagged without blocking import or becoming truncated publishable quotes', async () => {
  const c = setup(); c.comment.message = 'A'.repeat(10000);
  await c.helper.synchronize(c.env);
  const row = (await c.helper.list(c.env)).comments[0];
  assert.equal(row.screeningReason, 'length');
  assert.equal(row.text, '');
  assert.equal((await c.helper.status(c.env)).status, 'ready');
  await assert.rejects(c.approve(), { code: 'facebook_comments_not_eligible' });
  assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
});
test('revision conflicts cannot approve newer text, including edits detected during fresh source verification', async () => {
  const c = setup(); await c.helper.synchronize(c.env);
  await assert.rejects(c.helper.moderate(c.env, id, { action: 'approve', revision: 999 }, actor.email), { code: 'revision_conflict' });
  c.advance(31 * 60000);
  c.comment.message = 'A changed source comment must be reviewed again.';
  await assert.rejects(c.approve(), { code: 'revision_conflict' });
  assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
  await c.approve();
  assert.equal((await c.helper.publicData(c.env)).comments[0].text, c.comment.message);
});
test('rotation is stable within the six-hour bucket, bounded to six and gives pins priority', async () => {
  const c = setup(); await c.helper.synchronize(c.env); await c.approve(); await c.approve('pin');
  for (let i = 1; i <= 12; i++) c.sqlite.prepare("INSERT INTO cms_facebook_comments(id,post_id,post_url,text,created_at,status,verified_at,valid_until) VALUES(?,?,?,?,?,'approved',?,?)").run(`400_${600 + i}`, post, `https://www.facebook.com/${post}`, `Authentic fixture comment number ${i}.`, c.time(), c.time(), c.time() + 30 * 60000);
  const first = await c.helper.publicData(c.env), second = await c.helper.publicData(c.env);
  assert.equal(first.comments.length, 6); assert.equal(first.comments[0].id, id);
  assert.deepEqual(first, second);
  await c.helper.updateSettings(c.env, { enabled: false, revision: 1 }, actor.email);
  assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
});
test('wrong Page identity prevents collection and rate/lease guards avoid overlapping synchronization', async () => {
  const c = setup(); c.setMode('wrong_page');
  await assert.rejects(c.helper.synchronize(c.env), { code: 'facebook_comments_page_mismatch' });
  assert.equal(c.calls.length, 1);
  await assert.rejects(c.helper.synchronize(c.env), { code: 'facebook_comments_sync_busy' });
});
test('signed webhooks invalidate immediately, ignore other Pages and never publish payload text', async () => {
  const c = setup(); await c.helper.synchronize(c.env); await c.approve();
  const payload = new TextEncoder().encode(JSON.stringify({ object: 'page', entry: [{ id: page, changes: [{ field: 'feed', value: { item: 'comment', verb: 'edited', post_id: post, comment_id: id, message: 'DO NOT TRUST THIS TEXT' } }] }] }));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(c.env.META_APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const hash = Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, payload)), n => n.toString(16).padStart(2, '0')).join('');
  await assert.rejects(c.helper.receiveWebhook(c.env, payload, 'sha256=' + '0'.repeat(64)), { code: 'facebook_comments_webhook_signature_invalid' });
  assert.equal((await c.helper.publicData(c.env)).comments.length, 1);
  await c.helper.receiveWebhook(c.env, payload, `sha256=${hash}`);
  assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
  assert.equal((await c.helper.list(c.env)).comments[0].text, c.comment.message);
  assert.equal(c.helper.verifyWebhook(c.env, new URL(`https://admin.rayanfm.net/api/webhooks/facebook?hub.mode=subscribe&hub.verify_token=${c.env.META_WEBHOOK_VERIFY_TOKEN}&hub.challenge=123`)), '123');
  assert.throws(() => c.helper.verifyWebhook(c.env, new URL('https://admin.rayanfm.net/api/webhooks/facebook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=123')), { code: 'facebook_comments_webhook_verification_failed' });
});
test('public allowlisted CORS and admin Access/CSRF protect every comment mutation', async () => {
  const c = setup();
  const worker = createCmsWorker({ authenticate: async request => { if (request.headers.get('test-auth') !== 'yes') throw new CmsError('sign_in_required', 401); return actor; }, storeFactory: () => ({ consumeWriteRate: async () => {} }), facebookComments: c.helper, logger: { error() {} } });
  const call = (path, init = {}) => worker.fetch(new Request(origin + path, init), c.env);
  assert.equal((await call('/api/admin/facebook-comments')).status, 401);
  assert.equal((await call('/api/public/facebook-comments', { headers: { Origin: 'https://evil.example' } })).status, 403);
  const publicResponse = await call('/api/public/facebook-comments', { headers: { Origin: 'https://rayanfm.net' } });
  assert.equal(publicResponse.status, 200); assert.equal(publicResponse.headers.get('Cache-Control'), 'no-store');
  assert.equal(publicResponse.headers.get('Access-Control-Allow-Origin'), 'https://rayanfm.net');
  const input = JSON.stringify({ enabled: false, revision: 1 });
  const headers = { 'test-auth': 'yes', 'Content-Type': 'application/json', Origin: origin };
  assert.equal((await call('/api/admin/facebook-comments/settings', { method: 'PUT', headers, body: input })).status, 403);
  headers['X-CSRF-Token'] = await csrfToken(actor, c.env);
  assert.equal((await call('/api/admin/facebook-comments/settings', { method: 'PUT', headers, body: input })).status, 200);
  assert.equal((await call('/api/admin/facebook-comments?status=all&status=approved', { headers })).status, 400);
  assert.equal((await call('/api/facebook-comments', { headers })).status, 404);
});

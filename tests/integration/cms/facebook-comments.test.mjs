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
  const comment = { id, message: 'Thank you for your wonderful cultural programmes.', created_time: new Date(time - 3600000).toISOString(), is_hidden: false, is_private: false };
  const sourcePost = { id: post, permalink_url: `https://www.facebook.com/${post}?tracking=discarded`, created_time: new Date(time - DAY).toISOString(), is_hidden: false, is_published: true };
  const calls = [];
  let mode = 'normal', bulkDelay = 0;
  const fetchImpl = async (input, options) => {
    const url = new URL(input); calls.push({ url, options });
    assert.equal(url.origin, 'https://graph.facebook.com');
    assert.equal(url.searchParams.has('access_token'), false);
    assert.equal(options.headers.Authorization, 'Bearer private-fixture-token');
    assert.equal(options.redirect, 'manual');
    if (mode === 'permission') return new Response(JSON.stringify({ error: { code: 200, message: env.META_PAGE_ACCESS_TOKEN } }), { status: 403, headers: { 'Content-Type': 'application/json' } });
    if (url.pathname.endsWith('/me')) return json({ id: mode === 'wrong_page' ? '999' : page });
    if (mode.startsWith('bulk_rejected') && url.searchParams.has('ids')
      || mode === 'bulk_rejected_invalid_single' && url.pathname.endsWith('/' + post)) {
      time += bulkDelay;
      return new Response(JSON.stringify({ error: { code: 100, message: env.META_PAGE_ACCESS_TOKEN + ' provider source text must stay private' } }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    }
    if (mode === 'bulk_rejected_permission' && url.pathname.endsWith('/' + id)) return json({ error: { code: 200 } });
    if (mode === 'bulk_permission' && url.searchParams.has('ids')) return json({ error: { code: 200 } });
    if (mode === 'invalid_post_field' && url.pathname.endsWith('/' + post)
      || mode === 'invalid_comment_field' && url.pathname.endsWith('/comments')) {
      return new Response(JSON.stringify({ error: { code: 100, message: 'Nonexistent field fixture' } }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    }
    if (mode.startsWith('removed_node_') && url.pathname.endsWith('/' + post)) {
      return new Response(JSON.stringify({ error: mode === 'removed_node_803' ? { code: 803 } : { code: 100, error_subcode: 33 } }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.searchParams.has('ids')) {
      const data = {};
      for (const key of url.searchParams.get('ids').split(',')) {
        if (mode === 'invalid_batch_post_field' && key === post || mode === 'invalid_batch_comment_field' && key === id) data[key] = { error: { code: 100, message: 'Nonexistent batch field fixture' } };
        else if (key === post) data[key] = mode === 'private_post' ? { ...sourcePost, is_published: false } : sourcePost;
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
  return { env, sqlite, helper, comment, sourcePost, calls, logs, approve, setMode: value => { mode = value; }, setBulkDelay: value => { bulkDelay = value; }, advance: milliseconds => { time += milliseconds; }, time: () => time };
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
  const reads = c.calls.filter(call => call.url.pathname.endsWith('/comments'));
  assert.ok(reads.length > 0);
  assert.ok(reads.every(call => call.url.searchParams.get('fields') === 'id,message,created_time,is_hidden,is_private'));
});

test('private comments retain no source text and can never be approved or selected publicly', async () => {
  for (const text of ['Sensitive private source text that must never be stored.', undefined]) {
    const c = setup();
    c.comment.is_private = true;
    c.comment.message = text;
    await c.helper.synchronize(c.env, { probe: true });
    const report = await c.helper.list(c.env);
    const row = report.comments[0];
    assert.equal(row.text, '');
    assert.equal(row.screeningReason, 'private');
    assert.equal(row.status, 'pending');
    assert.equal(row.pinned, false);
    assert.equal(c.sqlite.prepare('SELECT text FROM cms_facebook_comments').get().text, '');
    if (text) assert.equal(JSON.stringify(report).includes(text), false);
    await assert.rejects(c.approve(), { code: 'facebook_comments_not_eligible' });
    assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
    c.sqlite.close();
  }
});

test('an approved and pinned comment becoming private immediately loses its text, approval and public eligibility', async () => {
  const c = setup();
  await c.helper.synchronize(c.env);
  await c.approve();
  await c.approve('pin');
  const before = (await c.helper.list(c.env)).comments[0];
  c.comment.is_private = true;
  c.comment.message = 'New private content must not be copied to the database.';
  c.advance(61000);
  await c.helper.synchronize(c.env);
  const after = (await c.helper.list(c.env)).comments[0];
  assert.equal(after.text, '');
  assert.equal(after.status, 'pending');
  assert.equal(after.pinned, false);
  assert.equal(after.screeningReason, 'private');
  assert.ok(after.revision > before.revision);
  assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
  const reads = c.calls.filter(call => call.url.searchParams.get('fields')?.includes('message'));
  assert.ok(reads.every(call => call.url.searchParams.get('fields').includes('is_private')));
});

test('approval refresh reads private visibility and cannot approve source text that became private', async () => {
  const c = setup();
  await c.helper.synchronize(c.env);
  c.advance(31 * 60000);
  c.comment.is_private = true;
  await assert.rejects(c.approve(), { code: 'revision_conflict' });
  const row = (await c.helper.list(c.env)).comments[0];
  assert.equal(row.text, '');
  assert.equal(row.screeningReason, 'private');
  assert.equal(row.status, 'pending');
  const direct = c.calls.find(call => call.url.pathname.endsWith('/' + id));
  assert.equal(direct.url.searchParams.get('fields'), 'id,message,created_time,is_hidden,is_private');
  assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
});

test('missing comment visibility fields fail closed instead of being inferred public', async () => {
  for (const field of ['is_hidden', 'is_private']) {
    const c = setup();
    delete c.comment[field];
    await assert.rejects(c.helper.synchronize(c.env, { probe: true }), { code: 'facebook_comments_invalid_response' });
    assert.equal((await c.helper.list(c.env)).comments.length, 0);
    assert.equal((await c.helper.status(c.env)).lastSuccessAt, null);
    assert.equal((await c.helper.status(c.env)).lastError, 'facebook_comments_invalid_response');
    assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
    c.sqlite.close();
  }
});

test('missing discovered post visibility fails synchronization rather than silently succeeding with an empty import', async () => {
  for (const field of ['is_hidden', 'is_published']) {
    const c = setup();
    delete c.sourcePost[field];
    await assert.rejects(c.helper.synchronize(c.env), { code: 'facebook_comments_invalid_response' });
    assert.equal(c.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_facebook_comment_posts').get().n, 0);
    assert.equal((await c.helper.status(c.env)).lastSuccessAt, null);
    assert.equal((await c.helper.status(c.env)).lastError, 'facebook_comments_invalid_response');
    c.sqlite.close();
  }
});

test('missing post flags during approved-source validation preserve the prior checkpoint and never extend its validity', async () => {
  for (const field of ['is_hidden', 'is_published']) {
    const c = setup();
    await c.helper.synchronize(c.env);
    await c.approve();
    const before = (await c.helper.list(c.env)).comments[0];
    const posts = c.sqlite.prepare('SELECT * FROM cms_facebook_comment_posts').all();
    c.advance(61000);
    delete c.sourcePost[field];
    await assert.rejects(c.helper.synchronize(c.env), { code: 'facebook_comments_invalid_response' });
    const after = (await c.helper.list(c.env)).comments[0];
    assert.equal(after.sourceDeleted, false);
    assert.equal(after.validUntil, before.validUntil);
    assert.equal(after.revision, before.revision);
    assert.deepEqual(c.sqlite.prepare('SELECT * FROM cms_facebook_comment_posts').all(), posts);
    c.advance(30 * 60000);
    assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
    c.sqlite.close();
  }
});

test('plain Meta code 100 field errors preserve partial-scan checkpoints and cannot masquerade as deletions', async () => {
  for (const mode of ['invalid_post_field', 'invalid_comment_field']) {
    const c = setup();
    await c.helper.synchronize(c.env);
    c.advance(61000);
    c.setMode('partial');
    await c.helper.synchronize(c.env);
    const before = (await c.helper.list(c.env)).comments[0];
    const posts = c.sqlite.prepare('SELECT * FROM cms_facebook_comment_posts').all();
    const success = (await c.helper.status(c.env)).lastSuccessAt;
    c.advance(61000);
    c.setMode(mode);
    await assert.rejects(c.helper.synchronize(c.env), { code: 'facebook_comments_invalid_response' });
    assert.deepEqual((await c.helper.list(c.env)).comments[0], before);
    assert.deepEqual(c.sqlite.prepare('SELECT * FROM cms_facebook_comment_posts').all(), posts);
    assert.equal((await c.helper.status(c.env)).lastSuccessAt, success);
    assert.equal((await c.helper.status(c.env)).lastError, 'facebook_comments_invalid_response');
    c.sqlite.close();
  }
});

test('per-object Meta code 100 errors in multi-ID validation do not delete approved records', async () => {
  for (const mode of ['invalid_batch_post_field', 'invalid_batch_comment_field']) {
    const c = setup();
    await c.helper.synchronize(c.env);
    await c.approve();
    await c.approve('pin');
    const before = (await c.helper.list(c.env)).comments[0];
    const posts = c.sqlite.prepare('SELECT * FROM cms_facebook_comment_posts').all();
    c.advance(61000);
    c.setMode(mode);
    await assert.rejects(c.helper.synchronize(c.env), { code: 'facebook_comments_invalid_response' });
    assert.deepEqual((await c.helper.list(c.env)).comments[0], before);
    assert.deepEqual(c.sqlite.prepare('SELECT * FROM cms_facebook_comment_posts').all(), posts);
    assert.equal((await c.helper.status(c.env)).lastError, 'facebook_comments_invalid_response');
    c.sqlite.close();
  }
});

test('rejected multi-ID reads fall back to fresh individual reads without losing exact-text approval or pins', async () => {
  const c = setup();
  await c.helper.synchronize(c.env);
  await c.approve();
  await c.approve('pin');
  const before = (await c.helper.list(c.env)).comments[0];
  c.advance(31 * 60000);
  assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
  c.setMode('bulk_rejected');
  await c.helper.synchronize(c.env);
  const after = (await c.helper.list(c.env)).comments[0];
  assert.equal(after.status, 'approved');
  assert.equal(after.pinned, true);
  assert.equal(after.revision, before.revision);
  assert.ok(Date.parse(after.validUntil) > c.time());
  assert.equal((await c.helper.publicData(c.env)).comments.length, 1);
  assert.equal((await c.helper.status(c.env)).lastError, null);
  assert.ok(c.calls.some(call => call.url.pathname.endsWith('/' + post) && call.url.searchParams.get('fields') === 'id,is_hidden,is_published'));
  assert.ok(c.calls.some(call => call.url.pathname.endsWith('/' + id) && call.url.searchParams.get('fields') === 'id,message,created_time,is_hidden,is_private'));
  assert.equal(c.logs.join('').includes(c.env.META_PAGE_ACCESS_TOKEN), false);
  assert.equal(c.logs.join('').includes('provider source text'), false);
  assert.deepEqual(JSON.parse(c.logs[0]), { event: 'facebook_comments_provider_failed', operation: 'approved_posts', httpStatus: 400, providerCode: 100, providerSubcode: null, unsupportedField: null });
  c.sqlite.close();
});

test('individual-read fallback still removes approval for edited, private or hidden source comments', async () => {
  for (const change of ['edited', 'private', 'hidden']) {
    const c = setup();
    await c.helper.synchronize(c.env);
    await c.approve();
    await c.approve('pin');
    c.advance(31 * 60000);
    c.setMode('bulk_rejected');
    if (change === 'edited') c.comment.message = 'An edited comment needs explicit review again.';
    if (change === 'private') c.comment.is_private = true;
    if (change === 'hidden') c.comment.is_hidden = true;
    await c.helper.synchronize(c.env);
    const row = (await c.helper.list(c.env)).comments[0];
    assert.equal(row.status, 'pending');
    assert.equal(row.pinned, false);
    if (change === 'private') assert.equal(row.text, '');
    assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
    c.sqlite.close();
  }
});

test('a rejected individual fallback never deletes a source or extends its prior verification', async () => {
  const c = setup();
  await c.helper.synchronize(c.env);
  await c.approve();
  const before = (await c.helper.list(c.env)).comments[0];
  c.advance(31 * 60000);
  c.setMode('bulk_rejected_invalid_single');
  await assert.rejects(c.helper.synchronize(c.env), { code: 'facebook_comments_invalid_response' });
  assert.deepEqual((await c.helper.list(c.env)).comments[0], before);
  assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
  assert.deepEqual(JSON.parse(c.logs.at(-1)), { event: 'facebook_comments_sync_failed', reason: 'facebook_comments_invalid_response', phase: 'approved_sources', detail: 'provider_parameter' });
  c.sqlite.close();
});

test('approved-source fallback stops within its budget and releases the sync lease without extending validity', async () => {
  const c = setup();
  await c.helper.synchronize(c.env);
  await c.approve();
  const before = (await c.helper.list(c.env)).comments[0];
  c.advance(31 * 60000);
  c.setMode('bulk_rejected');
  c.setBulkDelay(180000);
  const count = c.calls.length;
  await assert.rejects(c.helper.synchronize(c.env), { code: 'facebook_comments_timeout', status: 504 });
  assert.equal(c.calls.length - count, 2); // Identity and the rejected bulk read, no late fallback.
  assert.deepEqual((await c.helper.list(c.env)).comments[0], before);
  assert.equal(c.sqlite.prepare('SELECT lease_until FROM cms_facebook_comments_state').get().lease_until, 0);
  assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
  c.sqlite.close();
});

test('bulk or individual comment permission failures stay actionable and never refresh approval validity', async () => {
  for (const mode of ['bulk_permission', 'bulk_rejected_permission']) {
    const c = setup();
    await c.helper.synchronize(c.env);
    await c.approve();
    const before = (await c.helper.list(c.env)).comments[0];
    c.advance(31 * 60000);
    c.setMode(mode);
    const count = c.calls.length;
    await assert.rejects(c.helper.synchronize(c.env), { code: 'facebook_comments_permission_required', status: 403 });
    assert.deepEqual((await c.helper.list(c.env)).comments[0], before);
    assert.equal((await c.helper.status(c.env)).lastError, 'facebook_comments_permission_required');
    assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
    if (mode === 'bulk_permission') assert.equal(c.calls.length - count, 2); // No fallback for denied access.
    c.sqlite.close();
  }
});

test('confirmed inaccessible-node errors still remove the source from public eligibility', async () => {
  for (const mode of ['removed_node_803', 'removed_node_100_33']) {
    const c = setup();
    await c.helper.synchronize(c.env);
    await c.approve();
    await c.approve('pin');
    c.advance(61000);
    c.setMode(mode);
    await c.helper.synchronize(c.env);
    const row = (await c.helper.list(c.env)).comments[0];
    assert.equal(row.sourceDeleted, true);
    assert.equal(row.status, 'pending');
    assert.equal(row.pinned, false);
    assert.equal(c.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_facebook_comment_posts').get().n, 0);
    assert.deepEqual((await c.helper.publicData(c.env)).comments, []);
    c.sqlite.close();
  }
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

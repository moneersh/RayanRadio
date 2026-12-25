import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { createPublishingCenter } from '../../../server/cms/publishing.mjs';
import { ADMIN_EMAIL, csrfToken } from '../../../server/cms/auth.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const ORIGIN = 'https://admin.rayanfm.net';
const BASE = '/api/admin/publishing/posts';
const EDITOR = 'editor@example.test';
const ADMIN = 'admin@example.test';
const OTHER = 'other@example.test';
const LIMITED = 'breaking@example.test';
const DELEGATE_OWNER = 'delegated-owner@example.test';
const draft = overrides => ({ title: 'Local newsroom report', slug: 'local-newsroom-report', summary: 'A report from the community.', body: 'Rayan FM reports local community news.', author: 'Rayan FM', channels: ['website'], ...overrides });
const identity = email => ({ email, sub: 'google-subject-' + email, token: 'verified-access-session-' + email });

async function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON');
  const migrations = new globalThis.URL('../../../deployment/cms/migrations/', import.meta.url);
  for (const filename of readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new globalThis.URL(filename, migrations), 'utf8'));
  }
  const queries = [], authCalls = [], logs = [];
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values.map(value => value instanceof ArrayBuffer ? new Uint8Array(value) : value)),
    execute() { queries.push(sql); return { success: true, results: sqlite.prepare(sql).all(...args).map(row => ({ ...row })) }; },
    async first() { return this.execute().results[0] || null; },
    async all() { return this.execute(); },
    async run() { const result = sqlite.prepare(sql).run(...args); return { success: true, meta: { changes: Number(result.changes) } }; },
  });
  const env = { CMS_CSRF_SECRET: 'newsroom-route-test-secret-at-least-thirty-two-characters', CMS_PUBLISHING_ENABLED: 'true',
    AI: { async run() {} }, CMS_DB: { prepare: sql => statement(sql), async batch(operations) {
      sqlite.exec('BEGIN');
      try { const result = operations.map(operation => operation.execute()); sqlite.exec('COMMIT'); return result; }
      catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    } },
  };
  const ready = { configured: true };
  const center = createPublishingCenter({ enforceNewsroom: true,
    translate: async (_ai, source) => ({ language: 'ar', title: 'خبر من الريان', summary: source.summary ? 'ملخص الخبر.' : '', body: 'نص الخبر المترجم.', author: source.author ? 'فريق الريان' : '' }),
    provider: { status: () => ({ enabled: true, channels: { website: ready, facebook: ready, instagram: ready } }) },
  });
  const authenticated = (kind, primaryOnly = false) => async request => {
    authCalls.push(kind);
    const email = request.headers.get('X-Test-Verified-Google-Identity');
    if (!email) throw new CmsError('sign_in_required', 401);
    if (primaryOnly && email !== ADMIN_EMAIL) throw new CmsError('access_denied', 403);
    // JWT signature/issuer/audience checks are covered by newsroom-access tests.
    // This boundary deliberately still returns revoked identities so the real
    // Worker must re-read active membership for every request.
    return identity(email);
  };
  const worker = createCmsWorker({ publishingCenter: center,
    authenticate: authenticated('legacy-owner', true), authenticateHr: authenticated('hr-owner', true),
    authenticateNewsroom: authenticated('google-newsroom'), logger: { error: value => logs.push(value) },
  });
  const seed = (email, role = 'writer', categories = ['general'], canPublish = false) => sqlite.prepare(`INSERT INTO newsroom_memberships
    (email,role,category_ids_json,can_publish,updated_at,updated_by,mutation_token) VALUES(?,?,?,?,?,?,?)`).run(
    email, role, categories === null ? null : JSON.stringify(categories), canPublish ? 1 : 0, Date.now(), ADMIN_EMAIL, email);
  seed(EDITOR); seed(OTHER); seed(ADMIN, 'manager', ['general'], true); seed(LIMITED, 'manager', ['breaking-news'], true);
  seed(DELEGATE_OWNER, 'legacy-owner', null, true);
  const call = async (path, { email = EDITOR, method = 'GET', body, csrf = true, headers = {} } = {}) => {
    const values = new globalThis.Headers(headers);
    if (email !== null) values.set('X-Test-Verified-Google-Identity', email);
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      if (!values.has('Origin')) values.set('Origin', ORIGIN);
      if (csrf && email) values.set('X-CSRF-Token', typeof csrf === 'string' ? csrf : await csrfToken(identity(email), env));
    }
    let payload;
    if (body !== undefined) {
      values.set('Content-Type', 'application/json'); payload = JSON.stringify(body);
    }
    return worker.fetch(new globalThis.Request(ORIGIN + path, { method, headers: values, body: payload }), env);
  };
  return { sqlite, env, worker, center, call, seed, queries, authCalls, logs, close: () => sqlite.close() };
}

async function json(response, status = 200) {
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}

test('Newsroom staff receive verified Google session roles and category permissions without legacy CMS or HR access', async t => {
  const f = await fixture(); t.after(f.close);
  const response = await f.call('/api/admin/session');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  assert.match(response.headers.get('Cache-Control'), /no-store/);
  const session = await json(response);
  assert.equal(session.email, EDITOR); assert.ok(session.csrfToken.length > 20);
  assert.equal(session.newsroomRole, 'writer'); assert.equal(session.newsroomCanPublish, false);
  assert.deepEqual(session.newsroomCategories, ['general']); assert.equal(session.cmsAccess, false);
  assert.equal(session.hrRole, null); assert.deepEqual(session.hrPermissions, []); assert.equal(session.platformOwner, false);
  assert.ok(session.newsroomPermissions.includes('newsroom.posts.create'));
  assert.ok(!session.newsroomPermissions.includes('newsroom.members.manage'));
  for (const path of ['/api/admin/staff', '/api/admin/programs', '/api/admin/radio/connection', '/api/admin/hr/members', '/api/admin/hr/opportunities']) {
    assert.equal((await f.call(path)).status, 403, path);
  }
  for (const email of [ADMIN, DELEGATE_OWNER]) {
    assert.equal((await f.call('/api/admin/staff', { email })).status, 403, email);
    assert.equal((await f.call('/api/admin/hr/members', { email })).status, 403, email);
    assert.equal((await f.call('/api/admin/newsroom/members', { email })).status, email === ADMIN ? 200 : 403, email);
  }
  const primary = await json(await f.call('/api/admin/session', { email: ADMIN_EMAIL }));
  assert.equal(primary.cmsAccess, true); assert.equal(primary.platformOwner, true); assert.equal(primary.newsroomRole, 'owner');
  assert.equal((await f.call('/api/admin/staff', { email: ADMIN_EMAIL })).status, 200);
  assert.deepEqual(f.logs, []);
});

test('real publishing HTTP endpoints apply author and category scope to creation, reads and totals', async t => {
  const f = await fixture(); t.after(f.close);
  const own = await json(await f.call(BASE, { method: 'POST', body: draft() }), 201);
  assert.equal(own.state, 'draft'); assert.equal(own.newsroom.authorEmail, EDITOR);
  assert.equal(own.newsroom.categoryId, 'general'); assert.equal(own.translation.status, 'current');
  const outside = await json(await f.call(BASE, { email: ADMIN_EMAIL, method: 'POST', body: draft({ slug: 'owner-breaking-report', categoryId: 'breaking-news' }) }), 201);
  const list = await json(await f.call(BASE));
  assert.equal(list.total, 1); assert.equal(list.posts.length, 1); assert.equal(list.posts[0].id, own.id);
  assert.equal((await f.call(`${BASE}/${own.id}`, { email: OTHER })).status, 403);
  assert.equal((await f.call(`${BASE}/${own.id}`, { email: LIMITED })).status, 403);
  assert.equal((await f.call(`${BASE}/${outside.id}`)).status, 403);
  const empty = await json(await f.call(BASE, { email: LIMITED }));
  assert.equal(empty.total, 1); assert.equal(empty.posts[0].id, outside.id);
  assert.equal((await f.call(BASE, { method: 'POST', body: draft({ slug: 'forbidden-category', categoryId: 'breaking-news' }) })).status, 403);
  assert.equal((await f.call(`${BASE}/${own.id}`, { email: OTHER, method: 'PUT', body: { ...draft(), revision: own.revision } })).status, 403);
  assert.equal((await f.call(`${BASE}/${own.id}/publish`, { method: 'POST', body: { revision: own.revision } })).status, 403);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM cms_publishing_posts').get().n, 2);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM cms_publishing_deliveries').get().n, 0);
});

test('every Newsroom mutation requires same-origin session CSRF before touching data', async t => {
  const f = await fixture(); t.after(f.close);
  for (const options of [
    { csrf: false }, { csrf: 'incorrect' }, { headers: { Origin: 'https://untrusted.example' } },
    { headers: { 'Sec-Fetch-Site': 'cross-site' } }, { csrf: await csrfToken(identity(OTHER), f.env) },
  ]) assert.equal((await f.call(BASE, { method: 'POST', body: draft(), ...options })).status, 403);
  assert.equal((await f.call(BASE, { email: null, method: 'POST', body: draft(), csrf: false })).status, 401);
  assert.equal((await f.call('/api/admin/newsroom/members', { email: ADMIN_EMAIL, method: 'PUT', csrf: false,
    body: { email: 'new@example.test', role: 'writer', active: true, categoryIds: ['general'], canPublish: false } })).status, 403);
  assert.equal((await f.call('/api/admin/newsroom/settings', { email: ADMIN_EMAIL, method: 'PUT', csrf: false,
    body: { announcementAr: '', announcementEn: '', announcementEnabled: false, liveNow: false, revision: 1 } })).status, 403);
  assert.equal((await f.call('/api/admin/media', { method: 'POST', csrf: false })).status, 403);
  assert.equal((await f.call('/api/admin/media', { method: 'POST' })).status, 415, 'Authorized Newsroom identity reaches media validation only after CSRF');
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM cms_publishing_posts').get().n, 0);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM newsroom_notifications').get().n, 0);
});

test('only the platform owner assigns roles, queues welcome mail and revokes access on the next HTTP request', async t => {
  const f = await fixture(); t.after(f.close);
  const input = { email: 'new-editor@example.test', role: 'writer', active: true, categoryIds: ['general'], canPublish: false };
  for (const email of [EDITOR, ADMIN, DELEGATE_OWNER]) {
    assert.equal((await f.call('/api/admin/newsroom/members', { email, method: 'PUT', body: input })).status, 403);
  }
  const saved = await json(await f.call('/api/admin/newsroom/members', { email: ADMIN_EMAIL, method: 'PUT', body: input }));
  assert.equal(saved.member.email, input.email); assert.equal(saved.notification, 'queued');
  assert.equal((await json(await f.call('/api/admin/session', { email: input.email }))).newsroomRole, 'writer');
  const notice = f.sqlite.prepare('SELECT * FROM newsroom_notifications WHERE recipient=?').get(input.email);
  assert.equal(notice.event, 'role_assigned'); assert.equal(notice.status, 'pending');
  assert.equal(JSON.parse(notice.payload_json).assignedBy, ADMIN_EMAIL);
  const removed = await f.call('/api/admin/newsroom/members', { email: ADMIN_EMAIL, method: 'DELETE', body: { email: input.email, revision: saved.member.revision } });
  assert.equal(removed.status, 200);
  assert.equal((await f.call('/api/admin/session', { email: input.email })).status, 403);
  assert.equal((await f.call(BASE, { email: input.email })).status, 403);
  assert.equal((await f.call(BASE, { email: input.email, method: 'POST', body: draft() })).status, 403);
  assert.equal((await f.call('/api/admin/media', { email: input.email, method: 'POST' })).status, 403);
  assert.deepEqual(f.sqlite.prepare('SELECT event FROM newsroom_notifications WHERE recipient=? ORDER BY rowid').all(input.email).map(row => row.event), ['role_assigned', 'role_revoked']);
});

test('permanent membership deletion is owner-only, revisioned, audited and prevents future access', async t => {
  const f = await fixture(); t.after(f.close);
  const path = `/api/admin/newsroom/members/${encodeURIComponent(EDITOR)}`;
  assert.equal((await f.call(path, { email: EDITOR, method: 'DELETE', body: { revision: 1 } })).status, 403);
  assert.equal((await f.call(`/api/admin/newsroom/members/${encodeURIComponent(ADMIN_EMAIL)}`, { email: ADMIN_EMAIL, method: 'DELETE', body: { revision: 0 } })).status, 400);
  assert.equal((await f.call(path, { email: ADMIN_EMAIL, method: 'DELETE', body: { revision: 2 } })).status, 409);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS total FROM newsroom_memberships WHERE email=?').get(EDITOR).total, 1);
  const response = await f.call(path, { email: ADMIN_EMAIL, method: 'DELETE', body: { revision: 1 } });
  assert.deepEqual(await json(response), { deleted: true, email: EDITOR });
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS total FROM newsroom_memberships WHERE email=?').get(EDITOR).total, 0);
  assert.equal(f.sqlite.prepare("SELECT action FROM newsroom_audit WHERE entity_type='membership' AND entity_id=?").get(EDITOR).action, 'membership_deleted');
  assert.deepEqual(f.sqlite.prepare('SELECT event FROM newsroom_notifications WHERE recipient=?').all(EDITOR).map(row => row.event), ['role_revoked']);
  assert.equal((await f.call('/api/admin/session', { email: EDITOR })).status, 403);
  assert.equal((await f.call(path, { email: ADMIN_EMAIL, method: 'DELETE', body: { revision: 1 } })).status, 404);
});

test('a permanently deleted member can be assigned again without a notification collision', async t => {
  const f = await fixture(); t.after(f.close);
  const email = 'readd@example.test';
  const input = { email, role: 'manager', active: true, categoryIds: null, canPublish: true, canPublishAnnouncements: true, canPublishBreakingNews: true };
  const first = await json(await f.call('/api/admin/newsroom/members', { email: ADMIN_EMAIL, method: 'PUT', body: input }));
  assert.equal(first.member.revision, 1);
  const deleted = await f.call(`/api/admin/newsroom/members/${encodeURIComponent(email)}`, { email: ADMIN_EMAIL, method: 'DELETE', body: { revision: first.member.revision } });
  assert.equal(deleted.status, 200);
  const again = await json(await f.call('/api/admin/newsroom/members', { email: ADMIN_EMAIL, method: 'PUT', body: input }));
  assert.equal(again.member.email, email); assert.equal(again.member.revision, 1);
  assert.deepEqual(await json(await f.call('/api/admin/session', { email })).then(session => session.newsroomRole), 'manager');
  assert.deepEqual(f.sqlite.prepare('SELECT event FROM newsroom_notifications WHERE recipient=? ORDER BY rowid').all(email).map(row => row.event), ['role_assigned', 'role_revoked', 'role_assigned']);
});

test('HTTP editorial commands cannot bypass an article owner gate and owner approval queues one publication', async t => {
  const f = await fixture(); t.after(f.close);
  let post = await json(await f.call(BASE, { method: 'POST', body: draft({ requireOwnerApproval: true, reviewerEmail: ADMIN }) }), 201);
  post = await json(await f.call(`${BASE}/${post.id}/submit`, { method: 'POST', body: { revision: post.revision } }));
  post = await json(await f.call(`${BASE}/${post.id}/approve`, { email: ADMIN, method: 'POST', body: { revision: post.revision } }));
  assert.equal(post.state, 'approved'); assert.equal(post.newsroom.ownerApprovalPending, true);
  assert.equal((await f.call(`${BASE}/${post.id}/schedule`, { email: ADMIN, method: 'POST', body: { revision: post.revision, scheduledAt: null } })).status, 403);
  assert.equal((await f.call(`${BASE}/${post.id}/owner-approve`, { email: ADMIN, method: 'POST', body: { revision: post.revision } })).status, 403);
  post = await json(await f.call(`${BASE}/${post.id}/owner-approve`, { email: ADMIN_EMAIL, method: 'POST', body: { revision: post.revision } }));
  assert.equal(post.state, 'scheduled'); assert.equal(post.newsroom.ownerApprovalPending, false);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM cms_publishing_deliveries').get().n, 1);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM newsroom_notifications WHERE event='owner_approval_requested'").get().n, 1, 'Only the platform owner receives an owner-approval alert');
});

test('Publisher HTTP edits immediately return reviewed content to draft and notify its Writer', async t => {
  const f = await fixture(); t.after(f.close);
  const publisher = 'publisher@example.test';
  f.seed(publisher, 'publisher', ['general'], true);
  let post = await json(await f.call(BASE, { method: 'POST', body: draft({ reviewerEmail: publisher, requireOwnerApproval: true }) }), 201);
  post = await json(await f.call(`${BASE}/${post.id}/submit`, { method: 'POST', body: { revision: post.revision } }));
  const reviewed = await json(await f.call(`${BASE}/${post.id}`, { email: publisher }));
  assert.ok(reviewed.newsroom.availableActions.includes('update'));
  const beforeRevision = post.revision;
  post = await json(await f.call(`${BASE}/${post.id}`, { email: publisher, method: 'PUT', body: {
    ...draft({ title: 'A corrected newsroom report' }), revision: post.revision,
  } }));
  assert.equal(post.state, 'draft'); assert.equal(post.revision, beforeRevision + 1); assert.equal(post.newsroom.authorEmail, EDITOR);
  const notices = f.sqlite.prepare('SELECT recipient,event,payload_json FROM newsroom_notifications ORDER BY rowid').all();
  assert.equal(notices.some(value => value.event === 'edit_approval_requested'), false);
  assert.equal(notices.at(-1).event, 'article_edited'); assert.equal(notices.at(-1).recipient, EDITOR);
  assert.deepEqual(JSON.parse(notices.at(-1).payload_json).changes, ['title']);
  post = await json(await f.call(`${BASE}/${post.id}/submit`, { method: 'POST', body: { revision: post.revision } }));
  assert.equal((await f.call(`${BASE}/${post.id}/publish`, { email: publisher, method: 'POST', body: { revision: post.revision } })).status, 403);
  post = await json(await f.call(`${BASE}/${post.id}/owner-approve`, { email: ADMIN_EMAIL, method: 'POST', body: { revision: post.revision } }));
  for (const action of ['publish', 'schedule', 'cancel', 'retry', 'expiry', 'retry-removal', 'delete', 'unpublish']) {
    assert.equal((await f.call(`${BASE}/${post.id}/${action}`, { email: publisher, method: 'POST', body: { revision: post.revision } })).status, 403, action);
  }
});

test('legacy owner memberships cannot enter the Newsroom, review articles or acquire owner authority through HTTP', async t => {
  const f = await fixture(); t.after(f.close);
  for (const path of ['/api/admin/session', '/api/admin/newsroom/settings', '/api/admin/newsroom/categories', '/api/admin/newsroom/announcements', BASE]) {
    assert.equal((await f.call(path, { email: DELEGATE_OWNER })).status, 403, path);
  }
  const reviewerResponse = await json(await f.call('/api/admin/newsroom/reviewers?categoryId=general', { email: ADMIN_EMAIL }));
  assert.equal(reviewerResponse.reviewers.some(value => value.email === DELEGATE_OWNER), false);
  assert.equal((await f.call(BASE, { method: 'POST', body: draft({ reviewerEmail: DELEGATE_OWNER }) })).status, 400);
  const before = f.sqlite.prepare('SELECT COUNT(*) total FROM newsroom_notifications').get().total;
  for (const [email, revision] of [['new-owner@example.test', undefined], [ADMIN, 1]]) {
    const response = await f.call('/api/admin/newsroom/members', { email: ADMIN_EMAIL, method: 'PUT', body: {
      email, role: 'owner', active: true, categoryIds: null, canPublish: true, ...(revision ? { revision } : {}),
    } });
    assert.equal(response.status, 400);
  }
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) total FROM newsroom_notifications').get().total, before);
  assert.equal((await json(await f.call('/api/admin/session', { email: ADMIN_EMAIL }))).platformOwner, true);
});

test('public announcement API exposes exactly five safe fields with bounded CORS and no authentication', async t => {
  const f = await fixture(); t.after(f.close);
  f.sqlite.prepare(`UPDATE newsroom_settings SET announcement_ar=?,announcement_en=?,announcement_enabled=1,live_now=1,
    updated_by=?,mutation_token='private-configuration-token' WHERE id=1`).run('خبر عاجل من الريان', 'Breaking news from Rayan', ADMIN_EMAIL);
  const before = f.authCalls.length;
  const response = await f.call('/api/public/newsroom', { email: null, headers: { Origin: 'https://rayanfm.net' } });
  const data = await json(response);
  assert.deepEqual(data, { announcementAr: 'خبر عاجل من الريان', announcementEn: 'Breaking news from Rayan', announcementEnabled: true, liveNow: true, expiresAt: null });
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://rayanfm.net');
  assert.equal(response.headers.get('Access-Control-Allow-Credentials'), null);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(f.authCalls.length, before);
  const serialized = JSON.stringify(data);
  for (const privateValue of [ADMIN_EMAIL, EDITOR, 'private-configuration-token', 'newsroomRole', 'revision']) assert.ok(!serialized.includes(privateValue));
  const preflight = await f.call('/api/public/newsroom', { email: null, method: 'OPTIONS', headers: { Origin: 'https://rayanfm.net', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'Accept' } });
  assert.equal(preflight.status, 204);
  assert.equal((await f.call('/api/public/newsroom', { email: null, headers: { Origin: 'https://untrusted.example' } })).status, 403);
  assert.equal((await f.call('/api/public/newsroom?members=1', { email: null })).status, 400);
  assert.equal((await f.call('/api/public/newsroom', { email: null, method: 'POST', body: {} })).status, 405);
  assert.equal(f.authCalls.length, before);
});

test('public announcement HTTP reads hide an expired banner while retaining its safe text and deadline', async t => {
  const f = await fixture(); t.after(f.close);
  f.sqlite.prepare("UPDATE newsroom_settings SET announcement_ar='خبر محفوظ',announcement_en='Saved breaking news',announcement_enabled=1,live_now=1,expires_at=1 WHERE id=1").run();
  const response = await f.call('/api/public/newsroom', { email: null });
  assert.deepEqual(await json(response), { announcementAr: 'خبر محفوظ', announcementEn: 'Saved breaking news', announcementEnabled: false, liveNow: false,
    expiresAt: '1970-01-01T00:00:00.001Z' });
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const persisted = f.sqlite.prepare('SELECT announcement_enabled,live_now,expires_at FROM newsroom_settings').get();
  assert.deepEqual({ ...persisted }, { announcement_enabled: 1, live_now: 1, expires_at: 1 });
});

test('category deletion is owner-only, same-origin and CSRF protected through the actual Worker', async t => {
  const f = await fixture(); t.after(f.close);
  const category = { id: 'culture', nameAr: 'ثقافة', nameEn: 'Culture', active: true, ownerApproval: true };
  await json(await f.call('/api/admin/newsroom/categories', { email: ADMIN_EMAIL, method: 'PUT', body: category }));
  const path = '/api/admin/newsroom/categories/culture';
  for (const email of [EDITOR, ADMIN, DELEGATE_OWNER]) assert.equal((await f.call(path, { email, method: 'DELETE', body: { revision: 1 } })).status, 403);
  for (const options of [{ csrf: false }, { csrf: 'invalid' }, { headers: { Origin: 'https://untrusted.example' } }, { headers: { 'Sec-Fetch-Site': 'cross-site' } }]) assert.equal((await f.call(path, { email: ADMIN_EMAIL, method: 'DELETE', body: { revision: 1 }, ...options })).status, 403);
  assert.equal((await f.call(path, { email: null, method: 'DELETE', body: { revision: 1 } })).status, 401);
  assert.equal(f.sqlite.prepare("SELECT count(*) AS total FROM newsroom_categories WHERE id='culture'").get().total, 1);
  assert.deepEqual(await json(await f.call(path, { email: ADMIN_EMAIL, method: 'DELETE', body: { revision: 1 } })), { deleted: true, id: 'culture' });
  assert.equal((await f.call(path, { email: ADMIN_EMAIL, method: 'DELETE', body: { revision: 1 } })).status, 404);
  assert.equal(f.sqlite.prepare("SELECT count(*) AS total FROM newsroom_audit WHERE action='category_deleted'").get().total, 1);
});

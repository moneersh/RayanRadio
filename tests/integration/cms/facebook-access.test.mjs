import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { ADMIN_EMAIL, csrfToken } from '../../../server/cms/auth.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';
import { createFacebookFinancialAccess, projectFacebookFinancials } from '../../../server/cms/facebook-access.mjs';

const origin = 'https://admin.rayanfm.net';
const base = '/api/admin/analytics/facebook';
const viewer = 'viewer@example.test';
const earnings = { status: 'available', value: 12.34, source: 'total_video_ad_break_earnings', period: 'lifetime',
  currency: 'USD', unit: 'major_currency', reason: null, asOf: '2026-12-29T12:00:00Z' };

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  for (const name of ['0013_publishing.sql', '0024_newsroom.sql', '0025_newsroom_announcements.sql', '0027_newsroom_member_names.sql', '0028_breaking_news_expiry.sql', '0029_newsroom_role_catalog.sql', '0033_facebook_financial_access.sql']) {
    sqlite.exec(readFileSync(new URL(`../../../deployment/cms/migrations/${name}`, import.meta.url), 'utf8'));
  }
  sqlite.prepare("UPDATE newsroom_roles SET permissions_json=? WHERE id='writer'").run(JSON.stringify(['newsroom.access', 'newsroom.analytics.facebook.read']));
  sqlite.prepare(`INSERT INTO newsroom_memberships(email,role,active,category_ids_json,revision,updated_at,updated_by,mutation_token)
    VALUES(?,'writer',1,NULL,1,1,?,'facebook-reader')`).run(viewer, ADMIN_EMAIL);
  const statement = (sql, values = []) => ({
    bind: (...args) => statement(sql, args),
    async first() { return sqlite.prepare(sql).get(...values) || null; },
    async all() { return { results: sqlite.prepare(sql).all(...values) }; },
    async run() { return { meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }; },
  });
  const env = { CMS_DB: { prepare: sql => statement(sql), batch: async () => [] }, CMS_CSRF_SECRET: 'facebook-access-test-secret-more-than-32-characters' };
  let email = viewer, providerWait;
  const identity = () => ({ email, sub: `verified-${email}`, token: 'verified-fixture-token', platformOwner: true, cmsAccess: true });
  const calls = { reports: 0, videos: 0, oauth: 0, writes: 0 };
  const rawReport = { page: { id: '160133870515753', name: 'Rayan FM' }, range: '28d', revenue: { approximateEarnings: earnings } };
  const rawVideos = { items: [{ id: '12345', title: 'Video', views: { value: 100 }, estimatedEarnings: earnings }] };
  const worker = createCmsWorker({
    authenticate: async () => { if (email !== ADMIN_EMAIL) throw new CmsError('access_denied', 403); return identity(); },
    authenticateNewsroom: async () => identity(),
    facebookFinancialAccess: createFacebookFinancialAccess({ now: () => 123456 }),
    facebookOAuth: {
      environment: async settings => settings,
      status: async () => { calls.oauth++; return { configured: true }; },
      start: async () => { calls.oauth++; return { authorizationUrl: 'https://www.facebook.com/v27.0/dialog/oauth', cookie: 'fixture=1; Secure; HttpOnly' }; },
      disconnect: async () => { calls.oauth++; return { disconnected: true }; },
    },
    facebookAnalytics: async () => { calls.reports++; await providerWait; return rawReport; },
    facebookVideos: async () => { calls.videos++; await providerWait; return rawVideos; },
    facebookStatus: async () => ({ configured: true, pageId: '160133870515753', graphVersion: 'v27.0' }),
    storeFactory: () => ({ consumeWriteRate: async () => { calls.writes++; } }),
    logger: { error() {} },
  });
  const request = (path = base, options) => worker.fetch(new Request(origin + path, options), env);
  const mutation = async (path, method, input, csrf = true) => request(path, { method,
    headers: { Origin: origin, 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-Token': await csrfToken(identity(), env) } : {}) },
    ...(input === undefined ? {} : { body: JSON.stringify(input) }),
  });
  return { sqlite, env, request, mutation, calls, rawReport, rawVideos, as: value => { email = value; }, waitForProvider: value => { providerWait = value; } };
}

test('financial access defaults to owner only and both choices persist with exact owner audit identity', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  assert.deepEqual(await (await f.request(base + '/access')).json(), { visibility: 'owner_only', canViewFinancials: false, canManage: false });
  f.as(ADMIN_EMAIL);
  for (const visibility of ['newsroom_viewers', 'owner_only']) {
    const response = await f.mutation(base + '/access', 'PUT', { visibility });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { visibility, canViewFinancials: true, canManage: true });
    const row = f.sqlite.prepare('SELECT * FROM cms_facebook_financial_settings').get();
    assert.equal(row.visibility, visibility); assert.equal(row.updated_by, ADMIN_EMAIL); assert.equal(row.updated_at, 123456);
  }
});

test('reader responses redact earnings server-side without mutating full reports held by the cache', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  for (const path of [base, base + '/videos']) {
    const response = await f.request(path); assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    const body = await response.json();
    const metric = body.revenue?.approximateEarnings || body.items[0].estimatedEarnings;
    assert.equal(metric.value, null); assert.equal(metric.currency, null); assert.equal(metric.reason, 'financial_access_restricted');
    assert.equal(body.financialAccess.canViewFinancials, false);
  }
  assert.equal(f.rawReport.revenue.approximateEarnings.value, 12.34);
  assert.equal(f.rawVideos.items[0].estimatedEarnings.value, 12.34);
  f.as(ADMIN_EMAIL);
  assert.equal((await (await f.request(base + '/videos')).json()).items[0].estimatedEarnings.value, 12.34);
  await f.mutation(base + '/access', 'PUT', { visibility: 'newsroom_viewers' });
  f.as(viewer);
  assert.equal((await (await f.request(base)).json()).revenue.approximateEarnings.value, 12.34);
  assert.equal((await (await f.request(base + '/videos')).json()).items[0].estimatedEarnings.value, 12.34);
});

test('newsroom readers cannot change either visibility, earnings, or the Facebook connection even with valid CSRF', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  for (const [path, method, input] of [
    [base + '/access', 'PUT', { visibility: 'newsroom_viewers' }], [base, 'PUT', { earnings: 999 }],
    ['/api/admin/oauth/facebook/connect', 'POST', {}], ['/api/admin/oauth/facebook/connection', 'DELETE', undefined],
  ]) assert.equal((await f.mutation(path, method, input)).status, 403, `${method} ${path}`);
  assert.equal((await f.request('/api/admin/oauth/facebook/status')).status, 403);
  assert.equal(f.calls.oauth, 0); assert.equal(f.calls.writes, 0);
  assert.equal(f.sqlite.prepare('SELECT visibility FROM cms_facebook_financial_settings').get().visibility, 'owner_only');
});

test('owner visibility updates require CSRF and accept only the two modes, never editable monetary values', async t => {
  const f = fixture(); t.after(() => f.sqlite.close()); f.as(ADMIN_EMAIL);
  assert.equal((await f.mutation(base + '/access', 'PUT', { visibility: 'newsroom_viewers' }, false)).status, 403);
  for (const body of [{}, { visibility: 'public' }, { visibility: 'newsroom_viewers', earnings: 50 }, { visibility: 'owner_only', email: viewer }]) {
    assert.equal((await f.mutation(base + '/access', 'PUT', body)).status, 400);
  }
  assert.equal(f.sqlite.prepare('SELECT visibility FROM cms_facebook_financial_settings').get().visibility, 'owner_only');
  const response = await f.request(base + '/access', { headers: { Origin: 'https://evil.example' } });
  assert.equal(response.status, 403);
});

test('mode changes and role revocation apply to a report that is already awaiting the provider', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  f.sqlite.exec("UPDATE cms_facebook_financial_settings SET visibility='newsroom_viewers'");
  let release;
  f.waitForProvider(new Promise(resolve => { release = resolve; }));
  const pending = f.request(base + '/videos');
  while (!f.calls.videos) await new Promise(resolve => setImmediate(resolve));
  f.sqlite.exec("UPDATE cms_facebook_financial_settings SET visibility='owner_only'");
  release();
  assert.equal((await (await pending).json()).items[0].estimatedEarnings.value, null);
  f.waitForProvider(new Promise(resolve => { release = resolve; }));
  const revoked = f.request(base);
  while (!f.calls.reports) await new Promise(resolve => setImmediate(resolve));
  f.sqlite.prepare('UPDATE newsroom_memberships SET active=0 WHERE email=?').run(viewer);
  release();
  assert.equal((await revoked).status, 403);
});

test('Facebook permission is explicit, freshly checked and never grants other station reports', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  assert.equal((await f.request(base)).status, 200);
  for (const path of ['/api/admin/analytics/website', '/api/admin/analytics/radio', '/api/admin/analytics/youtube', '/api/admin/analytics/instagram']) {
    assert.equal((await f.request(path)).status, 403, path);
  }
  f.sqlite.prepare("UPDATE newsroom_roles SET permissions_json='[\"newsroom.access\"]' WHERE id='writer'").run();
  for (const path of [base, base + '/access', base + '/status', base + '/videos']) assert.equal((await f.request(path)).status, 403);
});

test('restricted projections discard unapproved money metadata instead of exposing nested raw amounts', () => {
  const raw = { revenue: { custom: { ...earnings, raw: { cents: 1234 }, payoutAccount: 'private-account' } } };
  const projected = projectFacebookFinancials(raw, { visibility: 'owner_only', canViewFinancials: false, canManage: false });
  assert.equal(JSON.stringify(projected).includes('private-account'), false);
  assert.equal(JSON.stringify(projected).includes('1234'), false);
  assert.equal(raw.revenue.custom.raw.cents, 1234);
});

test('unconverted earnings verification is never exposed to newsroom viewers', () => {
  const raw = { revenueVerification: { approximateEarnings: { rawTotal: 11115, buckets: 28 } } };
  const viewer = projectFacebookFinancials(raw, { visibility: 'newsroom_viewers', canViewFinancials: true, canManage: false });
  assert.equal(Object.hasOwn(viewer, 'revenueVerification'), false);
  const owner = projectFacebookFinancials(raw, { visibility: 'owner_only', canViewFinancials: true, canManage: true });
  assert.deepEqual(owner.revenueVerification, raw.revenueVerification);
  assert.equal(raw.revenueVerification.approximateEarnings.rawTotal, 11115);
});

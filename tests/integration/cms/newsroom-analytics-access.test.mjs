import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { ADMIN_EMAIL, csrfToken } from '../../../server/cms/auth.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const origin = 'https://admin.rayanfm.net';
const staffEmail = 'broadcaster@example.test';
const websiteCapability = 'newsroom.analytics.website.read';
const radioCapability = 'newsroom.analytics.radio.read';
const reports = ['/api/admin/analytics/website', '/api/admin/analytics/radio', '/api/admin/analytics/radio/listeners', '/api/admin/analytics/radio/history?days=7'];
const snapshot = { station: 'Rayan FM', online: true, currentListeners: 0, peakListeners: 9, currentSong: null, updatedAt: '2026-12-25T12:00:00.000Z', stale: false };

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON');
  for (const file of ['0013_publishing.sql', '0024_newsroom.sql', '0025_newsroom_announcements.sql', '0027_newsroom_member_names.sql', '0028_breaking_news_expiry.sql', '0029_newsroom_role_catalog.sql']) {
    sqlite.exec(readFileSync(new URL(`../../../deployment/cms/migrations/${file}`, import.meta.url), 'utf8'));
  }
  const current = JSON.parse(sqlite.prepare("SELECT permissions_json FROM newsroom_roles WHERE id='broadcaster'").get().permissions_json);
  sqlite.prepare("UPDATE newsroom_roles SET permissions_json=? WHERE id='broadcaster'").run(JSON.stringify([...current, websiteCapability, radioCapability]));
  sqlite.prepare(`INSERT INTO newsroom_memberships(email,role,active,category_ids_json,can_publish,can_publish_announcements,can_publish_breaking_news,revision,updated_at,updated_by,mutation_token)
    VALUES(?,'broadcaster',1,NULL,0,0,0,1,1,?,'fixture-membership')`).run(staffEmail, ADMIN_EMAIL);
  const statement = (sql, values = []) => ({
    bind: (...args) => statement(sql, args),
    async first() { return sqlite.prepare(sql).get(...values) || null; },
    async all() { return { results: sqlite.prepare(sql).all(...values), success: true }; },
    async run() { return { meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) }, success: true }; },
  });
  const db = { prepare: sql => statement(sql), async batch(operations) {
    sqlite.exec('BEGIN');
    try { const values = []; for (const operation of operations) values.push(await operation.all()); sqlite.exec('COMMIT'); return values; }
    catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  } };
  const env = { CMS_DB: db, CMS_CSRF_SECRET: 'analytics-access-fixture-csrf-secret-longer-than-32' };
  let email = staffEmail, signedIn = true;
  const identity = () => ({ email, sub: `google-${email}`, token: 'verified-access-fixture', cmsAccess: true, platformOwner: true, newsroomRole: 'owner' });
  const rawAuthentication = async () => { if (!signedIn) throw new CmsError('sign_in_required', 401); return identity(); };
  const calls = { website: [], radio: 0, listeners: 0, history: 0, configuration: 0, visibility: 0, updates: 0, writes: 0 };
  const worker = createCmsWorker({
    authenticate: async () => { const user = await rawAuthentication(); if (user.email !== ADMIN_EMAIL) throw new CmsError('access_denied', 403); return user; },
    authenticateNewsroom: rawAuthentication,
    websiteAnalytics: async (_env, options) => { calls.website.push(options); return { range: options.range, summary: { activeUsers: 17 } }; },
    radioStatus: async () => { calls.radio++; return structuredClone(snapshot); },
    radioListeners: async () => { calls.listeners++; return { availability: 'available', totalListeners: 0, countries: [], platforms: [], devices: [] }; },
    radioHistory: { async read() { calls.history++; return { points: [{ currentListeners: 0 }], days: 7 }; }, async record() {} },
    radioVisibility: { async status() { calls.visibility++; return { listenersVisible: false, revision: 1 }; }, async update(_env, input) { calls.updates++; return { ...input, revision: 2 }; } },
    radioConnection: { async status() { calls.configuration++; return {}; }, async connect() { calls.configuration++; return {}; }, async disconnect() { calls.configuration++; return {}; } },
    radioSchedule: async () => { calls.configuration++; return {}; },
    broadcastMonitor: { async read() { calls.configuration++; return {}; } },
    storeFactory: () => ({ async consumeWriteRate() { calls.writes++; } }),
    logger: { error() {} },
  });
  const request = (path, options = {}) => worker.fetch(new Request(origin + path, options), env);
  const mutation = async (path, method, body = {}) => request(path, { method, headers: {
    Origin: origin, 'Content-Type': 'application/json', 'X-CSRF-Token': await csrfToken(identity(), env),
  }, ...(method === 'HEAD' ? {} : { body: JSON.stringify(body) }) });
  return { sqlite, env, calls, request, mutation, as: value => { email = value; }, signOut: () => { signedIn = false; }, close: () => sqlite.close() };
}

test('Broadcaster report reads remain private and return actual counts without station-management authority', async () => {
  const f = fixture();
  try {
    for (const path of reports) {
      const response = await f.request(path);
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
      assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
      const body = await response.json();
      if (path === '/api/admin/analytics/radio') assert.equal(body.currentListeners, 0);
    }
    assert.equal(f.calls.website.length, 1); assert.equal(f.calls.radio, 1); assert.equal(f.calls.listeners, 1); assert.equal(f.calls.history, 1);
    assert.equal(f.calls.visibility, 0); assert.equal(f.calls.configuration, 0); assert.equal(f.calls.updates, 0);
    assert.deepEqual(f.calls.website[0].identity, { email: staffEmail, sub: `google-${staffEmail}` });
    const session = await (await f.request('/api/admin/session')).json();
    assert.equal(session.cmsAccess, false); assert.equal(session.platformOwner, false); assert.equal(session.newsroomRole, 'broadcaster');
    assert.ok(session.newsroomPermissions.includes(websiteCapability)); assert.ok(session.newsroomPermissions.includes(radioCapability));
  } finally { f.close(); }
});

test('the compatibility deployment preserves existing Broadcaster permissions before the read-capability backfill', async () => {
  const f = fixture();
  try {
    const previous = JSON.parse(f.sqlite.prepare("SELECT permissions_json FROM newsroom_roles WHERE id='broadcaster'").get().permissions_json)
      .filter(capability => capability !== websiteCapability && capability !== radioCapability);
    f.sqlite.prepare("UPDATE newsroom_roles SET permissions_json=? WHERE id='broadcaster'").run(JSON.stringify(previous));
    f.sqlite.prepare('UPDATE newsroom_memberships SET can_publish_announcements=1 WHERE email=?').run(staffEmail);
    const response = await f.request('/api/admin/session'); assert.equal(response.status, 200);
    const session = await response.json();
    assert.equal(session.cmsAccess, false); assert.equal(session.newsroomRole, 'broadcaster');
    assert.deepEqual(new Set(session.newsroomPermissions), new Set(previous));
    assert.equal(session.newsroomCanPublishAnnouncements, true);
    assert.ok(session.newsroomPermissions.includes('newsroom.posts.create'));
    assert.ok(session.newsroomPermissions.includes('newsroom.announcements.live'));
    assert.equal((await f.request('/api/admin/newsroom/categories')).status, 200);
    for (const path of reports) assert.equal((await f.request(path)).status, 403, path);
    assert.equal(f.calls.website.length, 0); assert.equal(f.calls.radio, 0);
  } finally { f.close(); }
});

test('read-only analytics cannot expose or change listener visibility, provider configuration or operational reports', async () => {
  const f = fixture();
  try {
    for (const path of ['/api/admin/analytics/radio/visibility', '/api/admin/analytics/radio/connection', '/api/admin/analytics/radio/schedule?date=2026-12-25', '/api/admin/analytics/radio/transfers', '/api/admin/analytics/radio/unknown', '/api/admin/analytics/radio/listeners/extra']) {
      assert.equal((await f.request(path)).status, 403, path);
    }
    for (const [path, method, body] of [
      ['/api/admin/analytics/radio/visibility', 'PUT', { listenersVisible: true, revision: 1 }],
      ['/api/admin/analytics/radio/visibility', 'POST', { listenersVisible: true, revision: 1 }],
      ['/api/admin/analytics/radio/connection', 'POST', { source: 'shoutcast', password: 'test-fixture' }],
      ['/api/admin/analytics/radio/connection', 'DELETE', {}],
      ['/api/admin/analytics/radio/schedule', 'PUT', {}],
      ['/api/admin/analytics/radio/transfers', 'POST', {}],
      ['/api/admin/analytics/website', 'POST', {}],
      ['/api/admin/analytics/radio', 'POST', {}],
    ]) assert.equal((await f.mutation(path, method, body)).status, 403, `${method} ${path}`);
    assert.equal((await f.request('/api/admin/analytics/radio', { method: 'HEAD' })).status, 403);
    assert.equal(f.calls.visibility, 0); assert.equal(f.calls.configuration, 0); assert.equal(f.calls.updates, 0); assert.equal(f.calls.writes, 0); assert.equal(f.calls.radio, 0);
  } finally { f.close(); }
});

test('analytics readers cannot enter unrelated analytics, OAuth, HR or station-management routes', async () => {
  const f = fixture();
  try {
    for (const path of ['/api/admin/analytics/youtube', '/api/admin/analytics/youtube/live', '/api/admin/analytics/facebook', '/api/admin/analytics/instagram', '/api/admin/oauth/youtube/status', '/api/admin/staff', '/api/admin/programs', '/api/admin/youtube-sync', '/api/admin/chairman-message', '/api/admin/hr/members', '/api/admin/analytics/website/other']) {
      assert.equal((await f.request(path)).status, 403, path);
    }
    assert.equal((await f.mutation('/api/admin/oauth/youtube/connect', 'POST', { monetary: false })).status, 403);
    assert.equal(f.calls.website.length, 0); assert.equal(f.calls.radio, 0); assert.equal(f.calls.writes, 0);
  } finally { f.close(); }
});

test('report access uses current capabilities rather than the Broadcaster role name or account publishing grants', async () => {
  const f = fixture();
  try {
    for (const role of ['writer', 'publisher', 'manager']) {
      f.sqlite.prepare('UPDATE newsroom_memberships SET role=? WHERE email=?').run(role, staffEmail);
      for (const path of reports) assert.equal((await f.request(path)).status, 403, `${role} ${path}`);
    }
    f.sqlite.prepare(`INSERT INTO newsroom_roles SELECT 'custom-reader',name_ar,'Custom reader','writer',?,1,0,1,updated_at,updated_by,'custom-reader',NULL FROM newsroom_roles WHERE id='writer'`).run(JSON.stringify(['newsroom.access', websiteCapability]));
    f.sqlite.prepare("UPDATE newsroom_memberships SET role='custom-reader' WHERE email=?").run(staffEmail);
    assert.equal((await f.request(reports[0])).status, 200);
    for (const path of reports.slice(1)) assert.equal((await f.request(path)).status, 403, path);
    f.sqlite.prepare("UPDATE newsroom_roles SET permissions_json=? WHERE id='custom-reader'").run(JSON.stringify(['newsroom.access', radioCapability]));
    assert.equal((await f.request(reports[0])).status, 403);
    for (const path of reports.slice(1)) assert.equal((await f.request(path)).status, 200, path);
  } finally { f.close(); }
});

test('membership, role and catalog revocation apply to the next report request despite an existing authenticated identity', async () => {
  const f = fixture();
  try {
    assert.equal((await f.request(reports[0])).status, 200);
    f.sqlite.prepare('UPDATE newsroom_memberships SET active=0 WHERE email=?').run(staffEmail);
    for (const path of reports) assert.equal((await f.request(path)).status, 403);
    f.sqlite.prepare('UPDATE newsroom_memberships SET active=1 WHERE email=?').run(staffEmail);
    f.sqlite.exec("UPDATE newsroom_roles SET active=0 WHERE id='broadcaster'");
    assert.equal((await f.request(reports[0])).status, 403);
    f.sqlite.exec("UPDATE newsroom_roles SET active=1 WHERE id='broadcaster'");
    f.sqlite.prepare("UPDATE newsroom_roles SET permissions_json=? WHERE id='broadcaster'").run(JSON.stringify(['newsroom.access']));
    for (const path of reports) assert.equal((await f.request(path)).status, 403);
    f.sqlite.prepare("UPDATE newsroom_roles SET active=0,deleted_at=1 WHERE id='broadcaster'").run();
    assert.equal((await f.request(reports[0])).status, 403);
    f.sqlite.prepare('DELETE FROM newsroom_memberships WHERE email=?').run(staffEmail);
    assert.equal((await f.request(reports[0])).status, 403);
    f.signOut();
    assert.equal((await f.request(reports[0])).status, 401);
  } finally { f.close(); }
});

test('delegated report reads retain same-origin and bounded query validation before contacting providers', async () => {
  const f = fixture();
  try {
    for (const headers of [{ Origin: 'https://evil.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
      for (const path of reports) assert.equal((await f.request(path, { headers })).status, 403);
    }
    for (const path of ['/api/admin/analytics/website?range=1d', '/api/admin/analytics/website?range=7d&range=90d', '/api/admin/analytics/website?property=other', '/api/admin/analytics/radio?url=https://evil.example', '/api/admin/analytics/radio/listeners?url=https://evil.example', '/api/admin/analytics/radio/history?days=2']) {
      assert.equal((await f.request(path)).status, 400, path);
    }
    assert.equal(f.calls.website.length, 0); assert.equal(f.calls.radio, 0); assert.equal(f.calls.listeners, 0); assert.equal(f.calls.history, 0);
    assert.equal((await f.request('/api/admin/analytics/website?range=90d&refresh=1')).status, 200);
    assert.deepEqual(f.calls.website[0], { range: '90d', refresh: true, identity: { email: staffEmail, sub: `google-${staffEmail}` } });
  } finally { f.close(); }
});

test('the permanent Owner retains listener visibility management while report readers cannot use the same valid CSRF path', async () => {
  const f = fixture();
  try {
    f.as(ADMIN_EMAIL);
    assert.equal((await f.request('/api/admin/analytics/radio/visibility')).status, 200);
    assert.equal((await f.mutation('/api/admin/analytics/radio/visibility', 'PUT', { listenersVisible: true, revision: 1 })).status, 200);
    assert.equal(f.calls.visibility, 1); assert.equal(f.calls.updates, 1); assert.equal(f.calls.writes, 1);
    for (const path of reports) assert.equal((await f.request(path)).status, 200, path);
    f.as(staffEmail);
    assert.equal((await f.mutation('/api/admin/analytics/radio/visibility', 'PUT', { listenersVisible: false, revision: 2 })).status, 403);
    assert.equal(f.calls.updates, 1); assert.equal(f.calls.writes, 1);
  } finally { f.close(); }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { generateKeyPair, SignJWT } from 'jose';
import { ADMIN_EMAIL } from '../../../server/cms/auth.mjs';
import { assertNewsroomCategory, createNewsroomAuthenticator, getNewsroomCategory, handleNewsroomAdmin, newsroomIdentity, newsroomPermissions, readNewsroomAnnouncement } from '../../../server/cms/newsroom-access.mjs';

function setup() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON');
  sqlite.exec(readFileSync(new globalThis.URL('../../../deployment/cms/migrations/0013_publishing.sql', import.meta.url), 'utf8'));
  sqlite.prepare(`INSERT INTO cms_publishing_posts(id,title,slug,body,channels_json,created_at,updated_at,updated_by,mutation_token)
    VALUES('legacy','Legacy post','legacy','Existing article','["website"]',1,1,?,'legacy')`).run(ADMIN_EMAIL);
  sqlite.exec(readFileSync(new globalThis.URL('../../../deployment/cms/migrations/0024_newsroom.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new globalThis.URL('../../../deployment/cms/migrations/0025_newsroom_announcements.sql', import.meta.url), 'utf8'));
    sqlite.exec(readFileSync(new globalThis.URL('../../../deployment/cms/migrations/0027_newsroom_member_names.sql', import.meta.url), 'utf8'));
  const statement = (sql, values = []) => ({
    bind: (...args) => statement(sql, args),
    async first() { return sqlite.prepare(sql).get(...values) || null; },
    async all() { return { success: true, results: sqlite.prepare(sql).all(...values) }; },
    async run() { return { success: true, meta: { changes: sqlite.prepare(sql).run(...values).changes } }; },
  });
  const db = { prepare: sql => statement(sql), async batch(operations) {
    sqlite.exec('BEGIN');
    try { const results = []; for (const operation of operations) results.push(await operation.all()); sqlite.exec('COMMIT'); return results; }
    catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  } };
  return { sqlite, env: { CMS_DB: db } };
}
const request = (endpoint, method = 'GET', body) => new globalThis.Request('https://admin.rayanfm.net/api/admin/newsroom/' + endpoint, {
  method, headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
});
const owner = env => newsroomIdentity({ email: ADMIN_EMAIL, sub: 'platform-owner', token: 'access-session' }, env);
const membership = (email, overrides = {}) => ({ email, role: 'editor', active: true, categoryIds: ['general'], canPublish: false, ...overrides });
const putMember = (env, identity, email, overrides) => handleNewsroomAdmin(request('members', 'PUT', membership(email, overrides)), env, identity);

test('migration preserves existing articles and immutable bootstrap owner needs no role grant', async () => {
  const f = setup();
  try {
    const identity = await owner({});
    assert.equal(identity.platformOwner, true);
    assert.equal(identity.cmsAccess, true);
    assert.equal(identity.newsroomCanPublish, true);
    assert.equal(identity.newsroomCategories, null);
    assert.ok(identity.newsroomPermissions.has('newsroom.members.manage'));
    assert.deepEqual({ ...f.sqlite.prepare('SELECT post_id,category_id,author_email FROM newsroom_post_workflow').get() }, { post_id: 'legacy', category_id: 'general', author_email: ADMIN_EMAIL });
    assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS total FROM cms_publishing_posts').get().total, 1);
    assert.deepEqual((await (await handleNewsroomAdmin(request('categories'), f.env, identity)).json()).categories.map(value => value.id), ['breaking-news', 'general']);
  } finally { f.sqlite.close(); }
});

test('signed Access sessions require active membership and re-check assignment on every request', async () => {
  const f = setup();
  try {
    Object.assign(f.env, { CMS_ADMIN_EMAIL: ADMIN_EMAIL, CMS_ACCESS_TEAM_DOMAIN: 'https://newsroom-test.cloudflareaccess.com', CMS_ACCESS_AUD: 'newsroom-test', CMS_CSRF_SECRET: 'newsroom-test-csrf-secret-at-least-32-characters' });
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const authenticate = createNewsroomAuthenticator({ resolveKeys: publicKey });
    const token = (email, audience = f.env.CMS_ACCESS_AUD) => new SignJWT({ email, type: 'app' })
      .setProtectedHeader({ alg: 'RS256' }).setSubject('google-identity').setIssuer(f.env.CMS_ACCESS_TEAM_DOMAIN)
      .setAudience(audience).setIssuedAt().setExpirationTime('10m').sign(privateKey);
    const call = async (email, audience) => authenticate(new globalThis.Request('https://admin.rayanfm.net/api/admin/session', { headers: { 'Cf-Access-Jwt-Assertion': await token(email, audience) } }), f.env);
    await assert.rejects(call('staff@example.com'), { code: 'access_denied' });
    const primary = await owner(f.env);
    await putMember(f.env, primary, 'staff@example.com');
    const verified = await call('staff@example.com');
    assert.equal(verified.email, 'staff@example.com');
    assert.equal((await newsroomIdentity(verified, f.env)).cmsAccess, false);
    await assert.rejects(call('staff@example.com', 'different-application'), { code: 'access_denied' });
    await assert.rejects(authenticate(new globalThis.Request('https://admin.rayanfm.net/api/admin/session'), f.env), { code: 'sign_in_required' });
    await handleNewsroomAdmin(request('members', 'DELETE', { email: 'staff@example.com', revision: 1 }), f.env, primary);
    await assert.rejects(call('staff@example.com'), { code: 'access_denied' });
    assert.equal((await call(ADMIN_EMAIL)).email, ADMIN_EMAIL);
  } finally { f.sqlite.close(); }
});

test('only the platform owner assigns roles with immediate revocation, optimistic locking and durable notifications', async () => {
  const f = setup();
  try {
    const identity = await owner(f.env);
    const response = await putMember(f.env, identity, 'Editor@Example.com');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).notification, 'queued');
    const editor = await newsroomIdentity({ email: 'editor@example.com' }, f.env);
    assert.equal(editor.newsroomRole, 'editor'); assert.equal(editor.cmsAccess, false);
    assert.equal(editor.newsroomCanPublish, false); assert.equal(editor.platformOwner, false);
    await assert.rejects(putMember(f.env, editor, 'other@example.com'), { code: 'access_denied' });
    await assert.rejects(putMember(f.env, identity, ADMIN_EMAIL, { role: 'admin' }), { code: 'platform_owner_immutable' });
    await assert.rejects(putMember(f.env, identity, 'editor@example.com', { revision: 9 }), { code: 'revision_conflict' });
    assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS total FROM newsroom_notifications').get().total, 1);
    await putMember(f.env, identity, 'editor@example.com', { role: 'admin', canPublish: true, revision: 1 });
    const administrator = await newsroomIdentity({ email: 'editor@example.com' }, f.env);
    assert.equal(administrator.newsroomCanPublish, true);
    assert.ok(administrator.newsroomPermissions.has('newsroom.posts.publish'));
    assert.equal(administrator.newsroomPermissions.has('newsroom.members.manage'), false);
    await handleNewsroomAdmin(request('members', 'DELETE', { email: 'editor@example.com', revision: 2 }), f.env, identity);
    await assert.rejects(newsroomIdentity({ email: 'editor@example.com' }, f.env), { code: 'access_denied' });
    assert.deepEqual(f.sqlite.prepare('SELECT event FROM newsroom_notifications ORDER BY rowid').all().map(row => row.event), ['role_assigned', 'role_updated', 'role_revoked']);
    assert.deepEqual(f.sqlite.prepare('SELECT action FROM newsroom_audit ORDER BY rowid').all().map(row => row.action), ['role_assigned', 'role_updated', 'role_revoked']);
    assert.deepEqual(JSON.parse(f.sqlite.prepare('SELECT payload_json FROM newsroom_notifications ORDER BY rowid LIMIT 1').get().payload_json), { role: 'editor', categoryIds: ['general'], canPublish: false, canPublishAnnouncements: false, canPublishBreakingNews: false, assignedBy: ADMIN_EMAIL });
  } finally { f.sqlite.close(); }
});

test('membership changes roll back if the notification cannot be queued', async () => {
  const f = setup();
  try {
    const identity = await owner(f.env);
    await putMember(f.env, identity, 'staff@example.com');
    f.sqlite.exec("CREATE TRIGGER reject_notifications BEFORE INSERT ON newsroom_notifications BEGIN SELECT RAISE(ABORT,'outbox unavailable'); END;");
    await assert.rejects(putMember(f.env, identity, 'staff@example.com', { role: 'admin', canPublish: true, revision: 1 }), /outbox unavailable/);
    assert.equal(f.sqlite.prepare("SELECT role FROM newsroom_memberships WHERE email='staff@example.com'").get().role, 'editor');
    assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS total FROM newsroom_audit').get().total, 1);
  } finally { f.sqlite.close(); }
});

test('the platform owner is the only owner and owner assignments cannot be created or granted to existing staff', async () => {
  const f = setup();
  try {
    const identity = await owner(f.env);
    await assert.rejects(putMember(f.env, identity, 'owner@example.com', { role: 'owner', categoryIds: null, canPublish: true }), { code: 'newsroom_member_invalid' });
    assert.equal(f.sqlite.prepare('SELECT COUNT(*) total FROM newsroom_memberships').get().total, 0);
    assert.equal(f.sqlite.prepare('SELECT COUNT(*) total FROM newsroom_notifications').get().total, 0);
    await putMember(f.env, identity, 'admin@example.com', { role: 'admin', canPublish: true });
    const snapshot = f.sqlite.prepare('SELECT * FROM newsroom_memberships').all();
    await assert.rejects(putMember(f.env, identity, 'admin@example.com', { role: 'owner', categoryIds: null, canPublish: true, revision: 1 }), { code: 'newsroom_member_invalid' });
    assert.deepEqual(f.sqlite.prepare('SELECT * FROM newsroom_memberships').all(), snapshot);
    assert.equal(f.sqlite.prepare('SELECT COUNT(*) total FROM newsroom_audit').get().total, 1);
    assert.equal(f.sqlite.prepare('SELECT COUNT(*) total FROM newsroom_notifications').get().total, 1);
    await assert.rejects(putMember(f.env, identity, 'manager@example.com', { role: 'manager', canPublish: true }), { code: 'newsroom_member_invalid' });
    assert.equal(newsroomPermissions('owner').size, 0);
    assert.ok(newsroomPermissions('owner', { platformOwner: true }).has('newsroom.settings.manage'));
    assert.equal(newsroomPermissions('unknown').size, 0);
  } finally { f.sqlite.close(); }
});

test('legacy owner rows confer no authority and remain available for reassignment by the platform owner', async () => {
  const f = setup();
  try {
    f.sqlite.prepare(`INSERT INTO newsroom_memberships(email,role,category_ids_json,can_publish,updated_at,updated_by,mutation_token)
      VALUES('legacy-owner@example.com','owner',NULL,1,1,?,'legacy-owner')`).run(ADMIN_EMAIL);
    await assert.rejects(newsroomIdentity({ email: 'legacy-owner@example.com' }, f.env), { code: 'access_denied' });
    const legacy = { email: 'legacy-owner@example.com', newsroomRole: 'owner', platformOwner: false, newsroomCategories: null, newsroomCanPublish: true };
    for (const endpoint of ['categories', 'settings', 'members']) await assert.rejects(handleNewsroomAdmin(request(endpoint), f.env, legacy), { code: 'access_denied' });
    const primary = await owner(f.env);
    const reviewers = await (await handleNewsroomAdmin(request('reviewers?categoryId=general'), f.env, primary)).json();
    assert.deepEqual(reviewers.reviewers.map(value => value.email), [ADMIN_EMAIL]);
    const people = await (await handleNewsroomAdmin(request('members'), f.env, primary)).json();
    const retained = people.members.find(value => value.email === legacy.email);
    assert.equal(retained.active, false); assert.equal(retained.canPublish, false);
    await putMember(f.env, primary, legacy.email, { role: 'editor', canPublish: false, revision: 1 });
    const reassigned = await newsroomIdentity({ email: legacy.email }, f.env);
    assert.equal(reassigned.newsroomRole, 'editor'); assert.equal(reassigned.platformOwner, false);
  } finally { f.sqlite.close(); }
});

test('category scopes are enforced for reading, reviewing and publishing', async () => {
  const f = setup();
  try {
    const identity = await owner(f.env);
    await putMember(f.env, identity, 'breaking-editor@example.com', { categoryIds: ['breaking-news'] });
    await putMember(f.env, identity, 'breaking-admin@example.com', { role: 'admin', categoryIds: ['breaking-news'], canPublish: true });
    await putMember(f.env, identity, 'general-admin@example.com', { role: 'admin' });
    const editor = await newsroomIdentity({ email: 'breaking-editor@example.com' }, f.env);
    const administrator = await newsroomIdentity({ email: 'breaking-admin@example.com' }, f.env);
    assertNewsroomCategory(editor, 'breaking-news');
    assert.throws(() => assertNewsroomCategory(editor, 'general'), { code: 'newsroom_category_forbidden' });
    assert.throws(() => assertNewsroomCategory(editor, 'breaking-news', { publish: true }), { code: 'newsroom_publish_forbidden' });
    assertNewsroomCategory(administrator, 'breaking-news', { publish: true, manage: true });
    assert.throws(() => assertNewsroomCategory(administrator, 'general', { publish: true }), { code: 'newsroom_category_forbidden' });
    const categories = await (await handleNewsroomAdmin(request('categories'), f.env, editor)).json();
    assert.deepEqual(categories.categories.map(value => value.id), ['breaking-news']);
    const reviewers = await (await handleNewsroomAdmin(request('reviewers?categoryId=breaking-news'), f.env, editor)).json();
    assert.deepEqual(reviewers.reviewers.map(value => value.email), [ADMIN_EMAIL, 'breaking-admin@example.com']);
    await assert.rejects(handleNewsroomAdmin(request('reviewers?categoryId=general'), f.env, editor), { code: 'newsroom_category_forbidden' });
    await assert.rejects(putMember(f.env, identity, 'invalid@example.com', { categoryIds: ['missing-category'] }), { code: 'newsroom_category_invalid' });
    await assert.rejects(putMember(f.env, identity, 'invalid@example.com', { categoryIds: ['general', 'general'] }), { code: 'newsroom_member_invalid' });
  } finally { f.sqlite.close(); }
});

test('only the platform owner grants independent announcement and direct Breaking News permissions', async () => {
  const f = setup();
  try {
    const primary = await owner(f.env);
    await putMember(f.env, primary, 'publisher@example.com', { role: 'admin', canPublish: true });
    let admin = await newsroomIdentity({ email: 'publisher@example.com' }, f.env);
    assert.equal(admin.newsroomCanPublishAnnouncements, false);
    assert.equal(admin.newsroomCanPublishBreakingNews, false);
    assert.equal(admin.newsroomPermissions.has('newsroom.posts.breaking-direct'), false);
    await putMember(f.env, primary, 'publisher@example.com', { role: 'admin', canPublish: true, canPublishAnnouncements: true, canPublishBreakingNews: true, revision: 1 });
    admin = await newsroomIdentity({ email: 'publisher@example.com' }, f.env);
    assert.equal(admin.newsroomCanPublishAnnouncements, true);
    assert.equal(admin.newsroomCanPublishBreakingNews, true);
    assert.equal(admin.platformOwner, false);
    assert.equal(admin.newsroomPermissions.has('newsroom.announcements.publish'), true);
    assert.equal(admin.newsroomPermissions.has('newsroom.posts.breaking-direct'), true);
    assert.equal(admin.newsroomPermissions.has('newsroom.members.manage'), false);
    await assert.rejects(putMember(f.env, admin, 'self-granted@example.com', { role: 'admin', canPublish: true, canPublishBreakingNews: true }), { code: 'access_denied' });
    await assert.rejects(putMember(f.env, primary, 'invalid@example.com', { role: 'editor', canPublishAnnouncements: true }), { code: 'newsroom_member_invalid' });
    await assert.rejects(putMember(f.env, primary, 'invalid@example.com', { role: 'admin', canPublishBreakingNews: true }), { code: 'newsroom_member_invalid' });
    await assert.rejects(putMember(f.env, primary, 'invalid@example.com', { role: 'admin', canPublishAnnouncements: 'yes' }), { code: 'newsroom_member_invalid' });
    await putMember(f.env, primary, 'banner-only@example.com', { role: 'admin', canPublishAnnouncements: true });
    const banner = await newsroomIdentity({ email: 'banner-only@example.com' }, f.env);
    assert.equal(banner.newsroomCanPublishAnnouncements, true); assert.equal(banner.newsroomCanPublish, false);
    await putMember(f.env, primary, 'publisher@example.com', { role: 'editor', canPublish: false, canPublishAnnouncements: false, canPublishBreakingNews: false, revision: 2 });
    const downgraded = await newsroomIdentity({ email: 'publisher@example.com' }, f.env);
    assert.equal(downgraded.newsroomCanPublishAnnouncements, false); assert.equal(downgraded.newsroomCanPublishBreakingNews, false);
    assert.equal(downgraded.newsroomPermissions.has('newsroom.announcements.create'), false);
    const publicMembers = await (await handleNewsroomAdmin(request('members'), f.env, primary)).json();
    assert.equal(publicMembers.members.find(value => value.email === 'banner-only@example.com').canPublishAnnouncements, true);
  } finally { f.sqlite.close(); }
});

test('category configuration is owner-only, revisioned, audited and keeps general available', async () => {
  const f = setup();
  try {
    const identity = await owner(f.env);
    await putMember(f.env, identity, 'admin@example.com', { role: 'admin', canPublish: true });
    const administrator = await newsroomIdentity({ email: 'admin@example.com' }, f.env);
    const value = { id: 'culture', nameAr: 'ثقافة', nameEn: 'Culture', ownerApproval: true, active: true };
    await assert.rejects(handleNewsroomAdmin(request('categories', 'PUT', value), f.env, administrator), { code: 'access_denied' });
    await handleNewsroomAdmin(request('categories', 'PUT', value), f.env, identity);
    assert.equal((await getNewsroomCategory(f.env, 'culture')).ownerApproval, true);
    await assert.rejects(handleNewsroomAdmin(request('categories', 'PUT', { ...value, revision: 2 }), f.env, identity), { code: 'revision_conflict' });
    await handleNewsroomAdmin(request('categories', 'DELETE', { id: 'culture', revision: 1 }), f.env, identity);
    await assert.rejects(getNewsroomCategory(f.env, 'culture'), { code: 'newsroom_category_invalid' });
    await assert.rejects(handleNewsroomAdmin(request('categories', 'DELETE', { id: 'general', revision: 1 }), f.env, identity), { code: 'newsroom_general_category_required' });
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS total FROM newsroom_audit WHERE entity_type='category'").get().total, 2);
  } finally { f.sqlite.close(); }
});

test('public announcement excludes operational data and only owners may edit bilingual settings', async () => {
  const f = setup();
  try {
    const identity = await owner(f.env);
    await putMember(f.env, identity, 'staff@example.com');
    const editor = await newsroomIdentity({ email: 'staff@example.com' }, f.env);
    const value = { announcementAr: 'أخبار عاجلة', announcementEn: 'Breaking news', announcementEnabled: true, liveNow: true, revision: 1 };
    await assert.rejects(handleNewsroomAdmin(request('settings', 'PUT', value), f.env, editor), { code: 'access_denied' });
    await assert.rejects(handleNewsroomAdmin(request('settings', 'PUT', { ...value, announcementEn: '' }), f.env, identity), { code: 'newsroom_settings_invalid' });
    await handleNewsroomAdmin(request('settings', 'PUT', value), f.env, identity);
    assert.deepEqual(await readNewsroomAnnouncement(f.env), { announcementAr: 'أخبار عاجلة', announcementEn: 'Breaking news', announcementEnabled: true, liveNow: true });
    const read = await (await handleNewsroomAdmin(request('settings'), f.env, editor)).json();
    assert.equal(read.revision, 2); assert.equal(read.emailReady, false);
    await assert.rejects(handleNewsroomAdmin(request('settings', 'PUT', value), f.env, identity), { code: 'revision_conflict' });
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS total FROM newsroom_audit WHERE entity_type='settings'").get().total, 1);
    f.sqlite.exec('DROP TABLE newsroom_settings');
    assert.deepEqual(await readNewsroomAnnouncement(f.env), { announcementAr: '', announcementEn: '', announcementEnabled: false, liveNow: false });
    await assert.rejects(readNewsroomAnnouncement({ CMS_DB: { prepare() { throw Error('database unavailable'); } } }), { code: 'newsroom_announcement_unavailable', status: 503 });
  } finally { f.sqlite.close(); }
});

test('membership endpoints reject unexpected input, unbounded JSON and unsupported methods', async () => {
  const f = setup();
  try {
    const identity = await owner(f.env);
    await assert.rejects(putMember(f.env, identity, 'editor@example.com', { unexpected: true }), { code: 'newsroom_input_invalid' });
    await assert.rejects(handleNewsroomAdmin(request('members?all=1'), f.env, identity), { code: 'invalid_query' });
    await assert.rejects(handleNewsroomAdmin(request('members', 'POST', {}), f.env, identity), { code: 'method_not_allowed' });
    await assert.rejects(handleNewsroomAdmin(new globalThis.Request('https://admin.rayanfm.net/api/admin/newsroom/members', { method: 'PUT', body: 'x'.repeat(9000), headers: { 'Content-Type': 'application/json' } }), f.env, identity), { code: 'request_too_large' });
    assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS total FROM newsroom_memberships').get().total, 0);
  } finally { f.sqlite.close(); }
});

test('optional staff names are validated, preserved on older-client saves and exposed only on eligible reviewers', async () => {
  const f = setup();
  try {
    const primary = await owner(f.env);
    await putMember(f.env, primary, 'manager@example.com', { role: 'manager', displayName: '  سارة حسن  ' });
    await putMember(f.env, primary, 'admin@example.com', { role: 'admin', displayName: 'Rayan Admin' });
    await putMember(f.env, primary, 'editor@example.com', { displayName: 'Editor Name' });
    let result = await (await handleNewsroomAdmin(request('reviewers?categoryId=general'), f.env, primary)).json();
    assert.deepEqual(result.reviewers.map(value => [value.role, value.displayName || '']), [['owner', ''], ['admin', 'Rayan Admin'], ['manager', 'سارة حسن']]);
    await putMember(f.env, primary, 'manager@example.com', { role: 'manager', revision: 1 });
    result = await (await handleNewsroomAdmin(request('members'), f.env, primary)).json();
    assert.equal(result.members.find(value => value.email === 'manager@example.com').displayName, 'سارة حسن');
    for (const displayName of ['x'.repeat(121), 'hidden\nname', null, 42]) await assert.rejects(putMember(f.env, primary, 'invalid-name@example.com', { displayName }), { code: 'newsroom_input_invalid' });
    assert.equal(f.sqlite.prepare('SELECT count(*) AS total FROM newsroom_memberships WHERE email=?').get('invalid-name@example.com').total, 0);
  } finally { f.sqlite.close(); }
});

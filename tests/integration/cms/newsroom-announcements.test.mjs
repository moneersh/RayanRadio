import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { ADMIN_EMAIL, csrfToken } from '../../../server/cms/auth.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';
import { createNewsroomAnnouncements } from '../../../server/cms/newsroom-announcements.mjs';
import { newsroomNotificationEmail } from '../../../shared/newsroom-notifications.mjs';
import { readNewsroomAnnouncement } from '../../../server/cms/newsroom-access.mjs';
import { DEFAULT_NEWSROOM_ROLES, effectiveNewsroomPermissions } from '../../../shared/newsroom-roles.mjs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';

const origin = 'https://admin.rayanfm.net';
const base = '/api/admin/newsroom/announcements';
const adminEmail = 'administrator@example.test';
const otherEmail = 'other-admin@example.test';
const ownerEmail = 'delegated-owner@example.test';
const fields = overrides => ({ announcementAr: 'بث خاص من الريان', announcementEn: 'Special Rayan broadcast', announcementEnabled: true, liveNow: true, liveRevision: 1, ...overrides });
const identity = (email = adminEmail, role = 'manager', canPublish = false) => ({ email, sub: 'verified-' + email, token: 'signed-session-' + email,
  newsroomRole: role, newsroomPermissions: effectiveNewsroomPermissions(DEFAULT_NEWSROOM_ROLES.find(value => value.id === role), {canPublish: true, canPublishAnnouncements: canPublish}), newsroomCanPublishAnnouncements: canPublish, newsroomCategories: null });
const primary = { ...identity(ADMIN_EMAIL, 'owner', true), platformOwner: true };

function fixture({ translate, beforeLifecycle, beforeExpiry } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON');
  const directory = new URL('../../../deployment/cms/migrations/', import.meta.url);
  for (const name of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
    if (name === '0026_announcement_lifecycle.sql') beforeLifecycle?.(sqlite);
    if (name === '0028_breaking_news_expiry.sql') beforeExpiry?.(sqlite);
    sqlite.exec(readFileSync(new URL(name, directory), 'utf8'));
  }
  const statement = (sql, values = []) => ({
    bind: (...args) => statement(sql, args),
    async first() { return sqlite.prepare(sql).get(...values) || null; },
    async all() { return { success: true, results: sqlite.prepare(sql).all(...values) }; },
    async run() { return { success: true, meta: { changes: sqlite.prepare(sql).run(...values).changes } }; },
    execute() { return { success: true, results: sqlite.prepare(sql).all(...values) }; },
  });
  let beforeBatch;
  const env = { CMS_CSRF_SECRET: 'announcement-test-only-csrf-secret-at-least-32-characters', CMS_DB: { prepare: sql => statement(sql), async batch(operations) {
    beforeBatch?.(); beforeBatch = undefined;
    sqlite.exec('BEGIN');
    try { const result = operations.map(operation => operation.execute()); sqlite.exec('COMMIT'); return result; }
    catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  } } };
  const seed = (email, role = 'manager', canPublish = false, active = true) => sqlite.prepare(`INSERT INTO newsroom_memberships
    (email,role,active,category_ids_json,can_publish,can_publish_announcements,updated_at,updated_by,mutation_token) VALUES(?,?,?,NULL,?,?,?,?,?)`).run(
    email, role, Number(active), role === 'owner' ? 1 : 0, Number(canPublish), 1, ADMIN_EMAIL, email);
  seed(adminEmail); seed(otherEmail); seed(ownerEmail, 'legacy-owner');
  let at = Date.parse('2026-12-25T09:00:00Z');
  const service = createNewsroomAnnouncements({ now: () => at, ...(translate ? { translate } : {}) });
  const request = (path = '', method = 'GET', body) => new Request(origin + base + path, {
    method, headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const call = (path = '', method = 'GET', body, actor = identity()) => service.handle(request(path, method, body), env, actor);
  const create = async (value = fields(), actor = identity()) => (await (await call('', 'POST', value, actor)).json()).announcement;
  const records = table => sqlite.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();
  return { sqlite, env, service, request, call, create, seed, records, setNow: value => { at = value; }, read: () => readNewsroomAnnouncement(env, { now: () => at }), beforeBatch: action => { beforeBatch = action; }, close: () => sqlite.close() };
}
const json = async (response, expected = 200) => { assert.equal(response.status, expected, await response.clone().text()); return response.json(); };
const rejects = (action, code, status) => assert.rejects(action, error => error instanceof CmsError && error.code === code && error.status === status);
const assertAuditAppended = (f, baseline, actions) => {
  const records = f.records('newsroom_audit');
  assert.deepEqual(records.slice(0, baseline.length), baseline);
  assert.deepEqual(records.slice(baseline.length).map(row => row.action), actions);
};

test('announcement migration preserves the live banner and defaults all new administrative grants to disabled', async t => {
  const f = fixture(); t.after(f.close);
  const admin = f.records('newsroom_memberships').find(row => row.email === adminEmail);
  assert.equal(admin.can_publish_announcements, 0); assert.equal(admin.can_publish_breaking_news, 0);
  assert.equal(f.records('newsroom_announcements').length, 0);
  assert.deepEqual(await readNewsroomAnnouncement(f.env), { announcementAr: '', announcementEn: '', announcementEnabled: false, liveNow: false, expiresAt: null });
  assert.throws(() => f.sqlite.prepare("UPDATE newsroom_memberships SET role='owner',can_publish_announcements=1 WHERE email=?").run(adminEmail), /FOREIGN KEY/);
  f.sqlite.prepare('UPDATE newsroom_memberships SET can_publish_breaking_news=1 WHERE email=?').run(adminEmail);
  assert.equal((await json(await f.call())).canPublish, false);
});

test('admins save incomplete drafts without publishing and see only their own announcement records', async t => {
  const f = fixture(); t.after(f.close);
  const value = await f.create(fields({ announcementAr: '', announcementEn: '' }));
  assert.equal(value.state, 'draft'); assert.equal(value.revision, 1); assert.equal(value.authorEmail, adminEmail);
  const mine = await json(await f.call());
  assert.equal(mine.announcements.length, 1); assert.equal(mine.canPublish, false); assert.equal(mine.live.revision, 1);
  assert.deepEqual((await json(await f.call('', 'GET', undefined, identity(otherEmail)))).announcements, []);
  assert.equal((await json(await f.call('', 'GET', undefined, primary))).announcements.length, 1);
  await rejects(f.call('/' + value.id, 'GET', undefined, identity(otherEmail)), 'newsroom_announcement_not_found', 404);
  assert.ok((await json(await f.call('', 'GET', undefined, primary))).announcements[0].availableActions.includes('update'));
  await rejects(f.call('/' + value.id + '/submit', 'POST', { revision: 1 }), 'newsroom_announcement_translation_required', 400);
  assert.equal(f.records('newsroom_notifications').length, 0);
  assert.equal((await readNewsroomAnnouncement(f.env)).announcementEnabled, false);
});

test('admin owner-review requests queue bounded bilingual email once, while owner return and resubmission keep history', async t => {
  const f = fixture(); t.after(f.close);
  const initialAudit = f.records('newsroom_audit');
  let value = await f.create();
  value = (await json(await f.call('/' + value.id + '/submit', 'POST', { revision: value.revision }))).announcement;
  assert.equal(value.state, 'in_review'); assert.equal(value.revision, 2);
  const notifications = f.records('newsroom_notifications');
  assert.deepEqual(notifications.map(row => row.recipient), [ADMIN_EMAIL]);
  assert.ok(notifications.every(row => row.event === 'announcement_submitted' && row.post_id === null));
  const mail = newsroomNotificationEmail(notifications[0]);
  assert.match(mail.text, /بث خاص من الريان/); assert.match(mail.text, /Special Rayan broadcast/);
  assert.ok(mail.text.endsWith('https://admin.rayanfm.net/#/newsroom/announcements'));
  await rejects(f.call('/' + value.id + '/submit', 'POST', { revision: 1 }), 'revision_conflict', 409);
  await rejects(f.call('/' + value.id, 'PUT', { ...fields(), revision: 2 }), 'newsroom_announcement_state_invalid', 409);
  await rejects(f.call('/' + value.id + '/return', 'POST', { revision: 2, feedback: 'Changes' }), 'access_denied', 403);
  value = (await json(await f.call('/' + value.id + '/return', 'POST', { revision: 2, feedback: 'Please confirm the broadcast time.' }, primary))).announcement;
  assert.equal(value.state, 'changes_requested'); assert.equal(value.feedback, 'Please confirm the broadcast time.');
  assert.equal(f.records('newsroom_notifications').length, 2);
  value = (await json(await f.call('/' + value.id, 'PUT', { ...fields({ announcementEn: 'Confirmed Rayan broadcast' }), revision: value.revision }))).announcement;
  assert.equal(value.state, 'draft');
  await f.call('/' + value.id + '/submit', 'POST', { revision: value.revision });
  assert.equal(f.records('newsroom_notifications').length, 3);
  assertAuditAppended(f, initialAudit, ['announcement_created', 'announcement_submitted', 'announcement_changes_requested', 'announcement_saved', 'announcement_submitted']);
  assert.equal((await readNewsroomAnnouncement(f.env)).announcementEnabled, false);
});

test('owner publishes a submitted announcement atomically and unchanged retries cannot duplicate publication mail', async t => {
  const f = fixture(); t.after(f.close);
  let value = await f.create();
  value = (await json(await f.call('/' + value.id + '/submit', 'POST', { revision: 1 }))).announcement;
  await rejects(f.call('/' + value.id + '/publish', 'POST', { revision: value.revision, liveRevision: 1 }), 'newsroom_announcement_publish_forbidden', 403);
  const result = await json(await f.call('/' + value.id + '/publish', 'POST', { revision: value.revision, liveRevision: 1 }, primary));
  assert.equal(result.announcement.state, 'published'); assert.equal(result.announcement.publishedBy, ADMIN_EMAIL);
  assert.equal(result.live.revision, 2);
  assert.deepEqual(await readNewsroomAnnouncement(f.env), { announcementAr: fields().announcementAr, announcementEn: fields().announcementEn, announcementEnabled: true, liveNow: true, expiresAt: null });
  const delivered = f.records('newsroom_notifications');
  assert.equal(delivered.filter(row => row.event === 'announcement_published').length, 2);
  await rejects(f.call('/' + value.id + '/publish', 'POST', { revision: value.revision, liveRevision: 1 }, primary), 'revision_conflict', 409);
  await rejects(f.call('/' + value.id, 'PUT', { ...fields({ liveRevision: 2 }), revision: result.announcement.revision }), 'newsroom_announcement_state_invalid', 409);
  assert.equal(f.records('newsroom_notifications').length, delivered.length);
  assert.equal(f.records('newsroom_settings')[0].revision, 2);
});

test('only an explicitly privileged current admin can publish directly and may still choose owner review', async t => {
  const f = fixture(); t.after(f.close);
  const staleGrant = identity(adminEmail, 'manager', true);
  let value = await f.create();
  await rejects(f.call('/' + value.id + '/publish', 'POST', { revision: 1, liveRevision: 1 }, staleGrant), 'newsroom_announcement_publish_forbidden', 403);
  f.sqlite.prepare('UPDATE newsroom_memberships SET can_publish_announcements=1 WHERE email=?').run(adminEmail);
  value = (await json(await f.call('/' + value.id + '/publish', 'POST', { revision: 1, liveRevision: 1 }, staleGrant))).announcement;
  assert.equal(value.state, 'published'); assert.equal(value.publishedBy, adminEmail);
  const next = await f.create(fields({ liveRevision: 2 }), staleGrant);
  assert.equal((await json(await f.call('/' + next.id + '/submit', 'POST', { revision: 1 }, staleGrant))).announcement.state, 'in_review');
  f.sqlite.prepare('UPDATE newsroom_memberships SET can_publish_announcements=0 WHERE email=?').run(adminEmail);
  await rejects(f.call('/' + next.id + '/publish', 'POST', { revision: 2, liveRevision: 2 }, staleGrant), 'newsroom_announcement_publish_forbidden', 403);
  assert.equal(f.records('newsroom_settings')[0].revision, 2);
});

test('publishing guards both current announcement and live revisions, allowing an owner to deliberately review the latest banner', async t => {
  const f = fixture(); t.after(f.close);
  let value = await f.create();
  value = (await json(await f.call('/' + value.id + '/submit', 'POST', { revision: 1 }))).announcement;
  f.sqlite.exec("UPDATE newsroom_settings SET announcement_en='Newer live banner',revision=2 WHERE id=1");
  await rejects(f.call('/' + value.id + '/publish', 'POST', { revision: 2, liveRevision: 1 }, primary), 'revision_conflict', 409);
  assert.equal(f.records('newsroom_announcements')[0].state, 'in_review'); assert.equal(f.records('newsroom_notifications').length, 1);
  const refreshed = await json(await f.call('', 'GET', undefined, primary));
  assert.equal(refreshed.live.announcementEn, 'Newer live banner');
  const result = await json(await f.call('/' + value.id + '/publish', 'POST', { revision: 2, liveRevision: refreshed.live.revision }, primary));
  assert.equal(result.live.revision, 3); assert.equal(result.announcement.state, 'published');
});

test('draft creation and saving survive a changed live banner without weakening the publish version guard', async t => {
  const f = fixture(); t.after(f.close);
  f.sqlite.exec("UPDATE newsroom_settings SET announcement_en='Newer live banner',revision=2 WHERE id=1");
  let value = await f.create(fields(), primary);
  assert.equal(value.liveRevision, 1); assert.equal(value.state, 'draft');
  value = (await json(await f.call('/' + value.id, 'PUT', { ...fields({ announcementEn: 'An updated saved draft' }), revision: 1 }, primary))).announcement;
  assert.equal(value.revision, 2); assert.equal(value.announcementEn, 'An updated saved draft');
  assert.equal(f.records('newsroom_settings')[0].announcement_en, 'Newer live banner');
  await rejects(f.call('/' + value.id + '/publish', 'POST', { revision: 2, liveRevision: 1 }, primary), 'revision_conflict', 409);
  assert.equal(f.records('newsroom_settings')[0].revision, 2);
  assert.equal(f.records('newsroom_announcements')[0].state, 'draft'); assert.equal(f.records('newsroom_notifications').length, 0);
});

test('an in-flight live change or revoked grant cannot commit a partial publish', async t => {
  const f = fixture(); t.after(f.close);
  const initialAudit = f.records('newsroom_audit');
  f.sqlite.prepare('UPDATE newsroom_memberships SET can_publish_announcements=1 WHERE email=?').run(adminEmail);
  const actor = identity(adminEmail, 'manager', true), value = await f.create(fields(), actor);
  f.beforeBatch(() => f.sqlite.exec('UPDATE newsroom_settings SET revision=2 WHERE id=1'));
  await rejects(f.call('/' + value.id + '/publish', 'POST', { revision: 1, liveRevision: 1 }, actor), 'revision_conflict', 409);
  assert.equal(f.records('newsroom_announcements')[0].state, 'draft'); assert.equal(f.records('newsroom_notifications').length, 0);
  f.beforeBatch(() => f.sqlite.prepare('UPDATE newsroom_memberships SET active=0 WHERE email=?').run(adminEmail));
  await rejects(f.call('/' + value.id + '/publish', 'POST', { revision: 1, liveRevision: 2 }, actor), 'revision_conflict', 409);
  assert.equal(f.records('newsroom_announcements')[0].state, 'draft'); assert.equal(f.records('newsroom_settings')[0].revision, 2);
  assertAuditAppended(f, initialAudit, ['announcement_created']);
});

test('outbox failure rolls back review transitions and live banner publication with their audit entries', async t => {
  const f = fixture(); t.after(f.close);
  const initialAudit = f.records('newsroom_audit');
  const value = await f.create();
  f.sqlite.exec("CREATE TRIGGER stop_announcement_mail BEFORE INSERT ON newsroom_notifications BEGIN SELECT RAISE(ABORT,'mail storage unavailable'); END;");
  await rejects(f.call('/' + value.id + '/submit', 'POST', { revision: 1 }), 'newsroom_announcements_unavailable', 503);
  assert.equal(f.records('newsroom_announcements')[0].state, 'draft'); assert.equal(f.records('newsroom_announcements')[0].revision, 1);
  await rejects(f.call('/' + value.id + '/publish', 'POST', { revision: 1, liveRevision: 1 }, primary), 'newsroom_announcements_unavailable', 503);
  const own = await f.create(fields(), primary);
  await rejects(f.call('/' + own.id + '/publish', 'POST', { revision: 1, liveRevision: 1 }, primary), 'newsroom_announcements_unavailable', 503);
  assert.equal(f.records('newsroom_settings')[0].revision, 1); assert.equal(f.records('newsroom_settings')[0].announcement_enabled, 0);
  assertAuditAppended(f, initialAudit, ['announcement_created', 'announcement_created']); assert.equal(f.records('newsroom_notifications').length, 0);
});

test('concurrent submissions use the saved revision and queue a single set of owner notifications', async t => {
  const f = fixture(); t.after(f.close);
  const value = await f.create();
  const results = await Promise.allSettled([f.call('/' + value.id + '/submit', 'POST', { revision: 1 }), f.call('/' + value.id + '/submit', 'POST', { revision: 1 })]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected' && result.reason.code === 'revision_conflict').length, 1);
  assert.equal(f.records('newsroom_announcements')[0].revision, 2); assert.equal(f.records('newsroom_notifications').length, 1);
});

test('legacy owner rows and forged owner flags cannot read or mutate announcements or receive owner alerts', async t => {
  const f = fixture(); t.after(f.close);
  let value = await f.create();
  value = (await json(await f.call('/' + value.id + '/submit', 'POST', { revision: value.revision }))).announcement;
  const auditCount = f.records('newsroom_audit').length;
  for (const actor of [identity(ownerEmail, 'owner', true), { ...identity(ownerEmail, 'owner', true), platformOwner: true },
    { ...identity(ownerEmail, 'manager', true), platformOwner: true }, identity(ADMIN_EMAIL, 'owner', true)]) {
    for (const [path, method, body] of [
      ['', 'GET', undefined], ['', 'POST', fields()], ['/' + value.id, 'GET', undefined],
      ['/' + value.id, 'PUT', { ...fields(), revision: value.revision }],
      ['/' + value.id + '/submit', 'POST', { revision: value.revision }],
      ['/' + value.id + '/publish', 'POST', { revision: value.revision, liveRevision: 1 }],
      ['/' + value.id + '/return', 'POST', { revision: value.revision, feedback: 'Forged review' }],
    ]) await rejects(f.call(path, method, body, actor), 'access_denied', 403);
  }
  assert.equal(f.records('newsroom_announcements')[0].state, 'in_review');
  assert.equal(f.records('newsroom_settings')[0].revision, 1);
  assert.equal(f.records('newsroom_audit').length, auditCount);
  assert.deepEqual(f.records('newsroom_notifications').map(row => row.recipient), [ADMIN_EMAIL]);
  const published = await json(await f.call('/' + value.id + '/publish', 'POST', { revision: value.revision, liveRevision: 1 }, primary));
  assert.equal(published.announcement.publishedBy, ADMIN_EMAIL);
  assert.equal(f.records('newsroom_notifications').some(row => row.recipient === ownerEmail), false);
});

test('announcement routes reject non-administrators, invalid bodies, unsafe methods and nonexistent records', async t => {
  const f = fixture(); t.after(f.close);
  for (const role of ['writer', 'publisher', 'unknown']) await rejects(f.call('', 'GET', undefined, identity(adminEmail, role, true)), 'access_denied', 403);
  f.sqlite.prepare('UPDATE newsroom_memberships SET active=0 WHERE email=?').run(adminEmail);
  await rejects(f.call(), 'access_denied', 403);
  f.sqlite.prepare('UPDATE newsroom_memberships SET active=1 WHERE email=?').run(adminEmail);
  await rejects(f.call('', 'DELETE', {}), 'method_not_allowed', 405);
  await rejects(f.call('', 'POST', { ...fields(), authorEmail: ADMIN_EMAIL }), 'newsroom_announcement_invalid', 400);
  await rejects(f.call('', 'POST', fields({ announcementAr: 'x'.repeat(501) })), 'newsroom_announcement_invalid', 400);
  await rejects(f.call('', 'POST', fields({ liveRevision: 0 })), 'revision_required', 400);
  await rejects(f.call('/not-an-id', 'GET'), 'not_found', 404);
  await rejects(f.call('?email=' + otherEmail), 'invalid_query', 400);
  await rejects(f.service.handle(new Request(origin + base, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' }), f.env, identity()), 'json_required', 415);
  await rejects(f.service.handle(new Request(origin + base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(8193) }), f.env, identity()), 'request_too_large', 413);
  assert.equal(await f.service.handle(new Request(origin + '/api/admin/newsroom/settings'), f.env, identity()), null);
});

test('the actual Worker requires authentication, same-origin CSRF and active administrative membership for announcement changes', async t => {
  const f = fixture(); t.after(f.close);
  const authenticate = async request => {
    const email = request.headers.get('X-Test-Identity');
    if (!email) throw new CmsError('sign_in_required', 401);
    return identity(email);
  };
  const worker = createCmsWorker({ authenticate, logger: { error() {} }, newsroomNotifications: { async drain() {} } });
  const headers = { 'X-Test-Identity': adminEmail, 'Content-Type': 'application/json', Origin: origin, 'X-CSRF-Token': await csrfToken(identity(), f.env) };
  const call = (values, method = 'POST') => worker.fetch(new Request(origin + base, { method, headers: values, body: method === 'GET' ? undefined : JSON.stringify(fields()) }), f.env);
  assert.equal((await call({}, 'GET')).status, 401);
  assert.equal((await call({ ...headers, 'X-CSRF-Token': 'invalid' })).status, 403);
  assert.equal((await call({ ...headers, Origin: 'https://foreign.example' })).status, 403);
  const saved = await json(await call(headers), 201);
  assert.equal(saved.announcement.authorEmail, adminEmail);
  f.sqlite.prepare("UPDATE newsroom_memberships SET role='writer' WHERE email=?").run(adminEmail);
  assert.equal((await call(headers)).status, 403);
  f.sqlite.prepare("UPDATE newsroom_memberships SET role='manager',active=0 WHERE email=?").run(adminEmail);
  assert.equal((await call(headers)).status, 403);
  assert.equal(f.records('newsroom_announcements').length, 1);
});

const sourceFields = overrides => ({ name: 'Evening broadcast', text: 'Our special community broadcast starts tonight.', announcementEnabled: true, liveNow: true, liveRevision: 1, ...overrides });
const prepared = async (_ai, text) => ({ sourceText: text, sourceLanguage: text ? 'en' : null, announcementEn: text, announcementAr: text ? 'يبدأ برنامجنا المجتمعي الخاص الليلة.' : '', translationStatus: text ? 'current' : 'empty' });

const streamFields = overrides => ({ name: 'Evening livestream', kind: 'livestream', streamUrl: 'https://example.test/live', durationMinutes: 120, liveRevision: 1, ...overrides });
function broadcaster(f, email = adminEmail, direct = true) {
  f.sqlite.prepare("UPDATE newsroom_memberships SET role='broadcaster',can_publish_announcements=? WHERE email=?").run(Number(direct), email);
  return identity(email, 'broadcaster', direct);
}

test('Broadcasters save only structured livestream announcements with server-generated bilingual copy', async t => {
  const f = fixture({ translate() { throw Error('Livestreams must not call translation'); } }); t.after(f.close);
  const actor = broadcaster(f);
  await rejects(f.call('', 'POST', sourceFields(), actor), 'access_denied', 403);
  for (const extra of [{ text: 'Breaking story' }, { announcementAr: 'خبر' }, { announcementEn: 'News' }, { announcementEnabled: false }, { liveNow: false }]) {
    await rejects(f.call('', 'POST', streamFields(extra), actor), 'newsroom_announcement_stream_only', 400);
  }
  for (const streamUrl of ['javascript:alert(1)', 'https://user:pass@example.test/', 'https://example.test/\nnews', 'https://example.test/' + 'a'.repeat(400)]) {
    await rejects(f.call('', 'POST', streamFields({ streamUrl }), actor), 'newsroom_announcement_stream_url_invalid', 400);
  }
  const value = await f.create(streamFields(), actor);
  assert.equal(value.kind, 'livestream'); assert.equal(value.streamUrl, 'https://example.test/live');
  assert.equal(value.announcementEn, 'Our live broadcast is available now at https://example.test/live');
  assert.match(value.announcementAr, /https:\/\/example.test\/live/);
  assert.equal(value.announcementEnabled, true); assert.equal(value.liveNow, true); assert.equal(value.translationStatus, 'current');
  assert.ok(value.availableActions.includes('publish')); assert.ok(value.availableActions.includes('submit'));
  assert.equal((await f.read()).announcementEnabled, false);
  await rejects(f.call('/' + value.id, 'PUT', { ...sourceFields(), kind: 'general', revision: value.revision }, actor), 'access_denied', 403);
});

test('a Broadcaster without a direct publishing grant can save and send a livestream for Owner review', async t => {
  const f = fixture(); t.after(f.close); const actor = broadcaster(f, adminEmail, false);
  let value = await f.create(streamFields(), actor);
  assert.ok(value.availableActions.includes('submit')); assert.equal(value.availableActions.includes('publish'), false);
  await rejects(f.call('/' + value.id + '/publish', 'POST', { revision: 1, liveRevision: 1 }, actor), 'newsroom_announcement_publish_forbidden', 403);
  value = (await json(await f.call('/' + value.id + '/submit', 'POST', { revision: 1 }, actor))).announcement;
  assert.equal(value.state, 'in_review'); assert.deepEqual(f.records('newsroom_notifications').map(row => row.recipient), [ADMIN_EMAIL]);
  const published = await json(await f.call('/' + value.id + '/publish', 'POST', { revision: value.revision, liveRevision: 1 }, primary));
  assert.equal(published.live.liveNow, true);
});

test('livestream-only publication cannot replace another author’s stream or a general alert, including untracked settings', async t => {
  const f = fixture(); t.after(f.close); const actor = broadcaster(f), other = broadcaster(f, otherEmail);
  const mine = await f.create(streamFields(), actor), theirs = await f.create(streamFields(), other);
  let published = await json(await f.call('/' + mine.id + '/publish', 'POST', { revision: 1, liveRevision: 1 }, actor));
  await rejects(f.call('/' + theirs.id + '/publish', 'POST', { revision: 1, liveRevision: published.live.revision }, other), 'newsroom_announcement_live_slot_restricted', 409);
  const replacement = await f.create(streamFields({ liveRevision: published.live.revision }), actor);
  published = await json(await f.call('/' + replacement.id + '/publish', 'POST', { revision: 1, liveRevision: published.live.revision }, actor));
  assert.equal(published.announcement.isLive, true);
  const alert = await f.create(fields({ liveRevision: published.live.revision }), primary);
  published = await json(await f.call('/' + alert.id + '/publish', 'POST', { revision: 1, liveRevision: published.live.revision }, primary));
  await rejects(f.call('/' + theirs.id + '/publish', 'POST', { revision: 1, liveRevision: published.live.revision }, other), 'newsroom_announcement_live_slot_restricted', 409);
  f.sqlite.exec("UPDATE newsroom_settings SET mutation_token='manual-settings',expires_at=NULL");
  await rejects(f.call('/' + theirs.id + '/publish', 'POST', { revision: 1, liveRevision: published.live.revision }, other), 'newsroom_announcement_live_slot_restricted', 409);
  f.sqlite.exec('UPDATE newsroom_settings SET expires_at=1');
  published = await json(await f.call('/' + theirs.id + '/publish', 'POST', { revision: 1, liveRevision: published.live.revision }, other));
  assert.equal(published.announcement.authorEmail, otherEmail);
});

test('livestream publication rechecks role privileges, member grants and live-slot ownership at commit', async t => {
  for (const revoke of [
    f => f.sqlite.exec("UPDATE newsroom_roles SET active=0 WHERE id='broadcaster'"),
    f => f.sqlite.exec("UPDATE newsroom_roles SET permissions_json='[\"newsroom.access\",\"newsroom.announcements.read\"]' WHERE id='broadcaster'"),
    f => f.sqlite.prepare('UPDATE newsroom_memberships SET can_publish_announcements=0 WHERE email=?').run(adminEmail),
    f => f.sqlite.exec("UPDATE newsroom_settings SET announcement_enabled=1,mutation_token='a-new-general-banner'"),
  ]) {
    const f = fixture(); t.after(f.close); const initialAudit = f.records('newsroom_audit'); const actor = broadcaster(f), value = await f.create(streamFields(), actor);
    f.beforeBatch(() => revoke(f));
    await rejects(f.call('/' + value.id + '/publish', 'POST', { revision: 1, liveRevision: 1 }, actor), 'revision_conflict', 409);
    assert.equal(f.records('newsroom_announcements')[0].state, 'draft'); assert.equal(f.records('newsroom_notifications').length, 0);
    assert.equal(f.records('newsroom_settings')[0].revision, 1); assertAuditAppended(f, initialAudit, ['announcement_created']);
  }
});

test('demotion to Broadcaster prevents editing, publishing or stopping a former general announcement', async t => {
  const f = fixture(); t.after(f.close);
  const value = await f.create(fields());
  const actor = broadcaster(f);
  const loaded = await json(await f.call('/' + value.id, 'GET', undefined, actor));
  assert.deepEqual(loaded.announcement.availableActions, []);
  for (const [path, method, body] of [
    ['', 'PUT', { ...streamFields(), revision: 1 }], ['/publish', 'POST', { revision: 1, liveRevision: 1 }],
    ['/unpublish', 'POST', { revision: 1, liveRevision: 1 }], ['', 'DELETE', { revision: 1 }],
  ]) await rejects(f.call('/' + value.id + path, method, body, actor), 'access_denied', 403);
});

test('announcement reads recheck current access in the data query after an in-flight role change', async t => {
  for (const detail of [false, true]) {
    const f = fixture(); t.after(f.close);
    const value = await f.create(fields());
    const prepare = f.env.CMS_DB.prepare;
    let changed = false;
    f.env.CMS_DB.prepare = sql => {
      if (!changed && sql.startsWith('SELECT * FROM newsroom_announcements')) {
        changed = true;
        f.sqlite.exec("UPDATE newsroom_roles SET permissions_json='[\"newsroom.access\"]' WHERE id='manager'");
      }
      return prepare(sql);
    };
    if (detail) await rejects(f.call('/' + value.id), 'newsroom_announcement_not_found', 404);
    else assert.deepEqual((await json(await f.call())).announcements, []);
    assert.equal(changed, true);
  }
});

test('explicit announcement management permits editing and returning others without granting creation or publication', async t => {
  const f = fixture({ translate: prepared }); t.after(f.close);
  let value = await f.create(sourceFields());
  value = (await json(await f.call('/' + value.id + '/submit', 'POST', { revision: 1 }))).announcement;
  const permissions = ['newsroom.access','newsroom.announcements.read','newsroom.announcements.manage'];
  f.sqlite.prepare("INSERT INTO newsroom_roles(id,name_ar,name_en,profile,permissions_json,updated_at,updated_by,mutation_token) VALUES('announcement-reviewer','مراجع','Announcement reviewer','publisher',?,1,?,'reviewer')").run(JSON.stringify(permissions), ADMIN_EMAIL);
  f.sqlite.prepare("UPDATE newsroom_memberships SET role='announcement-reviewer' WHERE email=?").run(otherEmail);
  const actor = { ...identity(otherEmail, 'announcement-reviewer'), newsroomPermissions: new Set(permissions) };
  const loaded = (await json(await f.call('', 'GET', undefined, actor))).announcements[0];
  assert.ok(loaded.availableActions.includes('return')); assert.ok(loaded.availableActions.includes('update')); assert.equal(loaded.availableActions.includes('publish'), false);
  value = (await json(await f.call('/' + value.id, 'PUT', { ...sourceFields({ text: 'Updated by the assigned reviewer.' }), revision: value.revision }, actor))).announcement;
  assert.equal(value.state, 'draft'); assert.equal(value.authorEmail, adminEmail);
  await rejects(f.call('', 'POST', sourceFields(), actor), 'access_denied', 403);
  await rejects(f.call('/' + value.id + '/publish', 'POST', { revision: value.revision, liveRevision: 1 }, actor), 'newsroom_announcement_publish_forbidden', 403);
  f.sqlite.exec("UPDATE newsroom_roles SET permissions_json='[\"newsroom.access\",\"newsroom.announcements.read\"]' WHERE id='announcement-reviewer'");
  assert.deepEqual((await json(await f.call('', 'GET', undefined, actor))).announcements, []);
  await rejects(f.call('/' + value.id, 'GET', undefined, actor), 'newsroom_announcement_not_found', 404);
});

test('lifecycle migration names existing records while preserving published content, live state and tokens', t => {
  const ids = ['11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333333'];
  const f = fixture({ beforeLifecycle(db) {
    const insert = db.prepare(`INSERT INTO newsroom_announcements(id,author_email,announcement_ar,announcement_en,state,live_revision,created_at,updated_at,published_at,published_by,mutation_token) VALUES(?,?,?,?,?,1,1,1,1,?,?)`);
    insert.run(ids[0], ADMIN_EMAIL, '', '', 'published', ADMIN_EMAIL, 'empty-token');
    insert.run(ids[1], ADMIN_EMAIL, '', 'Evening draft', 'draft', ADMIN_EMAIL, 'draft-token');
    insert.run(ids[2], ADMIN_EMAIL, 'بث مباشر', 'Live broadcast', 'published', ADMIN_EMAIL, 'live-token');
    db.prepare("UPDATE newsroom_settings SET announcement_ar='بث مباشر',announcement_en='Live broadcast',announcement_enabled=1,live_now=1,revision=7,mutation_token='live-token' WHERE id=1").run();
  } }); t.after(f.close);
  const rows = f.records('newsroom_announcements');
  assert.deepEqual(rows.map(row => [row.name, row.translation_status, row.state, row.mutation_token]), [['Announcement 11111111', 'empty', 'published', 'empty-token'], ['Evening draft', 'unknown', 'draft', 'draft-token'], ['Live broadcast', 'current', 'published', 'live-token']]);
  assert.ok(rows.every(row => row.deleted_at === null && row.unpublished_at === null && row.revision === 1));
  const live = f.records('newsroom_settings')[0]; assert.equal(live.revision, 7); assert.equal(live.mutation_token, 'live-token'); assert.equal(live.announcement_enabled, 1); assert.equal(live.announcement_ar, 'بث مباشر');
});

test('named source drafts translate on save, never leak internal metadata publicly and block owner self-submission', async t => {
  const f = fixture({ translate: prepared }); t.after(f.close);
  const value = await f.create(sourceFields(), primary);
  assert.equal(value.name, 'Evening broadcast'); assert.equal(value.sourceLanguage, 'en'); assert.equal(value.translationStatus, 'current');
  assert.equal(value.sourceText, sourceFields().text); assert.ok(value.announcementAr); assert.equal(value.isLive, false);
  await rejects(f.call('/' + value.id + '/submit', 'POST', { revision: 1 }, primary), 'newsroom_announcement_owner_submit_forbidden', 403);
  assert.equal(f.records('newsroom_notifications').length, 0);
  assert.deepEqual(Object.keys(await readNewsroomAnnouncement(f.env)).sort(), ['announcementAr', 'announcementEn', 'announcementEnabled', 'expiresAt', 'liveNow']);
  await rejects(f.create(sourceFields({ name: '' })), 'newsroom_announcement_name_required', 400);
});

test('translation failure saves the original and clears stale target text without changing the public banner', async t => {
  let fail = false;
  const f = fixture({ translate: (...args) => { if (fail) throw Error('provider-unavailable'); return prepared(...args); } }); t.after(f.close);
  let value = await f.create(sourceFields()); fail = true;
  value = (await json(await f.call('/' + value.id, 'PUT', { ...sourceFields({ text: 'A changed announcement for tonight.' }), revision: 1 }))).announcement;
  assert.equal(value.sourceText, 'A changed announcement for tonight.'); assert.equal(value.translationStatus, 'failed'); assert.equal(value.announcementAr, ''); assert.equal(value.announcementEn, value.sourceText);
  await rejects(f.call('/' + value.id + '/submit', 'POST', { revision: value.revision }), 'newsroom_announcement_translation_required', 400);
  assert.equal((await readNewsroomAnnouncement(f.env)).announcementEnabled, false);
});

test('live announcements require unpublishing before deletion and can be edited, resubmitted and republished afterwards', async t => {
  const f = fixture({ translate: prepared }); t.after(f.close);
  f.sqlite.prepare('UPDATE newsroom_memberships SET can_publish_announcements=1 WHERE email=?').run(adminEmail);
  const admin = identity(adminEmail, 'manager', true);
  let value = await f.create(sourceFields(), admin);
  let result = await json(await f.call('/' + value.id + '/publish', 'POST', { revision: 1, liveRevision: 1 }, admin)); value = result.announcement;
  assert.equal(value.isLive, true);
  await rejects(f.call('/' + value.id, 'DELETE', { revision: value.revision }, admin), 'newsroom_announcement_unpublish_first', 409);
  result = await json(await f.call('/' + value.id + '/unpublish', 'POST', { revision: value.revision, liveRevision: result.live.revision }, admin)); value = result.announcement;
  assert.equal(value.state, 'unpublished'); assert.equal(result.live.announcementEnabled, false); assert.equal(result.live.liveNow, false);
  value = (await json(await f.call('/' + value.id, 'PUT', { ...sourceFields({ text: 'An updated evening announcement.', liveRevision: result.live.revision }), revision: value.revision }, admin))).announcement;
  assert.equal(value.state, 'draft'); assert.equal(value.unpublishedAt, null);
  value = (await json(await f.call('/' + value.id + '/submit', 'POST', { revision: value.revision }, admin))).announcement;
  assert.equal(value.state, 'in_review');
  result = await json(await f.call('/' + value.id + '/publish', 'POST', { revision: value.revision, liveRevision: result.live.revision }, primary)); value = result.announcement;
  assert.equal(value.state, 'published'); assert.equal(value.isLive, true); assert.equal(result.live.announcementEn, 'An updated evening announcement.');
  const events = f.records('newsroom_notifications').map(row => row.event); assert.ok(events.includes('announcement_unpublished')); assert.ok(events.includes('announcement_submitted'));
});

test('an older published record cannot unpublish a newer banner but can be safely deleted with its audit history retained', async t => {
  const f = fixture({ translate: prepared }); t.after(f.close);
  const old = await f.create(sourceFields({ name: 'Older' }), primary);
  const first = await json(await f.call('/' + old.id + '/publish', 'POST', { revision: 1, liveRevision: 1 }, primary));
  const newer = await f.create(sourceFields({ name: 'Newer', liveRevision: first.live.revision }), primary);
  const next = await json(await f.call('/' + newer.id + '/publish', 'POST', { revision: 1, liveRevision: first.live.revision }, primary));
  await rejects(f.call('/' + old.id + '/unpublish', 'POST', { revision: first.announcement.revision, liveRevision: next.live.revision }, primary), 'newsroom_announcement_not_live', 409);
  await json(await f.call('/' + old.id, 'DELETE', { revision: first.announcement.revision }, primary));
  const list = await json(await f.call('', 'GET', undefined, primary)); assert.deepEqual(list.announcements.map(row => row.id), [newer.id]); assert.equal(list.announcements[0].isLive, true);
  await rejects(f.call('/' + old.id, 'GET', undefined, primary), 'newsroom_announcement_not_found', 404);
  assert.ok(f.records('newsroom_audit').some(row => row.entity_id === old.id && row.action === 'announcement_deleted')); assert.ok(f.records('newsroom_announcements').some(row => row.id === old.id && row.deleted_at !== null));
  assert.equal((await readNewsroomAnnouncement(f.env)).announcementEnabled, true);
});

test('unpublish rechecks live revisions and current direct-publish grants atomically', async t => {
  const f = fixture({ translate: prepared }); t.after(f.close);
  f.sqlite.prepare('UPDATE newsroom_memberships SET can_publish_announcements=1 WHERE email=?').run(adminEmail);
  const admin = identity(adminEmail, 'manager', true), value = await f.create(sourceFields(), admin);
  const published = await json(await f.call('/' + value.id + '/publish', 'POST', { revision: 1, liveRevision: 1 }, admin));
  await rejects(f.call('/' + value.id + '/unpublish', 'POST', { revision: 2, liveRevision: 1 }, admin), 'revision_conflict', 409);
  const before = f.records('newsroom_notifications').length;
  f.beforeBatch(() => f.sqlite.prepare('UPDATE newsroom_memberships SET can_publish_announcements=0 WHERE email=?').run(adminEmail));
  await rejects(f.call('/' + value.id + '/unpublish', 'POST', { revision: 2, liveRevision: published.live.revision }, admin), 'revision_conflict', 409);
  assert.equal(f.records('newsroom_notifications').length, before); assert.equal((await readNewsroomAnnouncement(f.env)).announcementEnabled, true);
  await rejects(f.call('/' + value.id + '/unpublish', 'POST', { revision: 2, liveRevision: published.live.revision }, admin), 'newsroom_announcement_publish_forbidden', 403);
});

test('expiry migration preserves existing banners, records and article removal timers with null defaults', t => {
  let originalSettings, originalAnnouncement, originalPost;
  const id = '11111111-1111-1111-1111-111111111111';
  const f = fixture({ beforeExpiry(db) {
    db.prepare(`INSERT INTO newsroom_announcements(id,author_email,name,source_text,source_language,translation_status,announcement_ar,announcement_en,
      announcement_enabled,live_now,state,live_revision,created_at,updated_at,published_at,published_by,mutation_token)
      VALUES(?,?,'Existing banner','Existing banner','en','current','خبر محفوظ','Existing banner',1,1,'published',6,1,2,2,?,'original-token')`).run(id, ADMIN_EMAIL, ADMIN_EMAIL);
    db.prepare("UPDATE newsroom_settings SET announcement_ar='خبر محفوظ',announcement_en='Existing banner',announcement_enabled=1,live_now=1,revision=7,updated_at=2,mutation_token='original-token' WHERE id=1").run();
    db.prepare(`INSERT INTO cms_publishing_posts(id,title,slug,body,channels_json,created_at,updated_at,updated_by,mutation_token,remove_at)
      VALUES('timed-article','Existing article','timed-article','Article with its own removal timer','["website"]',1,2,?,'article-token',1900000000000)`).run(ADMIN_EMAIL);
    originalSettings = { ...db.prepare('SELECT * FROM newsroom_settings').get() };
    originalAnnouncement = { ...db.prepare('SELECT * FROM newsroom_announcements').get() };
    originalPost = { ...db.prepare('SELECT * FROM cms_publishing_posts').get() };
  } }); t.after(f.close);
  assert.deepEqual({ ...f.records('newsroom_settings')[0] }, { ...originalSettings, expires_at: null });
  assert.deepEqual({ ...f.records('newsroom_announcements')[0] }, { ...originalAnnouncement, duration_minutes: null, expires_at: null, kind: 'general', stream_url: '' });
  assert.deepEqual({ ...f.records('cms_publishing_posts')[0] }, originalPost);
  for (const value of [0, -1, 1.5, 525601]) {
    assert.throws(() => f.sqlite.prepare('UPDATE newsroom_announcements SET duration_minutes=? WHERE id=?').run(value, id), /CHECK/);
  }
  for (const table of ['newsroom_announcements', 'newsroom_settings']) {
    for (const value of [0, -1, 1.5]) assert.throws(() => f.sqlite.prepare(`UPDATE ${table} SET expires_at=?`).run(value), /CHECK/);
  }
});

test('duration is validated, preserved for older saves and may be explicitly disabled without touching live settings', async t => {
  const f = fixture({ translate: prepared }); t.after(f.close);
  const legacy = await f.create(sourceFields());
  assert.equal(legacy.durationMinutes, null); assert.equal(legacy.expiresAt, null);
  for (const durationMinutes of [0, -1, 1.5, 525601, '60', true, {}, []]) {
    await rejects(f.create(sourceFields({ durationMinutes })), 'newsroom_announcement_invalid', 400);
  }
  let value = await f.create(sourceFields({ durationMinutes: 525600 }));
  assert.equal(value.durationMinutes, 525600); assert.equal(value.expiresAt, null);
  value = (await json(await f.call('/' + value.id, 'PUT', { ...sourceFields(), revision: value.revision }))).announcement;
  assert.equal(value.durationMinutes, 525600); assert.equal(value.expiresAt, null);
  value = (await json(await f.call('/' + value.id, 'PUT', { ...sourceFields({ durationMinutes: null }), revision: value.revision }))).announcement;
  assert.equal(value.durationMinutes, null); assert.equal(value.expiresAt, null);
  assert.equal(f.records('newsroom_settings')[0].revision, 1);
});

test('duration starts at successful publication after review delay and expires both public flags at the exact boundary', async t => {
  const f = fixture({ translate: prepared }); t.after(f.close);
  let value = await f.create(sourceFields({ durationMinutes: 120 }));
  const submittedAt = Date.parse('2026-12-25T10:00:00Z'); f.setNow(submittedAt);
  value = (await json(await f.call('/' + value.id + '/submit', 'POST', { revision: value.revision }))).announcement;
  assert.equal(value.expiresAt, null);
  const publishAt = Date.parse('2026-12-29T14:30:00Z'); f.setNow(publishAt);
  const result = await json(await f.call('/' + value.id + '/publish', 'POST', { revision: value.revision, liveRevision: 1 }, primary));
  const deadline = publishAt + 120 * 60000, deadlineIso = new Date(deadline).toISOString();
  assert.equal(result.announcement.publishedAt, new Date(publishAt).toISOString());
  assert.equal(result.announcement.expiresAt, deadlineIso); assert.equal(result.live.expiresAt, deadlineIso);
  assert.equal(f.records('newsroom_announcements')[0].expires_at, deadline); assert.equal(f.records('newsroom_settings')[0].expires_at, deadline);
  const payload = JSON.parse(f.records('newsroom_notifications').find(row => row.event === 'announcement_published').payload_json);
  assert.equal(payload.durationMinutes, 120); assert.equal(payload.expiresAt, deadlineIso);
  f.setNow(deadline - 1);
  assert.equal((await f.read()).announcementEnabled, true); assert.equal((await f.read()).liveNow, true);
  assert.equal((await json(await f.call('/' + value.id, 'GET'))).announcement.isLive, true);
  f.setNow(deadline);
  const publicValue = await f.read();
  assert.equal(publicValue.announcementEnabled, false); assert.equal(publicValue.liveNow, false); assert.equal(publicValue.expiresAt, deadlineIso);
  assert.equal(publicValue.announcementEn, sourceFields().text);
  const expired = await json(await f.call());
  assert.equal(expired.announcements[0].state, 'expired'); assert.equal(expired.announcements[0].isLive, false);
  assert.equal(expired.live.announcementEnabled, false); assert.equal(expired.live.liveNow, false); assert.equal(expired.live.expiresAt, deadlineIso);
  assert.equal(f.records('newsroom_settings')[0].announcement_enabled, 1); assert.equal(f.records('newsroom_settings')[0].live_now, 1);
});

test('legacy publications have no expiry even far in the future', async t => {
  const f = fixture(); t.after(f.close);
  const value = await f.create(fields(), primary);
  const result = await json(await f.call('/' + value.id + '/publish', 'POST', { revision: 1, liveRevision: 1 }, primary));
  assert.equal(result.announcement.durationMinutes, null); assert.equal(result.announcement.expiresAt, null); assert.equal(result.live.expiresAt, null);
  f.setNow(Date.parse('2099-12-25T09:00:00Z'));
  assert.equal((await f.read()).announcementEnabled, true); assert.equal((await f.read()).liveNow, true);
  assert.equal((await json(await f.call('/' + value.id, 'GET', undefined, primary))).announcement.isLive, true);
});

test('expired authors can edit and resubmit while current publishing permissions still control republication', async t => {
  const f = fixture({ translate: prepared }); t.after(f.close);
  let value = await f.create(sourceFields({ durationMinutes: 1 }));
  value = (await json(await f.call('/' + value.id + '/submit', 'POST', { revision: 1 }))).announcement;
  let published = await json(await f.call('/' + value.id + '/publish', 'POST', { revision: value.revision, liveRevision: 1 }, primary));
  f.setNow(Date.parse(published.announcement.expiresAt));
  assert.ok((await json(await f.call('/' + value.id, 'GET', undefined, primary))).announcement.availableActions.includes('update'));
  value = (await json(await f.call('/' + value.id, 'PUT', { ...sourceFields({ liveRevision: published.live.revision }), revision: published.announcement.revision }))).announcement;
  assert.equal(value.state, 'draft'); assert.equal(value.durationMinutes, 1); assert.equal(value.expiresAt, null);
  await rejects(f.call('/' + value.id + '/publish', 'POST', { revision: value.revision, liveRevision: published.live.revision }), 'newsroom_announcement_publish_forbidden', 403);
  value = (await json(await f.call('/' + value.id + '/submit', 'POST', { revision: value.revision }))).announcement;
  assert.equal(value.state, 'in_review'); assert.equal(value.expiresAt, null);
  const nextPublish = Date.parse('2027-01-01T10:00:00Z'); f.setNow(nextPublish);
  published = await json(await f.call('/' + value.id + '/publish', 'POST', { revision: value.revision, liveRevision: published.live.revision }, primary));
  assert.equal(published.announcement.expiresAt, new Date(nextPublish + 60000).toISOString()); assert.equal(published.announcement.isLive, true);
  f.setNow(nextPublish + 60000);
  value = (await json(await f.call('/' + value.id + '/submit', 'POST', { revision: published.announcement.revision }))).announcement;
  assert.equal(value.state, 'in_review'); assert.equal(value.expiresAt, null);
  const submitted = JSON.parse(f.records('newsroom_notifications').filter(row => row.event === 'announcement_submitted').at(-1).payload_json);
  assert.equal(submitted.expiresAt, null); assert.equal(submitted.durationMinutes, 1);
});

test('expired direct publishers can republish with a fresh deadline and cannot reuse revoked grants', async t => {
  const f = fixture(); t.after(f.close);
  f.sqlite.prepare('UPDATE newsroom_memberships SET can_publish_announcements=1 WHERE email=?').run(adminEmail);
  const actor = identity(adminEmail, 'manager', true), value = await f.create(fields({ durationMinutes: 1 }), actor);
  let published = await json(await f.call('/' + value.id + '/publish', 'POST', { revision: 1, liveRevision: 1 }, actor));
  f.setNow(Date.parse(published.announcement.expiresAt) + 60000);
  published = await json(await f.call('/' + value.id + '/publish', 'POST', { revision: published.announcement.revision, liveRevision: published.live.revision }, actor));
  assert.equal(published.announcement.state, 'published'); assert.equal(published.announcement.isLive, true);
  assert.equal(Date.parse(published.announcement.expiresAt) - Date.parse(published.announcement.publishedAt), 60000);
  f.setNow(Date.parse(published.announcement.expiresAt));
  f.beforeBatch(() => f.sqlite.prepare('UPDATE newsroom_memberships SET can_publish_announcements=0 WHERE email=?').run(adminEmail));
  const settings = { ...f.records('newsroom_settings')[0] };
  await rejects(f.call('/' + value.id + '/publish', 'POST', { revision: published.announcement.revision, liveRevision: published.live.revision }, actor), 'revision_conflict', 409);
  assert.deepEqual({ ...f.records('newsroom_settings')[0] }, settings);
  await rejects(f.call('/' + value.id + '/publish', 'POST', { revision: published.announcement.revision, liveRevision: published.live.revision }, actor), 'newsroom_announcement_publish_forbidden', 403);
});

test('expired records may be deleted without unpublishing and deleting an expired predecessor never hides its replacement', async t => {
  const f = fixture(); t.after(f.close);
  const first = await f.create(fields({ durationMinutes: 1 }), primary);
  const published = await json(await f.call('/' + first.id + '/publish', 'POST', { revision: 1, liveRevision: 1 }, primary));
  f.setNow(Date.parse(published.announcement.expiresAt));
  await rejects(f.call('/' + first.id + '/unpublish', 'POST', { revision: published.announcement.revision, liveRevision: published.live.revision }, primary), 'newsroom_announcement_not_live', 409);
  const expiredSettings = { ...f.records('newsroom_settings')[0] };
  await json(await f.call('/' + first.id, 'DELETE', { revision: published.announcement.revision }, primary));
  assert.deepEqual({ ...f.records('newsroom_settings')[0] }, expiredSettings);
  const predecessor = await f.create(fields({ durationMinutes: 1 }), primary);
  const oldLive = await json(await f.call('/' + predecessor.id + '/publish', 'POST', { revision: 1, liveRevision: published.live.revision }, primary));
  f.setNow(Date.parse(oldLive.announcement.expiresAt));
  const replacement = await f.create(fields({ announcementEn: 'Replacement banner' }), primary);
  const newLive = await json(await f.call('/' + replacement.id + '/publish', 'POST', { revision: 1, liveRevision: oldLive.live.revision }, primary));
  const savedReplacement = { ...f.records('newsroom_settings')[0] };
  await rejects(f.call('/' + predecessor.id + '/unpublish', 'POST', { revision: oldLive.announcement.revision, liveRevision: newLive.live.revision }, primary), 'newsroom_announcement_not_live', 409);
  await json(await f.call('/' + predecessor.id, 'DELETE', { revision: oldLive.announcement.revision }, primary));
  assert.deepEqual({ ...f.records('newsroom_settings')[0] }, savedReplacement);
  assert.equal((await f.read()).announcementEn, 'Replacement banner'); assert.equal((await f.read()).announcementEnabled, true);
});

test('expiry-dependent saves, submissions, republications and deletions recheck their time conditions atomically', async t => {
  for (const operation of ['save', 'submit', 'publish', 'delete']) {
    await t.test(operation, async t => {
      const f = fixture(); t.after(f.close);
      f.sqlite.prepare('UPDATE newsroom_memberships SET can_publish_announcements=1 WHERE email=?').run(adminEmail);
      const actor = identity(adminEmail, 'manager', true), value = await f.create(fields({ durationMinutes: 1 }), actor);
      const result = await json(await f.call('/' + value.id + '/publish', 'POST', { revision: 1, liveRevision: 1 }, actor));
      const deadline = Date.parse(result.announcement.expiresAt); f.setNow(deadline);
      const before = f.records('newsroom_notifications').length;
      f.beforeBatch(() => {
        f.sqlite.prepare('UPDATE newsroom_announcements SET expires_at=? WHERE id=?').run(deadline + 60000, value.id);
        f.sqlite.prepare('UPDATE newsroom_settings SET expires_at=? WHERE id=1').run(deadline + 60000);
      });
      const action = operation === 'save' ? f.call('/' + value.id, 'PUT', { ...fields(), revision: result.announcement.revision }, actor)
        : operation === 'delete' ? f.call('/' + value.id, 'DELETE', { revision: result.announcement.revision }, actor)
          : f.call('/' + value.id + '/' + operation, 'POST', { revision: result.announcement.revision, ...(operation === 'publish' ? { liveRevision: result.live.revision } : {}) }, actor);
      await rejects(action, 'revision_conflict', 409);
      assert.equal(f.records('newsroom_announcements')[0].revision, result.announcement.revision);
      assert.equal(f.records('newsroom_announcements')[0].deleted_at, null);
      assert.equal(f.records('newsroom_notifications').length, before);
      assert.equal(f.records('newsroom_settings')[0].revision, result.live.revision);
    });
  }
});

test('timed incomplete source drafts preserve their source and cannot replace the current banner', async t => {
  const f = fixture({ translate: async () => { throw Error('translation unavailable'); } }); t.after(f.close);
  const value = await f.create(sourceFields({ durationMinutes: 30 }), primary);
  assert.equal(value.sourceText, sourceFields().text); assert.equal(value.announcementEn, sourceFields().text);
  assert.equal(value.durationMinutes, 30); assert.equal(value.expiresAt, null); assert.equal(value.translationStatus, 'failed');
  await rejects(f.call('/' + value.id + '/publish', 'POST', { revision: 1, liveRevision: 1 }, primary), 'newsroom_announcement_translation_required', 400);
  assert.equal(f.records('newsroom_settings')[0].expires_at, null); assert.equal(f.records('newsroom_settings')[0].revision, 1);
});

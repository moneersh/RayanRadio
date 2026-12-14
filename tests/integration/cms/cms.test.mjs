import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } from 'jose';
import { createAccessAuthenticator, csrfToken, ADMIN_EMAIL } from '../../../server/cms/auth.mjs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { staffSeedSql } from '../../../scripts/cms/seed.mjs';
import { translateStaffText, TRANSLATION_MODEL } from '../../../server/cms/translate.mjs';
import { CmsStore } from '../../../server/cms/store.mjs';

const origin = 'https://admin.rayanfm.net';
const seed = JSON.parse(readFileSync(new URL('../../../deployment/cms/seed/staff.json', import.meta.url), 'utf8'));
const schema = readFileSync(new URL('../../../deployment/cms/migrations/0001_cms.sql', import.meta.url), 'utf8');
const optionalDetailsMigration = readFileSync(new URL('../../../deployment/cms/migrations/0002_optional_staff_details.sql', import.meta.url), 'utf8');
const socialLinksMigration = readFileSync(new URL('../../../deployment/cms/migrations/0007_staff_social_links.sql', import.meta.url), 'utf8');
const arabicSourceMigration = readFileSync(new URL('../../../deployment/cms/migrations/0008_staff_arabic_source.sql', import.meta.url), 'utf8');
const profileSlugMigration = readFileSync(new URL('../../../deployment/cms/migrations/0021_staff_profile_slugs.sql', import.meta.url), 'utf8');
const identity = { email: ADMIN_EMAIL, sub: 'manager-google-subject', token: 'test-only-session-token' };
const csrfSecret = 'cms-test-secret-with-more-than-32-characters';
const authEnv = { CMS_ACCESS_TEAM_DOMAIN: 'https://rayan-test.cloudflareaccess.com', CMS_ACCESS_AUD: 'cms-application-audience', CMS_ADMIN_EMAIL: ADMIN_EMAIL, CMS_CSRF_SECRET: csrfSecret };

// Match the documented D1 BLOB read format, including JSON arrays of bytes.
function d1(sqlite) {
  const normalize = row => row ? Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value instanceof Uint8Array ? Array.from(value) : value])) : null;
  const statement = (sql, values = []) => ({
    bind: (...args) => statement(sql, args.map(value => value instanceof ArrayBuffer ? new Uint8Array(value) : value)),
    async first() { return normalize(sqlite.prepare(sql).get(...values)); },
    async all() { return { success: true, results: sqlite.prepare(sql).all(...values).map(normalize) }; },
    async run() { const result = sqlite.prepare(sql).run(...values); return { success: true, results: [], meta: { changes: result.changes } }; },
  });
  return {
    prepare: sql => statement(sql),
    async batch(statements) {
      sqlite.exec('BEGIN');
      try { const results = []; for (const item of statements) results.push(await item.all()); sqlite.exec('COMMIT'); return results; }
      catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    },
  };
}

async function setup({ translationFails = false, translationText = 'Radio translation in English' } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(schema);
  sqlite.exec(optionalDetailsMigration);
  sqlite.exec(socialLinksMigration);
  sqlite.exec(arabicSourceMigration);
  sqlite.exec(profileSlugMigration);
  sqlite.exec(staffSeedSql());
  const translated = [];
  const env = { ...authEnv, CMS_DB: d1(sqlite), AI: { async run(model, input) {
    translated.push({ model, ...input });
    if (translationFails) throw new Error('provider unavailable');
    return { choices: [{ finish_reason: 'stop', message: { content: translationText } }] };
  } } };
  const worker = createCmsWorker({ authenticate: async () => identity, logger: { error() {} } });
  const token = await csrfToken(identity, env);
  const call = (path, { method = 'GET', data, headers = {}, body } = {}) => worker.fetch(new Request(origin + path, {
    method,
    headers: { ...(method === 'GET' ? {} : { Origin: origin, 'X-CSRF-Token': token }), ...(data ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: data ? JSON.stringify(data) : body,
  }), env);
  const current = () => sqlite.prepare('SELECT * FROM cms_staff WHERE id = ?').get(seed.members[0].id);
  const input = () => { const row = current(); return { nameEn: row.name_en, nameAr: row.name_ar, positionAr: row.position_ar, bioAr: row.bio_ar, image: row.image, sortOrder: row.sort_order, revision: row.revision }; };
  return { sqlite, env, worker, call, translated, current, input };
}

test('migration imports all five current profiles and exact portraits without overwriting later CMS edits', () => {
  const database = new DatabaseSync(':memory:');
  try {
    database.exec(schema);
    const sql = staffSeedSql();
    assert.ok(sql.split('\n').every(statement => Buffer.byteLength(statement) < 100000), 'Each seed statement must fit D1 limits');
    database.exec(sql);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM cms_staff').get().count, 5);
    for (const profile of seed.members) {
      const row = database.prepare('SELECT * FROM cms_staff WHERE id = ?').get(profile.id);
      assert.equal(row.name_en, profile.nameEn);
      assert.equal(row.name_ar, profile.nameAr);
      assert.equal(row.position_ar, profile.positionAr);
      assert.equal(row.bio_en, profile.bio.en);
      const stored = database.prepare('SELECT bytes FROM cms_media WHERE key = ?').get(row.image.slice('/media/'.length));
      assert.deepEqual(Buffer.from(stored.bytes), readFileSync(new URL(`../../../public/${profile.image}`, import.meta.url)));
    }
    database.prepare("UPDATE cms_staff SET name_en='Edited by manager',revision=revision+1 WHERE id=?").run(seed.members[0].id);
    database.exec(sql);
    assert.equal(database.prepare('SELECT name_en FROM cms_staff WHERE id=?').get(seed.members[0].id).name_en, 'Edited by manager');
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM cms_media').get().count, 5);
  } finally { database.close(); }
});

test('the optional-details migration preserves existing profiles, metadata, media and audit without recording duplicate edits', () => {
  const database = new DatabaseSync(':memory:');
  try {
    database.exec(schema);
    database.exec(staffSeedSql());
    database.prepare("UPDATE cms_staff SET name_en='Edited by manager',revision=revision+1,updated_by=? WHERE id=?").run(ADMIN_EMAIL, seed.members[0].id);
    database.prepare('UPDATE cms_staff SET active=0,revision=revision+1,updated_by=? WHERE id=?').run(ADMIN_EMAIL, seed.members[1].id);
    database.prepare('INSERT INTO cms_rate_limits(actor,bucket,window_start,count) VALUES(?,?,?,?)').run(ADMIN_EMAIL, 'minute', 60000, 7);
    const rows = table => database.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();
    const tables = ['cms_staff', 'cms_settings', 'cms_media', 'cms_audit', 'cms_rate_limits'];
    const previous = Object.fromEntries(tables.map(table => [table, rows(table)]));

    database.exec('BEGIN');
    database.exec(optionalDetailsMigration);
    database.exec('COMMIT');
    for (const table of tables) assert.deepEqual(rows(table), previous[table], `${table} rows must survive unchanged`);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE name='cms_staff_required_details'").get().count, 0);
    assert.ok(database.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='cms_staff_public_order'").get());
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='trigger' AND name IN ('cms_staff_capacity','cms_staff_created','cms_staff_changed')").get().count, 3);

    database.prepare('INSERT INTO cms_staff(id,name_en,name_ar,position_en,position_ar,updated_by) VALUES(?,?,?,?,?,?)')
      .run('title-only', 'New Presenter', 'مقدم جديد', 'Presenter', 'مقدم برامج', ADMIN_EMAIL);
    const added = database.prepare("SELECT * FROM cms_staff WHERE id='title-only'").get();
    assert.equal(added.bio_en, '');
    assert.equal(added.bio_ar, '');
    assert.equal(added.image, '');
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM cms_audit').get().count, previous.cms_audit.length + 1);
    database.prepare("UPDATE cms_staff SET active=0,revision=revision+1 WHERE id='title-only'").run();
    assert.equal(database.prepare("SELECT action FROM cms_audit WHERE staff_id='title-only' ORDER BY rowid DESC LIMIT 1").get().action, 'archive');
    assert.throws(() => database.prepare("UPDATE cms_staff SET bio_en=? WHERE id='title-only'").run('x'.repeat(601)), /CHECK constraint/);
  } finally { database.close(); }
});

test('the social-links migration preserves profiles and history while adding blank optional links', () => {
  const database = new DatabaseSync(':memory:');
  try {
    database.exec(schema);
    database.exec(optionalDetailsMigration);
    database.exec(staffSeedSql());
    database.prepare("UPDATE cms_staff SET name_en='Manager edited name',revision=revision+1,updated_by=? WHERE id=?").run(ADMIN_EMAIL, seed.members[0].id);
    database.prepare('UPDATE cms_staff SET active=0,revision=revision+1 WHERE id=?').run(seed.members[1].id);
    const rows = table => database.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();
    const tables = ['cms_staff', 'cms_settings', 'cms_media', 'cms_audit', 'cms_rate_limits'];
    const previous = Object.fromEntries(tables.map(table => [table, rows(table)]));
    database.exec(socialLinksMigration);
    for (const table of tables.filter(name => name !== 'cms_staff')) assert.deepEqual(rows(table), previous[table], `${table} must remain unchanged`);
    const profiles = rows('cms_staff');
    assert.deepEqual(profiles.map(({ social_links_json: _links, ...profile }) => profile), previous.cms_staff.map(profile => ({ ...profile })));
    assert.ok(profiles.every(profile => profile.social_links_json === '{}'));
    assert.throws(() => database.prepare('UPDATE cms_staff SET social_links_json=? WHERE id=?').run('[]', seed.members[0].id), /CHECK constraint/);
    assert.throws(() => database.prepare('UPDATE cms_staff SET social_links_json=? WHERE id=?').run('invalid json', seed.members[0].id), /CHECK constraint/);
  } finally { database.close(); }
});

test('public profile timestamps come from saved rows and a name edit keeps the employee identity stable', async () => {
  const context = await setup();
  try {
    const id = context.current().id;
    const created = Date.parse('2026-01-01T12:00:00Z'), modified = Date.parse('2026-02-01T12:00:00Z');
    context.sqlite.prepare('UPDATE cms_staff SET created_at=?,updated_at=? WHERE id=?').run(created, modified, id);
    const before = (await (await context.call('/api/staff')).json()).members.find(member => member.id === id);
    assert.equal(before.createdAt, new Date(created).toISOString());
    assert.equal(before.updatedAt, new Date(modified).toISOString());
    assert.equal(Object.hasOwn(before, 'updated_by'), false);
    const response = await context.call(`/api/admin/staff/${id}`, { method: 'PUT', data: { ...context.input(), nameEn: 'Updated employee name' } });
    assert.equal(response.status, 200);
    const { member } = await response.json();
    assert.equal(member.id, id);
    assert.equal(member.profileSlug, 'updated_employee_name');
    assert.ok(member.profileAliases.includes(before.profileSlug));
    assert.equal(member.createdAt, before.createdAt);
    assert.ok(Date.parse(member.updatedAt) > modified);
    const published = (await (await context.call('/api/staff')).json()).members.find(member => member.id === id);
    assert.equal(published.updatedAt, member.updatedAt);
    assert.equal(published.nameEn, 'Updated employee name');
  } finally { context.sqlite.close(); }
});

test('name URLs remain unique across concurrent creation, renames, and archived profile aliases', async () => {
  const context = await setup();
  try {
    const store = new CmsStore(context.env.CMS_DB);
    const input = { nameEn: 'Shared Presenter', nameAr: 'مقدم جديد', positionAr: 'مقدم', positionEn: 'Presenter', bioAr: '', bioEn: '', image: '', sortOrder: 10 };
    const created = await Promise.all([store.create(input, ADMIN_EMAIL), store.create(input, ADMIN_EMAIL)]);
    assert.equal(new Set(created.map(member => member.profileSlug)).size, 2);
    const first = created.find(member => member.profileSlug === 'shared_presenter');
    assert.ok(first);
    const renamed = await store.update(first.id, { ...input, nameEn: 'Renamed Presenter', revision: first.revision }, ADMIN_EMAIL);
    assert.equal(renamed.profileSlug, 'renamed_presenter');
    assert.deepEqual(renamed.profileAliases, ['shared_presenter']);
    const next = await store.create(input, ADMIN_EMAIL);
    assert.notEqual(next.profileSlug, 'shared_presenter', 'An old name URL must keep identifying the original employee');
    await store.archive(renamed.id, renamed.revision, ADMIN_EMAIL);
    const replacement = await store.create({ ...input, nameEn: 'Renamed Presenter' }, ADMIN_EMAIL);
    assert.notEqual(replacement.profileSlug, 'renamed_presenter', 'An archived public URL must never identify a different employee');
    const data = await store.publicData(origin);
    assert.equal(data.members.some(member => member.id === first.id), false);
    assert.equal(new Set(data.members.map(member => member.profileSlug)).size, data.members.length);
    assert.ok(data.members.every(member => !/^\d+$/.test(member.profileSlug)));
  } finally { context.sqlite.close(); }
});

test('archiving a legacy employee reserves its derived name and leaves other canonical names stable', async () => {
  const context = await setup();
  try {
    const store = new CmsStore(context.env.CMS_DB);
    const before = await store.list(), original = before[0];
    await store.archive(original.id, original.revision, ADMIN_EMAIL);
    const archived = context.sqlite.prepare('SELECT extras_json FROM cms_staff WHERE id=?').get(original.id);
    assert.equal(JSON.parse(archived.extras_json).profileSlug, original.profileSlug);
    const remaining = await store.list();
    for (const employee of remaining) assert.equal(employee.profileSlug, before.find(item => item.id === employee.id).profileSlug);
    const replacement = await store.create({ nameEn: original.nameEn, nameAr: original.nameAr, positionAr: 'مقدم', positionEn: 'Presenter', bioAr: '', bioEn: '', image: '', sortOrder: 10 }, ADMIN_EMAIL);
    assert.notEqual(replacement.profileSlug, original.profileSlug);
    assert.equal((await store.list()).some(item => item.id === original.id), false);
  } finally { context.sqlite.close(); }
});

test('optional social profiles and a YouTube episode round-trip through staff creation and the public feed', async () => {
  const context = await setup();
  try {
    const socialLinks = {
      facebook: 'https://www.facebook.com/rama.present',
      instagram: 'https://www.instagram.com/rama.present/',
      linkedin: 'https://www.linkedin.com/in/rama-present/',
      github: 'https://github.com/ramapresent',
      youtube: 'https://youtu.be/AbCdEfGhI_1',
    };
    const response = await context.call('/api/admin/staff', { method: 'POST', data: {
      nameEn: 'New Presenter', nameAr: 'مقدم جديد', positionAr: 'مقدم برامج', socialLinks,
    } });
    assert.equal(response.status, 201);
    const { member } = await response.json();
    assert.deepEqual(member.socialLinks, socialLinks);
    const publicMember = (await (await context.call('/api/staff')).json()).members.find(item => item.id === member.id);
    const adminMember = (await (await context.call('/api/admin/staff')).json()).members.find(item => item.id === member.id);
    assert.deepEqual(publicMember.socialLinks, socialLinks);
    assert.deepEqual(adminMember.socialLinks, socialLinks);
    assert.deepEqual(member.bio, { en: '', ar: '' });
    assert.equal(member.image, '');
    assert.equal(context.translated.length, 1);
    for (const link of Object.values(socialLinks)) assert.ok(context.translated.every(input => !JSON.stringify(input).includes(link)), 'Links must never enter translation requests');
  } finally { context.sqlite.close(); }
});

test('social-only updates preserve older-client links, accept future episode playlists, and explicitly clear blanks without translation', async () => {
  const context = await setup({ translationFails: true });
  try {
    const url = `/api/admin/staff/${seed.members[0].id}`;
    const first = await context.call(url, { method: 'PUT', data: { ...context.input(), socialLinks: {
      facebook: ' https://www.facebook.com/rama.present ', youtube: 'https://www.youtube.com/watch?v=AbCdEfGhI_1',
    } } });
    assert.equal(first.status, 200);
    const initial = (await first.json()).member;
    assert.deepEqual(initial.socialLinks, { facebook: 'https://www.facebook.com/rama.present', instagram: '', linkedin: '', github: '', youtube: 'https://www.youtube.com/watch?v=AbCdEfGhI_1' });
    const legacy = await context.call(url, { method: 'PUT', data: { ...context.input(), nameEn: 'Updated Presenter' } });
    assert.equal(legacy.status, 200);
    assert.deepEqual((await legacy.json()).member.socialLinks, initial.socialLinks);
    const playlist = await context.call(url, { method: 'PUT', data: { ...context.input(), socialLinks: { youtube: 'https://www.youtube.com/playlist?list=PL_RayanPresenterEpisodes' } } });
    assert.equal(playlist.status, 200);
    assert.deepEqual((await playlist.json()).member.socialLinks, { facebook: '', instagram: '', linkedin: '', github: '', youtube: 'https://www.youtube.com/playlist?list=PL_RayanPresenterEpisodes' });
    const cleared = await context.call(url, { method: 'PUT', data: { ...context.input(), socialLinks: { youtube: '  ' } } });
    assert.equal(cleared.status, 200);
    const blank = { facebook: '', instagram: '', linkedin: '', github: '', youtube: '' };
    assert.deepEqual((await cleared.json()).member.socialLinks, blank);
    const publicMember = (await (await context.call('/api/staff')).json()).members.find(item => item.id === initial.id);
    assert.deepEqual(publicMember.socialLinks, blank);
    assert.equal(context.translated.length, 0);
    assert.equal((await context.call(url, { method: 'PUT', data: { ...context.input(), revision: initial.revision, socialLinks: {} } })).status, 409);
  } finally { context.sqlite.close(); }
});

test('social URLs reject unsafe schemes, credentials, wrong providers and redirect endpoints before saving or translation', async () => {
  const context = await setup();
  try {
    const url = `/api/admin/staff/${seed.members[0].id}`;
    const before = context.current();
    for (const socialLinks of [
      null, [], 'https://facebook.com/rama', { unknown: 'https://example.com' },
      { facebook: null }, { facebook: 12 }, { facebook: 'javascript:alert(1)' },
      { facebook: 'http://facebook.com/rama' }, { facebook: 'https://facebook.com.evil.example/rama' },
      { facebook: 'https://person:secret@facebook.com/rama' }, { facebook: 'https://facebook.com:8443/rama' },
      { facebook: 'https://facebook.com/l.php?u=https://evil.example' },
      { facebook: 'https://face\nbook.com/rama' }, { facebook: 'https://facebook.com\\@evil.example/rama' },
      { instagram: 'https://www.facebook.com/rama' }, { linkedin: 'https://linkedin.com/login' },
      { github: 'https://github.com/login' }, { youtube: 'https://youtube.com/redirect?q=https://evil.example' },
      { youtube: 'https://youtu.be/not-a-video-id' }, { youtube: 'https://www.youtube.com/watch?v=invalid' },
      { github: `https://github.com/${'a'.repeat(2050)}` },
    ]) {
      const response = await context.call(url, { method: 'PUT', data: { ...context.input(), socialLinks } });
      assert.equal(response.status, 400, `Invalid social links must be rejected: ${JSON.stringify(socialLinks)}`);
      assert.equal((await response.json()).error, 'social_links_invalid');
      assert.deepEqual(context.current(), before);
    }
    assert.equal(context.translated.length, 0);
  } finally { context.sqlite.close(); }
});

test('real Access signatures, audience, lifetime and the exact manager identity are required', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...await exportJWK(publicKey), kid: 'cms-test-key', alg: 'RS256', use: 'sig' };
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: authEnv.CMS_ACCESS_TEAM_DOMAIN, aud: authEnv.CMS_ACCESS_AUD, sub: 'google-subject', email: ADMIN_EMAIL, type: 'app', iat: now, exp: now + 3600 };
  const authenticate = createAccessAuthenticator({ resolveKeys: createLocalJWKSet({ keys: [jwk] }) });
  const request = async change => new Request(origin + '/api/admin/session', { headers: { 'Cf-Access-Jwt-Assertion': await new SignJWT({ ...claims, ...change }).setProtectedHeader({ alg: 'RS256', kid: jwk.kid }).sign(privateKey) } });
  assert.equal((await authenticate(await request({}), authEnv)).email, ADMIN_EMAIL);
  for (const change of [{ email: 'other@gmail.com' }, { aud: 'another-app' }, { iss: 'https://untrusted.cloudflareaccess.com' }, { exp: now - 60 }, { iat: now + 600 }, { type: 'service-token' }]) {
    await assert.rejects(() => request(change).then(value => authenticate(value, authEnv)));
  }
  const forged = await request({});
  const parts = forged.headers.get('Cf-Access-Jwt-Assertion').split('.');
  parts[1] = Buffer.from(JSON.stringify({ ...claims, sub: 'forged' })).toString('base64url');
  await assert.rejects(() => authenticate(new Request(forged, { headers: { 'Cf-Access-Jwt-Assertion': parts.join('.') } }), authEnv));
  await assert.rejects(() => authenticate(new Request(origin, { headers: { 'Cf-Access-Authenticated-User-Email': ADMIN_EMAIL } }), authEnv));
  await assert.rejects(() => authenticate(new Request(origin), { ...authEnv, CMS_ACCESS_AUD: '' }));
});

test('public staff and binary images are readable, while every admin request fails closed without a signed identity', async () => {
  const context = await setup();
  try {
    const worker = createCmsWorker({ logger: { error() {} } });
    const feed = await worker.fetch(new Request(origin + '/api/staff', { headers: { Origin: 'https://rayanfm.net' } }), context.env);
    assert.equal(feed.status, 200);
    assert.equal(feed.headers.get('Access-Control-Allow-Origin'), 'https://rayanfm.net');
    const profiles = await feed.json();
    assert.equal(profiles.members.length, 5);
    assert.ok(profiles.members.every(profile => profile.image.startsWith(origin + '/media/')));
    const photo = await worker.fetch(new Request(profiles.members[0].image), context.env);
    assert.equal(photo.status, 200);
    assert.deepEqual(Buffer.from(await photo.arrayBuffer()), readFileSync(new URL(`../../../public/${seed.members[0].image}`, import.meta.url)));
    for (const route of ['/api/admin/session', '/api/admin/staff', '/api/admin/login', '/api/admin/analytics/website', '/api/admin/analytics/radio']) {
      assert.equal((await worker.fetch(new Request(origin + route), context.env)).status, 401);
    }
    assert.equal((await worker.fetch(new Request(origin + '/api/staff', { method: 'POST' }), context.env)).status, 405);
    assert.equal((await worker.fetch(new Request(origin + '/api/staff', { headers: { Origin: 'https://other.example' } }), context.env)).status, 403);
  } finally { context.sqlite.close(); }
});

test('Arabic edits translate only title and biography to English; both provided names stay unchanged and updates are conflict-safe', async () => {
  const context = await setup();
  try {
    const input = { ...context.input(), nameEn: 'Rama A. Kareem', nameAr: 'راما عبد الكريم', positionAr: 'محرر إذاعي', bioAr: 'ينتج برامج تراثية ومجتمعية.' };
    const saved = await context.call(`/api/admin/staff/${seed.members[0].id}`, { method: 'PUT', data: input });
    assert.equal(saved.status, 200);
    const { member } = await saved.json();
    assert.equal(member.nameEn, input.nameEn);
    assert.equal(member.nameAr, input.nameAr);
    assert.equal(member.positionAr, input.positionAr);
    assert.equal(member.bio.ar, input.bioAr);
    assert.equal(member.positionEn, 'Radio translation in English');
    assert.equal(member.bio.en, 'Radio translation in English');
    assert.deepEqual(context.translated.map(value => JSON.parse(value.messages[1].content).text).sort(), [input.positionAr, input.bioAr].sort());
    assert.ok(context.translated.every(value => value.model === TRANSLATION_MODEL && value.max_completion_tokens === 4096 && value.chat_template_kwargs.enable_thinking === false));
    assert.ok(context.translated.every(value => !JSON.stringify(value).includes(input.nameEn) && !JSON.stringify(value).includes(input.nameAr)));
    assert.equal((await context.call(`/api/admin/staff/${member.id}`, { method: 'PUT', data: input })).status, 409);
    const before = context.translated.length;
    assert.equal((await context.call(`/api/admin/staff/${member.id}`, { method: 'PUT', data: { ...context.input(), nameAr: 'راما كريم' } })).status, 200);
    assert.equal(context.translated.length, before, 'Names must never be sent for translation');
  } finally { context.sqlite.close(); }
});

test('long Arabic source retains capacity and expanded English translations persist in the public feed', async () => {
  const context = await setup({ translationText: 'A'.repeat(2000) });
  try {
    const socialLinks = Object.fromEntries(Object.entries({ facebook: 'https://facebook.com/rayan', instagram: 'https://instagram.com/rayan', linkedin: 'https://linkedin.com/in/rayan', github: 'https://github.com/rayan', youtube: 'https://youtu.be/abcdefghijk' }).map(([platform, base]) => [platform, `${base}?ref=${'x'.repeat(2000)}`]));
    const input = { ...context.input(), positionAr: 'ع'.repeat(640), bioAr: 'ب'.repeat(2400), socialLinks };
    assert.ok(Buffer.byteLength(JSON.stringify(input)) > 16384, 'A full Arabic profile and valid links need the enlarged request bound');
    const result = await context.call(`/api/admin/staff/${context.current().id}`, { method: 'PUT', data: input });
    assert.equal(result.status, 200);
    const { member } = await result.json();
    assert.equal(member.positionEn.length, 2000);
    assert.equal(member.bio.en.length, 2000);
    const published = (await (await context.call('/api/staff')).json()).members.find(item => item.id === member.id);
    assert.equal(published.bio.en, member.bio.en);
    const calls = context.translated.length;
    const saved = context.current();
    for (const invalid of [{ positionAr: 'English only' }, { bioAr: 'English only' }, { positionAr: 'ع'.repeat(641) }, { bioAr: 'ب'.repeat(2401) }, { bioEn: 'Override' }]) {
      const rejected = await context.call(`/api/admin/staff/${member.id}`, { method: 'PUT', data: { ...context.input(), ...invalid } });
      assert.equal(rejected.status, 400);
      assert.deepEqual(context.current(), saved);
    }
    assert.equal(context.translated.length, calls);
  } finally { context.sqlite.close(); }
});

test('translation failure preserves the saved profile and CSRF or generated English overrides cannot write', async () => {
  const context = await setup({ translationFails: true });
  try {
    const before = context.current();
    const data = { ...context.input(), positionAr: 'عنوان جديد' };
    assert.equal((await context.call(`/api/admin/staff/${before.id}`, { method: 'PUT', data })).status, 503);
    assert.deepEqual(context.current(), before);
    const calls = context.translated.length;
    assert.equal((await context.call(`/api/admin/staff/${before.id}`, { method: 'PUT', data, headers: { Origin: 'https://evil.example' } })).status, 403);
    assert.equal((await context.call(`/api/admin/staff/${before.id}`, { method: 'PUT', data, headers: { 'X-CSRF-Token': 'wrong' } })).status, 403);
    assert.equal((await context.call(`/api/admin/staff/${before.id}`, { method: 'PUT', data: { ...data, positionEn: 'Override' } })).status, 400);
    assert.equal(context.translated.length, calls);
  } finally { context.sqlite.close(); }
});

test('a new profile needs names and a job title but can omit biography and portrait', async () => {
  const context = await setup();
  try {
    const input = { nameEn: 'New Presenter', nameAr: 'مقدم جديد', positionAr: 'مقدم برامج' };
    const response = await context.call('/api/admin/staff', { method: 'POST', data: input });
    assert.equal(response.status, 201);
    const { member } = await response.json();
    assert.equal(member.nameEn, input.nameEn);
    assert.equal(member.nameAr, input.nameAr);
    assert.equal(member.positionAr, input.positionAr);
    assert.equal(member.positionEn, 'Radio translation in English');
    assert.deepEqual(member.bio, { en: '', ar: '' });
    assert.equal(member.image, '');
    assert.equal(context.translated.length, 1);
    assert.equal(JSON.parse(context.translated[0].messages[1].content).text, 'مقدم برامج');
    const publicMember = (await (await context.call('/api/staff')).json()).members.find(item => item.id === member.id);
    assert.deepEqual(publicMember.bio, { en: '', ar: '' });
    assert.equal(publicMember.image, '');

    for (const field of ['nameEn', 'nameAr', 'positionAr']) {
      const data = { ...input, [field]: '' };
      assert.equal((await context.call('/api/admin/staff', { method: 'POST', data })).status, 400, `${field} stays required`);
    }
    assert.equal(context.translated.length, 1, 'Invalid required fields must not invoke translation');
  } finally { context.sqlite.close(); }
});

test('optional details can be cleared without translation or invented biography and portrait', async () => {
  const context = await setup({ translationFails: true });
  try {
    const initial = context.current();
    const data = { ...context.input(), bioAr: '  \n ', image: '  ' };
    const cleared = await context.call(`/api/admin/staff/${initial.id}`, { method: 'PUT', data });
    assert.equal(cleared.status, 200);
    const { member } = await cleared.json();
    assert.deepEqual(member.bio, { en: '', ar: '' });
    assert.equal(member.image, '');
    assert.equal(member.positionAr, initial.position_ar);
    assert.equal(context.translated.length, 0, 'Clearing optional fields must not call the model');

    const renamed = await context.call(`/api/admin/staff/${member.id}`, { method: 'PUT', data: {
      nameEn: 'Updated Presenter', nameAr: 'مقدم محدّث', positionAr: member.positionAr, revision: member.revision,
    } });
    assert.equal(renamed.status, 200);
    const updated = (await renamed.json()).member;
    assert.deepEqual(updated.bio, { en: '', ar: '' });
    assert.equal(updated.image, '');
    assert.equal(context.translated.length, 0);
    assert.equal((await context.call(`/api/admin/staff/${member.id}`, { method: 'PUT', data })).status, 409);
  } finally { context.sqlite.close(); }
});

test('deleting a profile requires authentication, same-origin CSRF and its current revision, and removes it from public staff', async () => {
  const context = await setup();
  try {
    const row = context.current();
    const path = `/api/admin/staff/${row.id}`;
    const body = { revision: row.revision };
    const unauthenticated = createCmsWorker({ logger: { error() {} } });
    const anonymous = await unauthenticated.fetch(new Request(origin + path, { method: 'DELETE', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body) }), context.env);
    assert.equal(anonymous.status, 401);
    assert.equal((await context.call(path, { method: 'DELETE', data: body, headers: { Origin: 'https://evil.example' } })).status, 403);
    assert.equal((await context.call(path, { method: 'DELETE', data: body, headers: { 'X-CSRF-Token': 'wrong' } })).status, 403);
    assert.equal((await context.call(path, { method: 'DELETE', data: { revision: row.revision + 1 } })).status, 409);
    assert.equal(context.current().active, 1);
    assert.equal((await context.call(path, { method: 'DELETE', data: body })).status, 200);
    assert.equal(context.current().active, 0);
    assert.equal(context.current().revision, row.revision + 1);
    const published = await (await context.call('/api/staff')).json();
    assert.equal(published.members.some(item => item.id === row.id), false);
    assert.equal(published.metadata.totalMembers, seed.members.length - 1);
    assert.ok(published.departments.every(department => !department.memberIds.includes(row.id)));
    assert.equal((await (await context.call('/api/admin/staff')).json()).members.some(item => item.id === row.id), false);
    assert.equal(context.sqlite.prepare('SELECT action,actor FROM cms_audit WHERE staff_id=? ORDER BY rowid DESC LIMIT 1').get(row.id).action, 'archive');
    assert.equal(context.sqlite.prepare('SELECT action,actor FROM cms_audit WHERE staff_id=? ORDER BY rowid DESC LIMIT 1').get(row.id).actor, ADMIN_EMAIL);
    assert.equal(context.translated.length, 0);
  } finally { context.sqlite.close(); }
});

test('photo uploads validate content, store durable immutable bytes, and reject active SVG content', async () => {
  const context = await setup();
  try {
    const bytes = readFileSync(new URL('../../../public/images/staff/rama1.webp', import.meta.url));
    const body = new FormData();
    body.set('file', new File([bytes], 'photo.webp', { type: 'image/webp' }));
    const upload = await context.call('/api/admin/media', { method: 'POST', body });
    assert.equal(upload.status, 201);
    const { image } = await upload.json();
    const response = await context.call(image);
    assert.equal(response.headers.get('Content-Type'), 'image/webp');
    assert.match(response.headers.get('Cache-Control'), /immutable/);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
    const invalid = new FormData();
    invalid.set('file', new File(['<svg onload="alert(1)"></svg>'], 'photo.png', { type: 'image/png' }));
    assert.equal((await context.call('/api/admin/media', { method: 'POST', body: invalid })).status, 400);
  } finally { context.sqlite.close(); }
});

test('incomplete, refused, malformed or non-English model responses cannot become published translations', async () => {
  for (const response of [
    { choices: [{ finish_reason: 'length', message: { content: 'An incomplete translation' } }] },
    { choices: [{ finish_reason: 'stop', message: { content: 'English text', refusal: 'refused' } }] },
    { choices: [{ finish_reason: 'stop', message: { content: 'نص عربي فقط' } }] },
    { choices: [{ finish_reason: 'stop', message: { content: 'Presenter <script>' } }] },
    { choices: [{ finish_reason: 'stop', message: { content: 'a'.repeat(641) } }] },
    { choices: [] },
  ]) {
    await assert.rejects(() => translateStaffText({ run: async () => response }, 'مقدم برامج', 640), { code: 'translation_unavailable' });
  }
  await assert.rejects(() => translateStaffText(null, 'مقدم برامج', 640), { code: 'translation_not_configured' });
});

test('biography API keeps meaningful Markdown indentation and translates formatting without changing names or titles', async () => {
  const context = await setup();
  try {
    const before = context.current();
    const bioAr = '    const title = "نص عربي";\n\n## الخبرة\n\n**إعداد البرامج** وكتابة المحتوى.';
    let calls = 0;
    context.env.AI = { async run(_model, input) {
      calls++;
      const { text } = JSON.parse(input.messages[1].content);
      assert.equal(text.includes('const title'), false);
      return { choices: [{ finish_reason: 'stop', message: { content: text.split(/(⟦FMT:[^⟧]*⟧)/u)
        .map(part => part.startsWith('⟦FMT:') ? part : part.replace(/\p{Script=Arabic}+/gu, 'Radio')).join('') } }] };
    } };
    const result = await context.call(`/api/admin/staff/${before.id}`, { method: 'PUT', data: { ...context.input(), bioAr } });
    assert.equal(result.status, 200);
    const member = (await result.json()).member;
    assert.equal(member.bio.ar, bioAr);
    assert.ok(member.bio.en.startsWith('    const title = "نص عربي";'));
    assert.ok(member.bio.en.includes('## Radio'));
    assert.ok(member.bio.en.includes('**Radio Radio**'));
    assert.equal(member.nameAr, before.name_ar); assert.equal(member.nameEn, before.name_en);
    assert.equal(member.positionEn, before.position_en);
    assert.equal(calls, 1);
    const oversized = await context.call(`/api/admin/staff/${before.id}`, { method: 'PUT', data: { ...context.input(), bioAr: '    ' + 'ن'.repeat(2400) } });
    assert.equal(oversized.status, 400, 'Raw Markdown length includes meaningful indentation');
    assert.equal(calls, 1);
  } finally { context.sqlite.close(); }
});

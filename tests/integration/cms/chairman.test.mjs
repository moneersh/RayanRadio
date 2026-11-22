import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { CmsStore } from '../../../server/cms/store.mjs';
import { csrfToken, ADMIN_EMAIL } from '../../../server/cms/auth.mjs';
import { translateChairmanText, CHAIRMAN_MESSAGE_LIMIT } from '../../../server/cms/chairman.mjs';

const origin = 'https://admin.rayanfm.net';
const path = '/api/admin/chairman-message';
const publicPath = '/api/public/chairman-message';
const identity = { email: ADMIN_EMAIL, sub: 'chairman-editor', token: 'test-session' };
const migration = readFileSync(new URL('../../../deployment/cms/migrations/0004_chairman_message.sql', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../../../deployment/cms/migrations/0001_cms.sql', import.meta.url), 'utf8');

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

async function setup() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(schema);
  sqlite.exec(migration);
  let now = Date.UTC(2026, 10, 22, 15);
  const calls = [];
  const env = {
    CMS_DB: d1(sqlite), CMS_ACCESS_TEAM_DOMAIN: 'https://rayan-test.cloudflareaccess.com', CMS_ACCESS_AUD: 'cms',
    CMS_ADMIN_EMAIL: ADMIN_EMAIL, CMS_CSRF_SECRET: 'chairman-test-csrf-secret-at-least-32-characters',
    AI: { async run(model, input) {
      calls.push({ model, input });
      return { choices: [{ finish_reason: 'stop', message: { content: 'Our radio station serves the community.\n\nWith sincere regards' } }] };
    } },
  };
  const store = new CmsStore(env.CMS_DB, { now: () => now });
  const worker = createCmsWorker({ authenticate: async () => identity, storeFactory: () => store, logger: { error() {} } });
  const token = await csrfToken(identity, env);
  const call = (route, { method = 'GET', data, body, headers = {} } = {}) => worker.fetch(new Request(origin + route, {
    method, headers: {
      ...(method === 'GET' || method === 'OPTIONS' ? {} : { Origin: origin, 'X-CSRF-Token': token }),
      ...(data ? { 'Content-Type': 'application/json' } : {}), ...headers,
    }, body: data ? JSON.stringify(data) : body,
  }), env);
  const draft = async () => (await (await call(path)).json()).message;
  const input = async overrides => {
    const { name_ar, name_en, message_ar, message_en, photo_url, revision } = await draft();
    return { name_ar, name_en, message_ar, message_en, photo_url, revision, ...overrides };
  };
  const save = async overrides => call(path, { method: 'PUT', data: await input(overrides) });
  const publish = async () => call(path + '/publish', { method: 'POST', data: { revision: (await draft()).revision } });
  const portrait = async () => {
    const body = new FormData();
    // Only the existing signed upload endpoint can mint a durable photo reference.
    body.set('file', new File([readFileSync(new URL('../../../public/images/staff/rama1.webp', import.meta.url))], 'portrait.webp', { type: 'image/webp' }));
    const response = await call('/api/admin/media', { method: 'POST', body });
    assert.equal(response.status, 201);
    return (await response.json()).image;
  };
  return { sqlite, env, worker, store, call, draft, input, save, publish, portrait, calls, advance: () => { now += 86400000; } };
}

test('chairman migration preserves employee tables and seeds the exact bilingual Contact copy as an unpublished draft', async () => {
  const context = await setup();
  try {
    const message = await context.draft();
    assert.equal(message.name_ar, 'طارق أبو صالح');
    assert.equal(message.name_en, 'Tarek Abu Saleh');
    for (const locale of ['ar', 'en']) {
      const source = JSON.parse(readFileSync(new URL(`../../../src/i18n/${locale}.json`, import.meta.url), 'utf8')).contact;
      const expected = ['presidentMessage', 'presidentMessage2', 'presidentMessage3', 'presidentClosing'].map(key => source[key]).join('\n\n');
      assert.equal(message[`message_${locale}`], expected);
    }
    assert.equal(message.status, 'draft');
    assert.equal(message.photo_url, '');
    assert.equal(message.published_at, null);
    assert.equal(message.published_revision, null);
    assert.deepEqual(await (await context.call(publicPath)).json(), { message: null });
    assert.equal(context.sqlite.prepare('SELECT COUNT(*) AS count FROM cms_staff').get().count, 0);
    assert.equal(context.sqlite.prepare('SELECT COUNT(*) AS count FROM cms_audit').get().count, 0);
  } finally { context.sqlite.close(); }
});

test('applying the chairman migration leaves existing employee records, photos, audit and settings byte-for-byte intact', () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(schema);
    sqlite.prepare('INSERT INTO cms_staff(id,name_en,name_ar,position_en,position_ar,bio_en,bio_ar,image,updated_by) VALUES(?,?,?,?,?,?,?,?,?)')
      .run('existing-presenter', 'Existing Presenter', 'مقدم برامج', 'Presenter', 'مقدم', 'Existing biography', 'السيرة الحالية', '/media/existing.webp', ADMIN_EMAIL);
    sqlite.prepare('INSERT INTO cms_media(key,content_type,bytes,created_at,created_by) VALUES(?,?,?,?,?)')
      .run('existing.webp', 'image/webp', new Uint8Array([1, 2, 3]), 1000, ADMIN_EMAIL);
    sqlite.prepare('INSERT INTO cms_settings(key,value) VALUES(?,?)').run('teamInfo', '{"title":"Existing team"}');
    sqlite.prepare('INSERT INTO cms_rate_limits(actor,bucket,window_start,count) VALUES(?,?,?,?)').run(ADMIN_EMAIL, 'minute', 60000, 4);
    const tables = ['cms_staff', 'cms_media', 'cms_settings', 'cms_audit', 'cms_rate_limits'];
    const snapshot = () => Object.fromEntries(tables.map(table => [table, sqlite.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()]));
    const initial = snapshot();
    sqlite.exec(migration);
    assert.deepEqual(snapshot(), initial);
  } finally { sqlite.close(); }
});

test('first publication requires an uploaded photo and records a public approved snapshot with an automatic publication date', async () => {
  const context = await setup();
  try {
    assert.equal((await context.publish()).status, 400);
    assert.equal((await context.save({ photo_url: 'https://other.example/person.png' })).status, 400);
    assert.equal((await context.save({ photo_url: '/media/missing.webp' })).status, 400);
    const photo = await context.portrait();
    assert.equal((await context.save({ photo_url: photo })).status, 200);
    assert.deepEqual(await (await context.call(publicPath)).json(), { message: null });
    const response = await context.publish();
    assert.equal(response.status, 200);
    const { message } = await response.json();
    assert.equal(message.status, 'published');
    assert.equal(message.published_at, '2026-11-22T15:00:00.000Z');
    assert.equal(message.published_revision, message.revision);
    const publicResponse = await context.call(publicPath, { headers: { Origin: 'https://rayanfm.net' } });
    assert.equal(publicResponse.headers.get('Access-Control-Allow-Origin'), 'https://rayanfm.net');
    const snapshot = (await publicResponse.json()).message;
    assert.equal(snapshot.photo_url, origin + photo);
    assert.equal(snapshot.message_ar, message.message_ar);
    assert.equal(snapshot.message_en, message.message_en);
    assert.equal(snapshot.status, 'published');
    for (const internal of ['revision', 'published_revision', 'translation_status', 'updated_by']) assert.equal(Object.hasOwn(snapshot, internal), false);
    assert.equal(context.calls.length, 0, 'Unchanged bilingual seed does not need translation');
  } finally { context.sqlite.close(); }
});

test('saving, translating and reviewing drafts never replace the published text or its original publication date', async () => {
  const context = await setup();
  try {
    await context.save({ photo_url: await context.portrait() });
    await context.publish();
    const initial = (await (await context.call(publicPath)).json()).message;
    context.advance();
    const saved = await context.save({ message_ar: 'تقدم إذاعتنا محتوى يخدم المجتمع.\n\nمع خالص التحية' });
    assert.equal(saved.status, 200);
    const firstDraft = (await saved.json()).message;
    assert.equal(firstDraft.status, 'draft');
    assert.equal(firstDraft.translation_status, 'current');
    assert.equal(firstDraft.message_en, 'Our radio station serves the community.\n\nWith sincere regards');
    assert.equal(firstDraft.published_at, initial.published_at);
    assert.equal(context.calls.length, 1);
    assert.deepEqual((await (await context.call(publicPath)).json()).message, initial);
    await context.save({ message_en: 'Reviewed statement for our listeners.\n\nSincerely' });
    assert.equal(context.calls.length, 1, 'Manual English review must not be overwritten by AI');
    assert.deepEqual((await (await context.call(publicPath)).json()).message, initial);
    await context.publish();
    const next = (await (await context.call(publicPath)).json()).message;
    assert.equal(next.message_en, 'Reviewed statement for our listeners.\n\nSincerely');
    assert.equal(next.published_at, initial.published_at);
    assert.equal(next.updated_at, '2026-11-23T15:00:00.000Z');
    const actions = context.sqlite.prepare('SELECT action FROM cms_chairman_audit ORDER BY rowid').all().map(row => row.action);
    assert.deepEqual(actions, ['draft', 'published', 'draft', 'draft', 'published']);
  } finally { context.sqlite.close(); }
});

test('provider failures preserve Arabic drafts and require translation retry or explicit English review before publication', async () => {
  const context = await setup();
  try {
    await context.save({ photo_url: await context.portrait() });
    await context.publish();
    const initial = (await (await context.call(publicPath)).json()).message;
    const workingAI = context.env.AI;
    context.env.AI = { run: async () => { throw new Error('provider unavailable'); } };
    const response = await context.save({ message_ar: 'رسالة جديدة لا يجوز عرضها دون موافقة.' });
    assert.equal(response.status, 200);
    const saved = (await response.json()).message;
    assert.equal(saved.message_ar, 'رسالة جديدة لا يجوز عرضها دون موافقة.');
    assert.equal(saved.translation_status, 'unavailable');
    const blocked = await context.publish();
    assert.equal(blocked.status, 400);
    assert.equal((await blocked.json()).error, 'translation_review_required');
    assert.deepEqual((await (await context.call(publicPath)).json()).message, initial);
    // A manager can confirm that an unchanged English text still expresses the Arabic.
    assert.equal((await context.save({ english_reviewed: true })).status, 200);
    assert.equal((await context.draft()).translation_status, 'current');
    assert.equal((await context.publish()).status, 200);
    context.env.AI = workingAI;
    const translated = await context.call(path + '/translate', {
      method: 'POST', data: { revision: (await context.draft()).revision, message_ar: 'ترجمة جديدة للمراجعة قبل النشر.' },
    });
    assert.equal(translated.status, 200);
    assert.equal((await translated.json()).message.translation_status, 'current');
    assert.equal((await context.draft()).status, 'draft');
    assert.equal((await (await context.call(publicPath)).json()).message.message_ar, saved.message_ar);
  } finally { context.sqlite.close(); }
});

test('Access, same-origin CSRF, revision checks, read-only public API and field validation protect chairman content', async () => {
  const context = await setup();
  try {
    const anonymous = createCmsWorker({ logger: { error() {} } });
    for (const [route, method] of [[path, 'GET'], [path, 'PUT'], [path + '/translate', 'POST'], [path + '/publish', 'POST']]) {
      const result = await anonymous.fetch(new Request(origin + route, { method }), context.env);
      assert.equal(result.status, 401);
    }
    const input = await context.input({ message_ar: 'مسودة آمنة للمراجعة.' });
    for (const headers of [{ Origin: 'https://evil.example' }, { 'X-CSRF-Token': 'forged' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
      assert.equal((await context.call(path, { method: 'PUT', data: input, headers })).status, 403);
    }
    assert.equal(context.calls.length, 0);
    assert.equal((await context.call(path, { headers: { Origin: 'https://evil.example' } })).status, 403);
    assert.equal((await context.call(publicPath, { method: 'POST', data: input })).status, 405);
    assert.equal((await context.call(publicPath + '?draft=1')).status, 400);
    assert.equal((await context.call(publicPath, { headers: { Origin: 'https://evil.example' } })).status, 403);
    const preflight = await context.call(publicPath, { method: 'OPTIONS', headers: { Origin: 'https://rayanfm.net', 'Access-Control-Request-Method': 'GET' } });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('Access-Control-Allow-Methods'), 'GET');
    for (const extra of [{ status: 'published' }, { published_at: '2009-01-01' }, { message_en: 'الإنجليزية' }, { revision: 0 }, { english_reviewed: 'yes' }, { message_ar: 'ن'.repeat(CHAIRMAN_MESSAGE_LIMIT + 1) }]) {
      assert.equal((await context.call(path, { method: 'PUT', data: { ...input, ...extra } })).status, 400);
    }
    assert.equal((await context.call(path, { method: 'PUT', data: input })).status, 200);
    assert.equal((await context.call(path, { method: 'PUT', data: input })).status, 409);
    assert.equal((await context.call(path + '/publish', { method: 'POST', data: { revision: input.revision } })).status, 409);
    assert.equal((await context.call(path + '/translate', { method: 'POST', data: { revision: input.revision, message_ar: 'نص قديم' } })).status, 409);
    assert.equal(context.calls.length, 1);
  } finally { context.sqlite.close(); }
});

test('large valid Arabic drafts fit the bounded JSON reader and concurrent edits cannot publish a stale revision', async () => {
  const context = await setup();
  try {
    const input = await context.input({ message_ar: 'ن'.repeat(CHAIRMAN_MESSAGE_LIMIT), message_en: 'e'.repeat(CHAIRMAN_MESSAGE_LIMIT), english_reviewed: true });
    assert.ok(Buffer.byteLength(JSON.stringify(input)) > 16384);
    assert.equal((await context.call(path, { method: 'PUT', data: input })).status, 200);
    const saved = await context.draft();
    await context.save({ name_en: 'Tarek A. Saleh' });
    await assert.rejects(() => context.store.publishChairman(saved.revision, ADMIN_EMAIL), { code: 'revision_conflict' });
    assert.equal(await context.store.publicChairman(origin), null);
  } finally { context.sqlite.close(); }
});

test('incomplete, refused, non-English and unsafe AI translations are rejected', async () => {
  for (const response of [
    { choices: [{ finish_reason: 'length', message: { content: 'Incomplete statement' } }] },
    { choices: [{ finish_reason: 'stop', message: { content: 'Statement', refusal: 'refused' } }] },
    { choices: [{ finish_reason: 'stop', message: { content: 'رسالة عربية' } }] },
    { choices: [{ finish_reason: 'stop', message: { content: 'Statement <script>' } }] },
    { choices: [{ finish_reason: 'stop', message: { content: 'a'.repeat(CHAIRMAN_MESSAGE_LIMIT + 1) } }] },
    { choices: [] },
  ]) {
    await assert.rejects(() => translateChairmanText({ run: async () => response }, 'رسالة'), { code: 'translation_unavailable' });
  }
  await assert.rejects(() => translateChairmanText(null, 'رسالة'), { code: 'translation_not_configured' });
});

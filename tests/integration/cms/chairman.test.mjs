import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import { setImmediate } from 'node:timers';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { CmsStore } from '../../../server/cms/store.mjs';
import { csrfToken, ADMIN_EMAIL } from '../../../server/cms/auth.mjs';
import { translateChairmanText, chairmanTranslationChunks, CHAIRMAN_MESSAGE_LIMIT, CHAIRMAN_TRANSLATION_CHUNK_LIMIT, CHAIRMAN_TRANSLATION_TIMEOUT } from '../../../server/cms/chairman.mjs';

const origin = 'https://admin.rayanfm.net';
const { URL, Request, FormData, File } = globalThis;
const path = '/api/admin/chairman-message';
const publicPath = '/api/public/chairman-message';
const identity = { email: ADMIN_EMAIL, sub: 'chairman-editor', token: 'test-session' };
const migration = readFileSync(new URL('../../../deployment/cms/migrations/0004_chairman_message.sql', import.meta.url), 'utf8');
const limitsMigration = readFileSync(new URL('../../../deployment/cms/migrations/0005_chairman_message_limits.sql', import.meta.url), 'utf8');
const historyMigration = readFileSync(new URL('../../../deployment/cms/migrations/0022_chairman_publication_history.sql', import.meta.url), 'utf8');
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
  sqlite.exec(historyMigration);
  sqlite.exec(limitsMigration);
  sqlite.exec(historyMigration);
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

test('the capacity migration preserves a manager-edited published snapshot, newer draft and complete audit history', async () => {
  for (const withNewerDraft of [false, true]) {
    const sqlite = new DatabaseSync(':memory:');
    try {
      sqlite.exec(schema);
      sqlite.exec(migration);
      const publishedAt = Date.UTC(2026, 10, 22, 18);
      const publishedJson = JSON.stringify({
        name_ar: 'طارق أبو صالح', name_en: 'Tarek Abu Saleh',
        message_ar: 'نص معتمد من المدير.', message_en: 'A manager-approved statement.',
        photo_url: '/media/approved.webp', status: 'published',
        published_at: new Date(publishedAt).toISOString(), updated_at: new Date(publishedAt).toISOString(),
      });
      sqlite.prepare(`UPDATE cms_chairman_message SET message_ar=?,message_en=?,photo_url=?,status='published',
        revision=3,published_revision=3,published_at=?,published_json=?,updated_at=?,updated_by=? WHERE id=1`)
        .run('نص معتمد من المدير.', 'A manager-approved statement.', '/media/approved.webp',
          publishedAt, publishedJson, publishedAt, ADMIN_EMAIL);
      if (withNewerDraft) sqlite.prepare(`UPDATE cms_chairman_message SET message_ar=?,status='draft',revision=4,
        updated_at=?,updated_by=? WHERE id=1`)
        .run('مسودة أحدث لا يجوز أن تظهر للعامة.', publishedAt + 86400000, ADMIN_EMAIL);
      const before = sqlite.prepare('SELECT * FROM cms_chairman_message').all();
      const audit = sqlite.prepare('SELECT * FROM cms_chairman_audit ORDER BY rowid').all();
      sqlite.exec(limitsMigration);
      assert.deepEqual(sqlite.prepare('SELECT * FROM cms_chairman_message').all(), before);
      assert.deepEqual(sqlite.prepare('SELECT * FROM cms_chairman_audit ORDER BY rowid').all(), audit);
      sqlite.exec(historyMigration);
      const store = new CmsStore(d1(sqlite), { now: () => publishedAt + 2 * 86400000 });
      const snapshot = await store.publicChairman(origin);
      assert.deepEqual(await store.publicChairman(origin), snapshot);
      assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE name='cms_chairman_message_previous_limit'").get().count, 0);
      sqlite.prepare('UPDATE cms_chairman_message SET message_ar=?,message_en=? WHERE id=1').run('ن'.repeat(50000), 'e'.repeat(50000));
      assert.throws(() => sqlite.prepare('UPDATE cms_chairman_message SET message_ar=? WHERE id=1').run('ن'.repeat(50001)), /CHECK constraint/);
      assert.throws(() => sqlite.prepare('UPDATE cms_chairman_message SET message_en=? WHERE id=1').run('e'.repeat(50001)), /CHECK constraint/);
      assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM cms_chairman_audit').get().count, audit.length + 1, 'The restored trigger still audits later real edits');
    } finally { sqlite.close(); }
  }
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
    assert.equal(message.first_published_at, message.published_at);
    assert.equal(message.last_published_at, message.published_at);
    assert.equal(message.version, 1);
    assert.equal(message.published_by, ADMIN_EMAIL);
    assert.equal(message.published_revision, message.revision);
    const publicResponse = await context.call(publicPath, { headers: { Origin: 'https://rayanfm.net' } });
    assert.equal(publicResponse.headers.get('Access-Control-Allow-Origin'), 'https://rayanfm.net');
    const snapshot = (await publicResponse.json()).message;
    assert.equal(snapshot.photo_url, origin + photo);
    assert.equal(snapshot.message_ar, message.message_ar);
    assert.equal(snapshot.message_en, message.message_en);
    assert.equal(snapshot.status, 'published');
    assert.equal(snapshot.first_published_at, message.first_published_at);
    assert.equal(snapshot.last_published_at, message.last_published_at);
    assert.equal(snapshot.version, 1);
    for (const internal of ['revision', 'published_revision', 'translation_status', 'updated_by', 'published_by']) assert.equal(Object.hasOwn(snapshot, internal), false);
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
    assert.equal(next.first_published_at, initial.first_published_at);
    assert.equal(next.last_published_at, '2026-11-23T15:00:00.000Z');
    assert.equal(next.version, 2);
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
    // A stale checkbox cannot approve the old English after translation fails.
    assert.equal((await context.save({ english_reviewed: true })).status, 200);
    assert.equal((await context.draft()).translation_status, 'unavailable');
    assert.equal((await context.publish()).status, 400);
    // An actual manual English correction can recover without the provider.
    assert.equal((await context.save({ message_en: 'A new approved statement for our listeners.', english_reviewed: true })).status, 200);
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
    assert.ok(Buffer.byteLength(JSON.stringify(input)) > 131072, 'Both full-length languages exceed the old request limit');
    assert.equal((await context.call(path, { method: 'PUT', data: input })).status, 200);
    const saved = await context.draft();
    await context.save({ name_en: 'Tarek A. Saleh' });
    await assert.rejects(() => context.store.publishChairman(saved.revision, ADMIN_EMAIL), { code: 'revision_conflict' });
    assert.equal(await context.store.publicChairman(origin), null);
  } finally { context.sqlite.close(); }
});

test('a stale English review flag cannot skip translation after an Arabic edit, and failed retries never become current', async () => {
  const context = await setup();
  try {
    const oldEnglish = (await context.draft()).message_en;
    const saved = await context.save({ message_ar: 'رسالة عربية جديدة تحتاج إلى ترجمة جديدة.', english_reviewed: true });
    assert.equal(saved.status, 200);
    assert.equal(context.calls.length, 1);
    assert.notEqual((await saved.json()).message.message_en, oldEnglish);
    const english = (await context.draft()).message_en;
    let attempts = 0;
    context.env.AI = { async run() { attempts++; throw new Error('provider unavailable'); } };
    await context.save({ message_ar: 'تعديل جديد لا توافق عليه الترجمة السابقة.', english_reviewed: true });
    assert.equal((await context.draft()).translation_status, 'unavailable');
    await context.save({ english_reviewed: true });
    assert.equal(attempts, 2, 'Saving an unavailable translation retries instead of approving unchanged stale English');
    assert.equal((await context.draft()).translation_status, 'unavailable');
    assert.equal((await context.draft()).message_en, english);
  } finally { context.sqlite.close(); }
});

test('chunked translation accepts a full 50,000-character statement, preserves order and uses at most four provider calls at once', async () => {
  const source = Array.from({ length: 20 }, (_, index) => `قسم ${index + 1}: ` + 'رسالة إذاعية للمجتمع. '.repeat(120)).join('\n\n').slice(0, CHAIRMAN_MESSAGE_LIMIT);
  const chunks = chairmanTranslationChunks(source);
  assert.equal(source.length, 50000);
  assert.ok(chunks.length > 10);
  assert.ok(chunks.every(chunk => chunk.text.length <= CHAIRMAN_TRANSLATION_CHUNK_LIMIT));
  assert.equal(chunks.map(chunk => chunk.text + chunk.separator).join(''), source.trim());
  let active = 0;
  let maximum = 0;
  const calls = [];
  const ai = { async run(model, input) {
    const supplied = JSON.parse(input.messages[1].content);
    calls.push({ model, input, supplied });
    active++;
    maximum = Math.max(active, maximum);
    // Different event-loop turns resolve sections out of order without sleeps.
    await new Promise(resolve => setImmediate(resolve));
    if (supplied.part % 2) await new Promise(resolve => setImmediate(resolve));
    active--;
    return { choices: [{ finish_reason: 'stop', message: { content: `English section ${supplied.part}.` } }] };
  } };
  const result = await translateChairmanText(ai, source);
  assert.equal(maximum, 4);
  assert.equal(calls.length, chunks.length);
  assert.ok(calls.every(call => call.supplied.text.length <= 2500 && call.input.max_completion_tokens === 8192 && call.input.reasoning_effort === 'low' && call.input.chat_template_kwargs.enable_thinking === false));
  assert.equal(result, chunks.map((chunk, index) => `English section ${index + 1}.` + chunk.separator).join('').trim());
});

test('unspaced Arabic hard splits keep the source intact while separating translated English sections', async () => {
  const source = 'ن'.repeat(CHAIRMAN_TRANSLATION_CHUNK_LIMIT * 2 + 1);
  const chunks = chairmanTranslationChunks(source);
  assert.equal(chunks.map(chunk => chunk.text + chunk.separator).join(''), source);
  assert.equal(chunks.length, 3);
  const ai = { async run(_model, input) {
    const { part } = JSON.parse(input.messages[1].content);
    return { choices: [{ finish_reason: 'stop', message: { content: `English section ${part}.` } }] };
  } };
  assert.equal(await translateChairmanText(ai, source), 'English section 1. English section 2. English section 3.');
});

test('a frequency or punctuation-only tail is preserved without an unnecessary translation call', async () => {
  for (const tail of ['90.2', '... — 90.2']) {
    const source = 'رسالة '.repeat(Math.floor((CHAIRMAN_TRANSLATION_CHUNK_LIMIT - 4) / 6)) + 'هنا.\n\n' + tail;
    let calls = 0;
    const ai = { async run() {
      calls++;
      return { choices: [{ finish_reason: 'stop', message: { content: 'A complete English statement.' } }] };
    } };
    assert.equal(await translateChairmanText(ai, source), 'A complete English statement.\n\n' + tail);
    assert.equal(calls, 1);
  }
});

test('one incomplete chunk preserves the entire previous English and unpublished Arabic draft without partial publication', async () => {
  const context = await setup();
  try {
    const previous = await context.draft();
    context.env.AI = { async run(_model, input) {
      const { part } = JSON.parse(input.messages[1].content);
      return { choices: [{ finish_reason: part === 2 ? 'length' : 'stop', message: { content: `Translated section ${part}.` } }] };
    } };
    const arabic = 'رسالة طويلة للمجتمع. '.repeat(1000);
    const response = await context.save({ message_ar: arabic });
    assert.equal(response.status, 200);
    const message = (await response.json()).message;
    assert.equal(message.message_ar, arabic.trim());
    assert.equal(message.message_en, previous.message_en);
    assert.equal(message.translation_status, 'unavailable');
    assert.deepEqual(await (await context.call(publicPath)).json(), { message: null });
  } finally { context.sqlite.close(); }
});

test('translation cannot silently trim a combined English result that exceeds the language limit', async () => {
  const source = 'رسالة طويلة للمجتمع. '.repeat(500);
  const ai = { async run() { return { choices: [{ finish_reason: 'stop', message: { content: 'English '.repeat(3000) } }] }; } };
  await assert.rejects(() => translateChairmanText(ai, source), { code: 'translation_unavailable' });
});

function fakeClock() {
  let current = 0;
  let id = 0;
  const timers = new Map();
  return {
    now: () => current,
    setTimer(callback, duration) { const key = ++id; timers.set(key, { callback, at: current + duration }); return key; },
    clearTimer(key) { timers.delete(key); },
    get pending() { return timers.size; },
    advance(duration) {
      const target = current + duration;
      while (true) {
        const next = [...timers.entries()].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        current = next[1].at;
        timers.delete(next[0]);
        next[1].callback();
      }
      current = target;
    },
  };
}
async function microtasks() { for (let index = 0; index < 20; index++) await Promise.resolve(); }

test('an unresponsive provider reaches its 90-second per-chunk deadline and releases every deadline timer', async () => {
  const clock = fakeClock();
  let calls = 0;
  const events = [];
  const outcome = assert.rejects(translateChairmanText({ run() { calls++; return new Promise(() => {}); } }, 'رسالة إلى المجتمع.', { ...clock, logger: { error: value => events.push(JSON.parse(value)) } }), { code: 'translation_unavailable' });
  await microtasks();
  clock.advance(89999);
  await microtasks();
  assert.equal(calls, 1);
  assert.equal(clock.pending, 2);
  clock.advance(1);
  await outcome;
  assert.equal(clock.pending, 0);
  assert.equal(events[0].reason, 'deadline_section');
});

test('the 180-second overall deadline stops a long translation even while individual chunks finish within 60 seconds', async () => {
  const clock = fakeClock();
  let calls = 0;
  const events = [];
  const ai = { run() {
    calls++;
    return new Promise(resolve => clock.setTimer(() => resolve({ choices: [{ finish_reason: 'stop', message: { content: 'A complete translated section.' } }] }), 50000));
  } };
  const outcome = assert.rejects(translateChairmanText(ai, 'رسالة طويلة. '.repeat(3800), { ...clock, logger: { error: value => events.push(JSON.parse(value)) } }), { code: 'translation_unavailable' });
  await microtasks();
  for (const duration of [50000, 50000, 50000, CHAIRMAN_TRANSLATION_TIMEOUT - 150000]) {
    clock.advance(duration);
    await microtasks();
  }
  await outcome;
  assert.equal(calls, 16, 'No further sections start after the overall deadline');
  // Already-started AI bindings cannot be cancelled, but their late results are
  // discarded and cannot start more work or become a partial translation.
  clock.advance(20000);
  await microtasks();
  assert.equal(calls, 16);
  assert.equal(clock.pending, 0);
  assert.equal(events[0].reason, 'deadline_total');
});

test('optional translation diagnostics identify failures without exposing source text, model output or provider errors', async () => {
  const secret = 'private-provider-token-DO-NOT-LOG';
  for (const [run, reason] of [
    [async () => { throw new Error(secret); }, 'provider_failure'],
    [async () => ({ choices: [{ finish_reason: 'length', message: { content: secret } }] }), 'incomplete_output'],
    [async () => ({ choices: [{ finish_reason: 'stop', message: { content: 'English نص عربي' } }] }), 'arabic_in_english_output'],
    [async () => ({ choices: [{ finish_reason: 'stop', message: { content: 42 } }] }), 'empty_output'],
  ]) {
    const messages = [];
    await assert.rejects(() => translateChairmanText({ run }, 'رسالة خاصة لا تسجل.', { logger: { error: value => messages.push(value) } }), { code: 'translation_unavailable' });
    assert.equal(messages.length, 1);
    const event = JSON.parse(messages[0]);
    assert.equal(event.event, 'cms_chairman_translation_failed');
    assert.equal(event.reason, reason);
    assert.equal(event.section, 1);
    assert.equal(event.sections, 1);
    assert.equal(messages[0].includes(secret), false);
    assert.equal(messages[0].includes('رسالة خاصة'), false);
    assert.equal(messages[0].includes('نص عربي'), false);
  }
});

test('the chairman API rejects a body over 1 MiB before invoking translation', async () => {
  const context = await setup();
  try {
    const input = await context.input({ message_ar: 'ن'.repeat(600000) });
    const response = await context.call(path, { method: 'PUT', data: input });
    assert.equal(response.status, 413);
    assert.equal(context.calls.length, 0);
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

test('reviewed bilingual Markdown drafts retain leading code and literal Arabic inside English code without publishing', async () => {
  const context = await setup();
  try {
    const message_ar = '    const title = "نص عربي";\n\n## رسالة إلى المجتمع\n\n**خدمة الإذاعة**.';
    const message_en = '    const title = "نص عربي";\n\n## A message to the community\n\n**Radio service**.';
    const response = await context.save({ message_ar, message_en, english_reviewed: true });
    assert.equal(response.status, 200);
    const saved = (await response.json()).message;
    assert.equal(saved.message_ar, message_ar);
    assert.equal(saved.message_en, message_en);
    assert.equal(saved.translation_status, 'current');
    assert.equal(context.calls.length, 0, 'Explicit manual review does not invoke automatic translation');
    assert.deepEqual(await (await context.call(publicPath)).json(), { message: null });
    const oversized = await context.save({ message_ar: '    ' + 'ن'.repeat(CHAIRMAN_MESSAGE_LIMIT) });
    assert.equal(oversized.status, 400, 'The raw Markdown source stays within the field limit');
    assert.deepEqual(await (await context.call(publicPath)).json(), { message: null });
  } finally { context.sqlite.close(); }
});

test('an explicit review can approve unchanged saved English after a failed translation without fabricating an edit or publishing', async () => {
  const context = await setup();
  try {
    let attempts = 0;
    context.env.AI = { async run() { attempts++; throw Error('provider unavailable'); } };
    const first = await context.save({ message_ar: '## رسالة محفوظة\n\nإذاعة الريان تخدم المجتمع.' });
    assert.equal(first.status, 200);
    const unavailable = (await first.json()).message;
    assert.equal(unavailable.translation_status, 'unavailable');
    const beforeReview = attempts;
    const reviewed = await context.save({ english_reviewed: true, english_reviewed_revision: unavailable.revision });
    assert.equal(reviewed.status, 200);
    const current = (await reviewed.json()).message;
    assert.equal(current.message_ar, unavailable.message_ar);
    assert.equal(current.message_en, unavailable.message_en);
    assert.equal(current.translation_status, 'current');
    assert.equal(attempts, beforeReview, 'The manager explicitly reviewed the existing saved English');
    assert.deepEqual(await (await context.call(publicPath)).json(), { message: null });
  } finally { context.sqlite.close(); }
});

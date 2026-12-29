import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createPublishingCenter } from '../../../server/cms/publishing.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';
import { renderPublishingPublic } from '../../../server/cms/publishing-public.mjs';
import { createPublishingDiscovery } from '../../../server/cms/publishing-discovery.mjs';
import { JSDOM } from 'jsdom';

const migration = readFileSync(new URL('../../../deployment/cms/migrations/0013_publishing.sql', import.meta.url), 'utf8');
const expiryMigration = readFileSync(new URL('../../../deployment/cms/migrations/0014_publication_expiry.sql', import.meta.url), 'utf8');
const archiveMigration = readFileSync(new URL('../../../deployment/cms/migrations/0015_publication_archive.sql', import.meta.url), 'utf8');
const translationMigration = readFileSync(new URL('../../../deployment/cms/migrations/0016_publication_translations.sql', import.meta.url), 'utf8');
const actor = 'editor@example.test';
const clock = Date.parse('2026-12-11T12:00:00Z');
const errorCode = (code, status = 400) => error => error instanceof CmsError && error.code === `publishing_${code}` && error.status === status;
const draft = (overrides = {}) => ({ title: 'A new programme', slug: 'a-new-programme', body: 'A public editorial announcement.', channels: ['website'], ...overrides });

function fixture({ migrated = true } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON; CREATE TABLE unrelated(value TEXT); INSERT INTO unrelated VALUES(\'preserved\');');
  if (migrated) { sqlite.exec(migration); sqlite.exec(expiryMigration); sqlite.exec(archiveMigration); sqlite.exec(translationMigration); }
  let at = clock, failAudit = false, failDeliveryId = null, failHistory = false;
  const queries = [];
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    execute() {
      queries.push(sql);
      if (failAudit && sql.startsWith('INSERT INTO cms_publishing_audit')) throw new Error('fixture audit unavailable');
      if (failHistory && sql.startsWith('INSERT INTO cms_publishing_delivery_history')) throw new Error('fixture history unavailable');
      if (failDeliveryId && sql.startsWith('UPDATE cms_publishing_deliveries SET status=') && args[0] === 'published' && args[9] === failDeliveryId) {
        failDeliveryId = null;
        throw new Error('fixture website commit unavailable');
      }
      return { results: sqlite.prepare(sql).all(...args).map(row => ({ ...row })) };
    },
    async first() { return this.execute().results[0] || null; },
    async all() { return this.execute(); },
    async run() { const result = sqlite.prepare(sql).run(...args); return { meta: { changes: Number(result.changes) }, results: [] }; },
  });
  const env = { CMS_PUBLISHING_ENABLED: 'true', CMS_EXPIRY_ENABLED: 'true', AI: { async run() {} }, CMS_DB: {
    prepare: sql => statement(sql),
    async batch(statements) {
      sqlite.exec('BEGIN');
      try { const result = statements.map(item => item.execute()); sqlite.exec('COMMIT'); return result; }
      catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    },
  } };
  const readiness = { enabled: true, channels: { website: { configured: true }, facebook: { configured: true }, instagram: { configured: true } } };
  const removalReadiness = { website: { configured: true }, facebook: { configured: true }, instagram: { configured: true } };
  const calls = [];
  const removalCalls = [];
  let remove = async () => ({ removed: true });
  let deliver = async (_env, post, delivery) => ({ status: 'published', externalId: `${delivery.channel}-${post.id}`, publicUrl: `https://example.test/${delivery.channel}/${post.id}` });
  const provider = { status: () => readiness, removalStatus: () => removalReadiness, remove: async (...args) => {
    removalCalls.push({ post: args[1], delivery: args[2] }); return remove(...args);
  }, deliver: async (...args) => {
    calls.push({ post: args[1], delivery: args[2] });
    return deliver(...args);
  } };
  const translationCalls = [];
  let translate = async (_ai, source, language) => ({ language: language === 'ar' ? 'en' : 'ar',
    title: language === 'ar' ? 'Translated article' : 'عنوان الخبر المترجم',
    summary: source.summary ? language === 'ar' ? 'Translated summary.' : 'ملخص الخبر المترجم.' : '',
    body: language === 'ar' ? 'The translated article body.' : 'نص الخبر المترجم.',
    author: source.author ? language === 'ar' ? 'Translated author' : 'اسم الكاتب' : '' });
  const center = createPublishingCenter({ now: () => at, provider, translate: async (...args) => {
    translationCalls.push({ source: structuredClone(args[1]), language: args[2] }); return translate(...args);
  } });
  const create = input => center.create(env, draft(input), actor);
  const approve = async input => {
    let post = await create(input);
    post = await center.command(env, post.id, 'submit', { revision: post.revision }, actor);
    return center.command(env, post.id, 'approve', { revision: post.revision }, actor);
  };
  const schedule = async (input, scheduledAt = null) => {
    const post = await approve(input);
    return center.command(env, post.id, 'schedule', { revision: post.revision, scheduledAt }, actor);
  };
  return { sqlite, env, center, provider, readiness, removalReadiness, removalCalls, translationCalls, calls, create, approve, schedule, queries,
    time: () => at, advance: ms => { at += ms; }, setDeliver: value => { deliver = value; },
    setRemove: value => { remove = value; },
    setTranslate: value => { translate = value; },
    failAudit: value => { failAudit = value; },
    failHistory: value => { failHistory = value; },
    failDelivery: id => { failDeliveryId = id; },
    auditCount: () => sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_audit').get().n,
    deliveryCount: () => sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_deliveries').get().n,
    close: () => sqlite.close(),
  };
}

test('status probes publishing storage without reading user data and fails closed until the migration is applied', async t => {
  const f = fixture({ migrated: false }); t.after(f.close);
  const status = await f.center.status(f.env);
  assert.deepEqual(status, {
    storage: { ready: false, reason: 'migration_required' }, enabled: false,
    translation: { configured: false },
    expiry: { enabled: false, channels: { website: { configured: false }, facebook: { configured: false }, instagram: { configured: false } } },
    channels: { website: { configured: false }, facebook: { configured: false }, instagram: { configured: false } },
  });
  assert.equal(f.queries.length, 1, 'Status performs exactly one fixed read-only schema probe');
  assert.match(f.queries[0], /^SELECT /);
  assert.match(f.queries[0], /WHERE 0$/);
  for (const table of ['posts', 'deliveries', 'audit']) assert.ok(f.queries[0].includes(`cms_publishing_${table}`));
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'cms_publishing_%'").get().n, 0,
    'Readiness never creates tables or applies migrations');
  for (const action of [() => f.center.list(f.env), () => f.create()]) {
    let thrown;
    try { await action(); } catch (error) { thrown = error; }
    assert.ok(errorCode('setup_required', 503)(thrown));
    assert.equal(JSON.stringify(thrown).includes('cms_publishing'), false);
    assert.equal(thrown.message, 'publishing_setup_required');
  }
  assert.equal(f.calls.length, 0);
  assert.deepEqual(await f.center.tick(f.env), { processed: 0 });
  assert.equal(f.sqlite.prepare('SELECT value FROM unrelated').get().value, 'preserved');

  f.sqlite.exec(migration);
  f.sqlite.exec(expiryMigration);
  f.sqlite.exec(archiveMigration);
  f.sqlite.exec(translationMigration);
  assert.deepEqual(await f.center.status(f.env), { storage: { ready: true, reason: null }, ...f.readiness, expiry: { enabled: true, channels: f.removalReadiness }, translation: { configured: true } });
  assert.deepEqual(await f.center.list(f.env), { posts: [], total: 0, nextOffset: null });
  const post = await f.create();
  assert.equal(post.state, 'draft');
  assert.equal((await f.center.list(f.env)).posts[0].id, post.id);
  assert.equal(f.sqlite.prepare('SELECT value FROM unrelated').get().value, 'preserved');
});

test('storage readiness verifies required columns in every publishing table rather than trusting table presence', async t => {
  const f = fixture(); t.after(f.close);
  for (const [table, column] of [['posts', 'title'], ['posts', 'deleted_at'], ['posts', 'translation_source_hash'], ['deliveries', 'status'], ['audit', 'revision'], ['delivery_history', 'snapshot_json']]) {
    f.sqlite.exec(`ALTER TABLE cms_publishing_${table} RENAME COLUMN ${column} TO missing_${column}`);
    const status = await f.center.status(f.env);
    assert.equal(status.enabled, false);
    assert.deepEqual(status.storage, { ready: false, reason: 'migration_required' });
    assert.ok(Object.values(status.channels).every(channel => channel.configured === false));
    assert.equal(JSON.stringify(status).includes('no such column'), false);
    f.sqlite.exec(`ALTER TABLE cms_publishing_${table} RENAME COLUMN missing_${column} TO ${column}`);
    assert.deepEqual((await f.center.status(f.env)).storage, { ready: true, reason: null });
  }
});

test('draft creation detects Arabic and English, keeps source text intact and saves the complete opposite-language version', async t => {
  const f = fixture(); t.after(f.close);
  const source = { title: 'خبر جديد من إذاعة الريان', summary: 'تفاصيل الخبر من المجتمع.', body: 'نص الخبر الأصلي من الإذاعة.\n\n[تفاصيل](https://rayanfm.net/news/)', author: 'إذاعة الريان' };
  const arabic = await f.create(source);
  assert.equal(arabic.sourceLanguage, 'ar'); assert.equal(arabic.translation.language, 'en'); assert.equal(arabic.translation.status, 'current');
  for (const field of ['title', 'summary', 'body', 'author']) assert.equal(arabic[field], source[field]);
  assert.deepEqual(f.translationCalls[0], { source, language: 'ar' });
  const english = await f.create({ slug: 'english-source' });
  assert.equal(english.sourceLanguage, 'en'); assert.equal(english.translation.language, 'ar');
  assert.equal(english.translation.status, 'current'); assert.equal(english.translation.summary, ''); assert.equal(english.translation.author, '');
  assert.equal(f.deliveryCount(), 0); assert.equal(f.calls.length, 0);
});

test('translation failure saves the editable original and current revision while blocking review until an explicit successful retry', async t => {
  const f = fixture(); t.after(f.close);
  f.setTranslate(async () => { throw new Error('private model diagnostic'); });
  let saved = await f.create();
  assert.equal(saved.title, draft().title); assert.equal(saved.body, draft().body);
  assert.equal(saved.state, 'draft'); assert.equal(saved.translation.status, 'failed'); assert.equal(saved.translation.body, '');
  await assert.rejects(f.center.command(f.env, saved.id, 'submit', { revision: saved.revision }, actor), errorCode('translation_required', 409));
  const count = f.auditCount();
  await assert.rejects(f.center.command(f.env, saved.id, 'translate', { revision: saved.revision - 1 }, actor), errorCode('revision_required'));
  assert.equal(f.auditCount(), count); assert.equal(f.translationCalls.length, 1);
  f.setTranslate(async () => ({ language: 'ar', title: 'عنوان مترجم', summary: '', body: 'نص مترجم.', author: '' }));
  const before = saved.revision;
  saved = await f.center.command(f.env, saved.id, 'translate', { revision: saved.revision }, actor);
  assert.equal(saved.revision, before + 1); assert.equal(saved.translation.status, 'current'); assert.equal(saved.body, draft().body);
  saved = await f.center.command(f.env, saved.id, 'submit', { revision: saved.revision }, actor);
  assert.equal(saved.state, 'review'); assert.equal(f.deliveryCount(), 0); assert.equal(f.calls.length, 0);
});

test('non-text edits reuse the saved translation while any original text edit replaces it atomically even when AI fails', async t => {
  const f = fixture(); t.after(f.close);
  let saved = await f.create();
  const originalTranslation = saved.translation;
  saved = await f.center.update(f.env, saved.id, draft({ revision: saved.revision, slug: 'renamed-route', imageUrl: 'https://admin.rayanfm.net/media/news.jpg',
    channels: ['website', 'facebook'], facebookCaption: 'Explicit caption', removeAt: new Date(clock + 60000).toISOString() }), actor);
  assert.equal(f.translationCalls.length, 1); assert.deepEqual(saved.translation, originalTranslation);
  f.setTranslate(async () => { throw new CmsError('publishing_translation_unavailable', 503); });
  saved = await f.center.update(f.env, saved.id, draft({ revision: saved.revision, body: 'New original body with corrected facts.' }), actor);
  assert.equal(f.translationCalls.length, 2); assert.equal(saved.body, 'New original body with corrected facts.');
  assert.equal(saved.translation.status, 'failed'); assert.equal(saved.translation.title, ''); assert.equal(saved.translation.body, '');
  saved = await f.center.update(f.env, saved.id, draft({ revision: saved.revision, body: saved.body, slug: 'another-route' }), actor);
  assert.equal(f.translationCalls.length, 2, 'Unchanged failed text needs the explicit retry action, not unrelated save retries');
  assert.equal(saved.translation.status, 'failed');
});

test('manual corrections preserve either source language and survive unrelated saves without AI', async t => {
  for (const arabic of [false, true]) await t.test(arabic ? 'Arabic source' : 'English source', async t => {
    const f = fixture(); t.after(f.close);
    const source = draft(arabic ? { title: 'خبر من الإذاعة', summary: 'ملخص الخبر.', body: 'تفاصيل الخبر الأصلي من إذاعة الريان.', author: 'فريق التحرير' } : {});
    let saved = await f.create(source);
    const hash = f.sqlite.prepare('SELECT translation_source_hash FROM cms_publishing_posts WHERE id=?').get(saved.id).translation_source_hash;
    const translation = { language: arabic ? 'en' : 'ar', title: arabic ? 'Corrected station news' : 'عنوان مصحح',
      summary: '', body: arabic ? '**Reviewed** article.\n\n[Source](https://example.com/)' : '**محتوى مصحح**\n\n[المصدر](https://example.com/)', author: '' };
    const ai = f.env.AI; delete f.env.AI;
    saved = await f.center.update(f.env, saved.id, { ...source, revision: saved.revision, translation }, actor);
    assert.deepEqual(saved.translation, { ...translation, status: 'current' });
    for (const key of ['title', 'summary', 'body', 'author']) assert.equal(saved[key], source[key] || '');
    saved = await f.center.update(f.env, saved.id, { ...source, slug: 'changed-route', revision: saved.revision, facebookCaption: 'Custom social caption' }, actor);
    assert.deepEqual(saved.translation, { ...translation, status: 'current' });
    assert.equal(f.sqlite.prepare('SELECT translation_source_hash FROM cms_publishing_posts WHERE id=?').get(saved.id).translation_source_hash, hash);
    assert.equal(f.translationCalls.length, 1);
    f.env.AI = ai;
    saved = await f.center.update(f.env, saved.id, { ...source, revision: saved.revision,
      body: arabic ? 'تفاصيل جديدة بعد تصحيح النص الأصلي في الإذاعة.' : 'A new source article after correcting the original.' }, actor);
    assert.equal(f.translationCalls.length, 2);
    assert.notEqual(saved.translation.body, translation.body);
  });
});

test('manual translation input rejects unsupported fields, malformed text and every translated field limit', async t => {
  const f = fixture(); t.after(f.close);
  const saved = await f.create(), count = f.auditCount();
  const translation = { language: 'ar', title: 'عنوان مصحح', summary: '', body: 'نص الخبر المصحح.', author: '' };
  const invalid = [null, [], 'replacement', { ...translation, status: 'current' }, { ...translation, hash: 'forged' },
    { ...translation, language: 'en' }, { ...translation, language: 'fr' }, { ...translation, title: '' }, { ...translation, body: ' \n\t' },
    { ...translation, summary: undefined }, { ...translation, author: null }, { ...translation, title: 'First\nSecond' },
    { ...translation, summary: 'First\tSecond' }, { ...translation, author: 'First\rSecond' }, { ...translation, body: 'Text\u0000' },
    ...Object.entries({ title: 720, summary: 1280, body: 80000, author: 480 }).map(([key, maximum]) => ({ ...translation, [key]: 'a'.repeat(maximum + 1) }))];
  for (const value of invalid) {
    await assert.rejects(f.center.update(f.env, saved.id, draft({ revision: saved.revision, translation: value }), actor), errorCode('invalid_translation'));
  }
  assert.equal(f.auditCount(), count); assert.equal(f.translationCalls.length, 1);
  assert.deepEqual((await f.center.get(f.env, saved.id)).translation, saved.translation);
  await assert.rejects(f.create({ slug: 'manual-create', translation }), errorCode('invalid_input'));
  const boundary = { language: 'ar', title: 'ع'.repeat(720), summary: 'ع'.repeat(1280), body: 'ع'.repeat(79997) + '\n\tع', author: 'ع'.repeat(480) };
  const corrected = await f.center.update(f.env, saved.id, draft({ revision: saved.revision, translation: boundary }), actor);
  assert.deepEqual(corrected.translation, { ...boundary, status: 'current' });
});

test('manual corrections require the current generated translation and an unchanged source', async t => {
  const f = fixture(); t.after(f.close);
  const source = draft({ summary: 'Original summary.', author: 'Editorial team' });
  const saved = await f.create(source), count = f.auditCount();
  const translation = { language: 'ar', title: 'عنوان مصحح', summary: '', body: 'نص مصحح.', author: '' };
  for (const change of [{ title: 'Changed title' }, { summary: 'Changed summary.' }, { body: 'A changed source body.' },
    { author: 'A different author' }, { title: 'عنوان عربي', body: 'نص أصلي مختلف باللغة العربية من الإذاعة.' }]) {
    await assert.rejects(f.center.update(f.env, saved.id, { ...source, ...change, revision: saved.revision, translation }, actor), errorCode('translation_source_changed', 409));
  }
  assert.equal(f.auditCount(), count); assert.equal(f.translationCalls.length, 1);
  for (const sql of ["translation_status='failed'", "translation_status='none'", "translation_status='current',translation_source_hash='stale'"]) {
    f.sqlite.prepare(`UPDATE cms_publishing_posts SET ${sql} WHERE id=?`).run(saved.id);
    await assert.rejects(f.center.update(f.env, saved.id, { ...source, revision: saved.revision, translation }, actor), errorCode('translation_required', 409));
  }
  assert.equal(f.auditCount(), count); assert.equal(f.translationCalls.length, 1);
});

test('simultaneous manual corrections have one revision winner and audit failures roll back corrections', async t => {
  const f = fixture(); t.after(f.close);
  const saved = await f.create(), count = f.auditCount();
  const translation = { language: 'ar', title: 'عنوان مصحح', summary: '', body: 'نص مصحح.', author: '' };
  const results = await Promise.allSettled(['الأول', 'الثاني'].map(body => f.center.update(f.env, saved.id,
    draft({ revision: saved.revision, translation: { ...translation, body } }), actor)));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.ok(errorCode('revision_conflict', 409)(results.find(result => result.status === 'rejected').reason));
  const current = await f.center.get(f.env, saved.id);
  assert.equal(current.revision, saved.revision + 1); assert.equal(f.auditCount(), count + 1);
  f.failAudit(true);
  await assert.rejects(f.center.update(f.env, saved.id, draft({ revision: current.revision, translation }), actor), errorCode('storage_unavailable', 503));
  f.failAudit(false);
  assert.deepEqual(await f.center.get(f.env, saved.id), current);
  assert.equal(f.auditCount(), count + 1); assert.equal(f.translationCalls.length, 1);
});

test('a stale AI regeneration cannot overwrite a newer manual correction', async t => {
  const f = fixture(); t.after(f.close);
  const saved = await f.create();
  let release, started;
  const ready = new Promise(resolve => { started = resolve; });
  f.setTranslate(async () => { started(); return new Promise(resolve => { release = resolve; }); });
  const stale = f.center.command(f.env, saved.id, 'translate', { revision: saved.revision }, actor);
  await ready;
  const translation = { language: 'ar', title: 'عنوان مصحح', summary: '', body: 'تصحيح المحرر المعتمد.', author: '' };
  const corrected = await f.center.update(f.env, saved.id, draft({ revision: saved.revision, translation }), actor);
  release({ language: 'ar', title: 'عنوان آلي قديم', summary: '', body: 'ترجمة آلية قديمة.', author: '' });
  await assert.rejects(stale, errorCode('revision_conflict', 409));
  assert.deepEqual(await f.center.get(f.env, saved.id), corrected);
});

test('translation retry invalidates an editorial approval and stale AI completion cannot overwrite a newer draft', async t => {
  const f = fixture(); t.after(f.close);
  let saved = await f.approve();
  saved = await f.center.command(f.env, saved.id, 'translate', { revision: saved.revision }, actor);
  assert.equal(saved.state, 'draft');
  const row = f.sqlite.prepare('SELECT approved_revision,approved_at,approved_by FROM cms_publishing_posts WHERE id=?').get(saved.id);
  assert.deepEqual({ ...row }, { approved_revision: null, approved_at: null, approved_by: null });
  let release, started;
  const ready = new Promise(resolve => { started = resolve; });
  f.setTranslate(async () => { started(); return new Promise(resolve => { release = resolve; }); });
  const stale = f.center.command(f.env, saved.id, 'translate', { revision: saved.revision }, actor);
  await ready;
  const newer = await f.center.update(f.env, saved.id, draft({ revision: saved.revision, slug: 'newer-draft' }), actor);
  const count = f.auditCount();
  release({ language: 'ar', title: 'عنوان قديم', summary: '', body: 'ترجمة قديمة.', author: '' });
  await assert.rejects(stale, errorCode('revision_conflict', 409));
  const current = await f.center.get(f.env, saved.id);
  assert.equal(current.revision, newer.revision); assert.equal(current.slug, 'newer-draft'); assert.equal(f.auditCount(), count);
  assert.deepEqual(current.translation, newer.translation);
});

test('authenticated translation backfill of published text preserves all delivery receipts, deadlines and public privacy', async t => {
  const f = fixture(); t.after(f.close);
  let saved = await f.schedule({ channels: ['website', 'facebook'], removeAt: new Date(clock + 60000).toISOString() });
  await f.center.tick(f.env);
  f.sqlite.prepare("UPDATE cms_publishing_posts SET source_language=NULL,translation_language=NULL,translation_status='none',translation_source_hash=NULL,translated_title='',translated_summary='',translated_body='',translated_author='' WHERE id=?").run(saved.id);
  const beforeJobs = f.sqlite.prepare('SELECT * FROM cms_publishing_deliveries ORDER BY id').all();
  const beforeRemovals = f.sqlite.prepare('SELECT * FROM cms_publishing_removals ORDER BY delivery_id').all();
  assert.equal((await f.center.publicGet(f.env, saved.slug)).translation, null);
  const callCount = f.translationCalls.length;
  await f.center.publicList(f.env); await f.center.publicGet(f.env, saved.slug);
  assert.equal(f.translationCalls.length, callCount, 'Public requests never trigger AI work');
  const oldRevision = saved.revision;
  saved = await f.center.command(f.env, saved.id, 'translate', { revision: saved.revision }, actor);
  assert.equal(saved.state, 'scheduled'); assert.equal(saved.revision, oldRevision + 1);
  assert.equal(saved.removeAt, new Date(clock + 60000).toISOString());
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM cms_publishing_deliveries ORDER BY id').all(), beforeJobs);
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM cms_publishing_removals ORDER BY delivery_id').all(), beforeRemovals);
  await f.center.tick(f.env); assert.equal(f.calls.length, 1); assert.equal(f.translationCalls.length, callCount + 1);
  const visible = await f.center.publicGet(f.env, saved.slug);
  assert.equal(visible.body, saved.body); assert.equal(visible.sourceLanguage, 'en'); assert.deepEqual(visible.translation, saved.translation);
  assert.equal(JSON.stringify(visible).includes('translation_source_hash'), false);
  assert.equal('deliveries' in visible, false); assert.equal('facebookCaption' in visible, false);
  f.advance(60000);
  await assert.rejects(f.center.publicGet(f.env, saved.slug), errorCode('expired', 410));
  assert.equal((await f.center.publicList(f.env)).total, 0);
  await f.center.expire(f.env); assert.equal(f.removalCalls.length, 1);
});

test('a body-only published translation update refreshes search metadata and announcements without republishing', async t => {
  const f = fixture(); t.after(f.close);
  f.sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0017_publication_discovery.sql', import.meta.url), 'utf8'));
  f.env.CMS_SEARCH_DISCOVERY_ENABLED = 'true';
  let saved = await f.schedule({ summary: 'An unchanged summary.' });
  await f.center.tick(f.env);
  saved = await f.center.get(f.env, saved.id);
  const original = await f.center.publicGet(f.env, saved.slug);
  const originalDeliveries = f.calls.length;
  let announcements = 0;
  const discovery = createPublishingDiscovery({ now: f.time, logger: { error() {} },
    feedReader: (url, env) => renderPublishingPublic(new Request(url), env, f.center),
    fetcher: async () => { announcements++; return new Response(null, { status: 202 }); },
  });
  assert.equal((await discovery.synchronize(f.env)).notified, 2);
  assert.equal((await discovery.synchronize(f.env)).unchanged, 2);

  f.advance(60000);
  f.setTranslate(async () => ({ ...saved.translation, body: 'نص الخبر المترجم بعد تصحيح معلومة في المحتوى.' }));
  saved = await f.center.command(f.env, saved.id, 'translate', { revision: saved.revision }, actor);
  const changed = await f.center.publicGet(f.env, saved.slug);
  assert.equal(changed.publishedAt, original.publishedAt);
  assert.equal(changed.updatedAt, new Date(f.time()).toISOString());
  assert.equal((await f.center.publicList(f.env)).posts[0].updatedAt, changed.updatedAt);
  assert.equal(f.calls.length, originalDeliveries, 'Updating a translation must not republish a website or social delivery');
  const sitemap = await (await renderPublishingPublic(new Request('https://rayanfm.net/news/sitemap-1.xml'), f.env, f.center)).text();
  assert.ok(sitemap.includes(`<lastmod>${changed.updatedAt}</lastmod>`));
  const page = new JSDOM(await (await renderPublishingPublic(new Request(`https://rayanfm.net/news/${saved.slug}/`), f.env, f.center)).text());
  try {
    assert.equal(JSON.parse(page.window.document.querySelector('script[type="application/ld+json"]').textContent).dateModified, changed.updatedAt);
  } finally { page.window.close(); }
  assert.equal((await discovery.synchronize(f.env)).notified, 2);
  assert.equal(announcements, 4, 'A body-only public change must announce the refreshed feeds');

  f.advance(60000);
  saved = await f.center.command(f.env, saved.id, 'translate', { revision: saved.revision }, actor);
  assert.equal((await f.center.publicGet(f.env, saved.slug)).updatedAt, changed.updatedAt, 'Identical translation output must not fabricate a new public update');
  assert.equal((await discovery.synchronize(f.env)).unchanged, 2);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM cms_publishing_audit WHERE action='public_content_updated'").get().n, 1);
});

test('already scheduled legacy jobs continue publishing their approved originals without translation or public AI work', async t => {
  const f = fixture(); t.after(f.close);
  const saved = await f.schedule({ channels: ['facebook'] });
  f.sqlite.prepare("UPDATE cms_publishing_posts SET source_language=NULL,translation_language=NULL,translation_status='none',translation_source_hash=NULL,translated_title='',translated_summary='',translated_body='',translated_author='' WHERE id=?").run(saved.id);
  f.translationCalls.length = 0; delete f.env.AI;
  await f.center.tick(f.env);
  const current = await f.center.get(f.env, saved.id);
  assert.equal(current.deliveries[0].status, 'published'); assert.equal(current.translation.status, 'none');
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0].post.title, saved.title); assert.equal(f.calls[0].post.body, saved.body);
  assert.equal(f.translationCalls.length, 0); assert.equal(f.auditCount(), 5);
});

test('unknown language and malformed or stale translations never pass normal editorial approval', async t => {
  const f = fixture(); t.after(f.close);
  const unknown = await f.create({ title: '12345', body: '67890' });
  assert.equal(unknown.sourceLanguage, null); assert.equal(unknown.translation.status, 'none');
  assert.equal(f.translationCalls.length, 0);
  await assert.rejects(f.center.command(f.env, unknown.id, 'submit', { revision: unknown.revision }, actor), errorCode('language_required', 409));
  f.setTranslate(async () => ({ language: 'ar', title: '', summary: '', body: 'نص مترجم', author: '' }));
  const malformed = await f.create({ slug: 'invalid-model-result' });
  assert.equal(malformed.translation.status, 'failed'); assert.equal(malformed.body, draft().body);
  await assert.rejects(f.center.command(f.env, malformed.id, 'submit', { revision: malformed.revision }, actor), errorCode('translation_required', 409));
  f.setTranslate(async () => ({ language: 'ar', title: 'عنوان مترجم', summary: '', body: 'نص مترجم', author: '' }));
  const approved = await f.approve({ slug: 'stale-hash' });
  f.sqlite.prepare("UPDATE cms_publishing_posts SET body='Changed behind the old translation hash.' WHERE id=?").run(approved.id);
  assert.equal((await f.center.get(f.env, approved.id)).translation.status, 'failed');
  await assert.rejects(f.center.command(f.env, approved.id, 'schedule', { revision: approved.revision }, actor), errorCode('translation_required', 409));
});

test('translation schema migration preserves legacy published originals, receipts and audits without running AI', async t => {
  const f = fixture({ migrated: false }); t.after(f.close);
  f.sqlite.exec(migration); f.sqlite.exec(expiryMigration); f.sqlite.exec(archiveMigration);
  f.sqlite.exec(`INSERT INTO cms_publishing_posts(id,title,slug,summary,body,author,channels_json,state,created_at,updated_at,updated_by,mutation_token)
      VALUES('legacy','Legacy original','legacy-original','An existing summary.','Existing original body.','Original author','["website"]','scheduled',1,2,'editor','legacy-token');
    INSERT INTO cms_publishing_deliveries(id,post_id,channel,status,next_attempt_at,published_at,external_id,created_at,updated_at,mutation_token)
      VALUES('legacy-job','legacy','website','published',1,1,'legacy',1,1,'receipt-token');
    INSERT INTO cms_publishing_audit(id,post_id,delivery_id,revision,actor,action,at) VALUES('legacy-audit','legacy','legacy-job',1,'editor','published',1);`);
  const original = f.sqlite.prepare("SELECT * FROM cms_publishing_posts WHERE id='legacy'").get();
  const jobs = f.sqlite.prepare('SELECT * FROM cms_publishing_deliveries').all(), audits = f.sqlite.prepare('SELECT * FROM cms_publishing_audit').all();
  f.sqlite.exec(translationMigration);
  const migrated = f.sqlite.prepare("SELECT * FROM cms_publishing_posts WHERE id='legacy'").get();
  for (const [field, value] of Object.entries(original)) assert.equal(migrated[field], value);
  assert.equal(migrated.source_language, null); assert.equal(migrated.translation_status, 'none'); assert.equal(migrated.translation_source_hash, null);
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM cms_publishing_deliveries').all(), jobs);
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM cms_publishing_audit').all(), audits);
  const visible = await f.center.publicGet(f.env, 'legacy-original');
  assert.equal(visible.body, original.body); assert.equal(visible.sourceLanguage, null); assert.equal(visible.translation, null);
  assert.equal(f.translationCalls.length, 0); assert.equal(f.calls.length, 0);
});

test('a cancelled post returns to editing and republishes with fresh jobs without reusing old Instagram content', async t => {
  const f = fixture(); t.after(f.close);
  f.setDeliver(async (_env, _post, delivery) => {
    if (delivery.channel === 'facebook') throw new CmsError('publishing_permission_denied', 403);
    return { status: 'waiting', containerId: 'old-instagram-container', delaySeconds: 30 };
  });
  let saved = await f.schedule({ channels: ['facebook', 'instagram'], imageUrl: 'https://admin.rayanfm.net/media/post.jpg' });
  await f.center.tick(f.env);
  saved = await f.center.get(f.env, saved.id);
  const oldIds = saved.deliveries.map(delivery => delivery.id);
  saved = await f.center.command(f.env, saved.id, 'cancel', { revision: saved.revision }, actor);
  const oldAuditCount = f.auditCount();
  saved = await f.center.command(f.env, saved.id, 'return', { revision: saved.revision }, actor);
  assert.equal(saved.state, 'draft'); assert.equal(saved.scheduledAt, null); assert.deepEqual(saved.deliveries, []);
  assert.equal(f.auditCount(), oldAuditCount + 1);
  const history = f.sqlite.prepare('SELECT * FROM cms_publishing_delivery_history ORDER BY id').all();
  assert.deepEqual(history.map(row => row.id).sort(), [...oldIds].sort());
  assert.ok(history.every(row => row.post_id === saved.id && row.actor === actor && row.revision === saved.revision));
  const previousInstagram = history.map(row => JSON.parse(row.snapshot_json)).find(row => row.channel === 'instagram');
  assert.equal(previousInstagram.container_id, 'old-instagram-container'); assert.equal(previousInstagram.attempts, 1);
  assert.equal(previousInstagram.status, 'cancelled'); assert.equal(f.deliveryCount(), 0);
  saved = await f.center.update(f.env, saved.id, draft({ title: 'Edited after cancellation', channels: ['instagram'],
    imageUrl: saved.imageUrl, instagramCaption: 'The new reviewed caption.', revision: saved.revision }), actor);
  saved = await f.center.command(f.env, saved.id, 'submit', { revision: saved.revision }, actor);
  saved = await f.center.command(f.env, saved.id, 'approve', { revision: saved.revision }, actor);
  saved = await f.center.command(f.env, saved.id, 'schedule', { revision: saved.revision }, actor);
  assert.equal(saved.deliveries.length, 1); assert.equal(saved.deliveries[0].channel, 'instagram');
  assert.equal(oldIds.includes(saved.deliveries[0].id), false); assert.equal(saved.deliveries[0].containerId, null);
  f.setDeliver(async (_env, post, delivery) => {
    assert.equal(post.instagramCaption, 'The new reviewed caption.'); assert.equal(delivery.containerId, null);
    return { status: 'published', externalId: 'new-instagram-publication' };
  });
  await f.center.tick(f.env);
  assert.equal((await f.center.get(f.env, saved.id)).deliveries[0].status, 'published');
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_delivery_history').get().n, 2);
  const preservedIds = f.sqlite.prepare('SELECT DISTINCT delivery_id FROM cms_publishing_audit WHERE delivery_id IS NOT NULL').all().map(row => row.delivery_id);
  assert.ok(oldIds.every(id => preservedIds.includes(id)), 'Old delivery audit references remain resolvable through history IDs');
});

test('automatic deadline cancellation can return to draft but preserves the old removal policy until explicitly replaced', async t => {
  const f = fixture(); t.after(f.close);
  const deadline = new Date(clock + 60000).toISOString();
  let saved = await f.schedule({ removeAt: deadline });
  f.advance(60000); await f.center.expire(f.env);
  saved = await f.center.get(f.env, saved.id);
  assert.equal(saved.state, 'scheduled'); assert.equal(saved.deliveries[0].status, 'cancelled');
  saved = await f.center.command(f.env, saved.id, 'return', { revision: saved.revision }, actor);
  assert.equal(saved.state, 'draft'); assert.equal(saved.removeAt, deadline); assert.equal(saved.scheduledAt, null);
  saved = await f.center.command(f.env, saved.id, 'submit', { revision: saved.revision }, actor);
  saved = await f.center.command(f.env, saved.id, 'approve', { revision: saved.revision }, actor);
  await assert.rejects(f.center.command(f.env, saved.id, 'schedule', { revision: saved.revision }, actor), errorCode('invalid_expiry'));
  saved = await f.center.command(f.env, saved.id, 'return', { revision: saved.revision }, actor);
  saved = await f.center.update(f.env, saved.id, draft({ revision: saved.revision, removeAt: null }), actor);
  saved = await f.center.command(f.env, saved.id, 'submit', { revision: saved.revision }, actor);
  saved = await f.center.command(f.env, saved.id, 'approve', { revision: saved.revision }, actor);
  saved = await f.center.command(f.env, saved.id, 'schedule', { revision: saved.revision }, actor);
  await f.center.tick(f.env);
  assert.equal((await f.center.get(f.env, saved.id)).deliveries[0].status, 'published');
});

test('soft deletion separates Trash from saved posts and restoring never resumes a cancelled job', async t => {
  const f = fixture(); t.after(f.close);
  let saved = await f.schedule({}, new Date(clock + 60000).toISOString());
  saved = await f.center.command(f.env, saved.id, 'cancel', { revision: saved.revision }, actor);
  saved = await f.center.command(f.env, saved.id, 'delete', { revision: saved.revision }, actor);
  assert.equal(saved.deletedAt, new Date(clock).toISOString());
  assert.equal((await f.center.list(f.env)).total, 0);
  assert.equal((await f.center.list(f.env, { deleted: true })).posts[0].id, saved.id);
  assert.equal((await f.center.get(f.env, saved.id)).body, saved.body);
  for (const action of ['return', 'delete', 'submit', 'approve', 'schedule', 'cancel', 'retry', 'expiry', 'retry-removal']) {
    await assert.rejects(f.center.command(f.env, saved.id, action, { revision: saved.revision }, actor), errorCode('deleted', 409));
  }
  await assert.rejects(f.center.update(f.env, saved.id, draft({ revision: saved.revision }), actor), errorCode('deleted', 409));
  saved = await f.center.command(f.env, saved.id, 'restore', { revision: saved.revision }, actor);
  assert.equal(saved.state, 'cancelled'); assert.equal(saved.deletedAt, null);
  assert.equal(saved.deliveries[0].status, 'cancelled'); assert.equal((await f.center.list(f.env)).total, 1);
  assert.equal((await f.center.list(f.env, { deleted: true })).total, 0);
  f.advance(60000); await f.center.tick(f.env); assert.equal(f.calls.length, 0);
  assert.equal((await f.center.publicList(f.env)).total, 0);
  for (const deleted of ['true', 1, null]) await assert.rejects(f.center.list(f.env, { deleted }), errorCode('invalid_deleted_filter'));
});

test('published or uncertain posts cannot be reopened or soft deleted', async t => {
  const f = fixture(); t.after(f.close);
  const published = await f.schedule(); await f.center.tick(f.env);
  f.setDeliver(async () => { const cause = new CmsError('publishing_delivery_uncertain', 502); cause.ambiguous = true; throw cause; });
  const uncertain = await f.schedule({ slug: 'uncertain-post', channels: ['facebook'] }); await f.center.tick(f.env);
  for (const post of [published, uncertain]) for (const action of ['return', 'delete']) {
    const count = f.auditCount();
    await assert.rejects(f.center.command(f.env, post.id, action, { revision: post.revision }, actor), errorCode('revision_conflict', 409));
    assert.equal(f.auditCount(), count);
  }
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_delivery_history').get().n, 0);
  assert.equal((await f.center.publicGet(f.env, published.slug)).body, published.body);
});

test('Unpublish hides immediately, confirms each removal, and archives complete receipts before a fresh approved publication', async t => {
  const f = fixture(); t.after(f.close);
  let saved = await f.schedule({ channels: ['website', 'facebook', 'instagram'], imageUrl: 'https://admin.rayanfm.net/media/shared.jpg' });
  await f.center.tick(f.env); saved = await f.center.get(f.env, saved.id);
  const oldJobs = f.sqlite.prepare('SELECT * FROM cms_publishing_deliveries WHERE post_id=? ORDER BY id').all(saved.id);
  const priorRevision = saved.revision, publishCalls = f.calls.length;
  saved = await f.center.command(f.env, saved.id, 'unpublish', { revision: saved.revision }, actor);
  assert.equal(saved.revision, priorRevision + 1); assert.equal(saved.removeAt, new Date(clock).toISOString());
  assert.ok(saved.deliveries.every(job => job.status === 'published' && job.removalStatus === 'pending'));
  assert.equal(f.removalCalls.length, 0, 'The editorial command only queues durable removals');
  assert.deepEqual(await f.center.publicList(f.env), { posts: [], total: 0, nextOffset: null });
  await assert.rejects(f.center.publicGet(f.env, saved.slug), errorCode('expired', 410));
  for (const action of ['return', 'delete']) await assert.rejects(f.center.command(f.env, saved.id, action,
    { revision: saved.revision }, actor), errorCode('revision_conflict', 409));
  await assert.rejects(f.center.command(f.env, saved.id, 'expiry', { revision: saved.revision, removeAt: null }, actor), errorCode('revision_conflict', 409));
  await assert.rejects(f.center.command(f.env, saved.id, 'unpublish', { revision: priorRevision }, actor), errorCode('revision_conflict', 409));
  const count = f.auditCount();
  f.sqlite.prepare('UPDATE cms_publishing_removals SET attempts=2 WHERE delivery_id=?').run(oldJobs[0].id);
  const unchanged = await f.center.command(f.env, saved.id, 'unpublish', { revision: saved.revision }, actor);
  assert.equal(unchanged.revision, saved.revision); assert.equal(f.auditCount(), count);
  assert.equal(unchanged.deliveries.find(job => job.id === oldJobs[0].id).removalAttempts, 2);
  f.env.CMS_PUBLISHING_ENABLED = 'false'; await f.center.tick(f.env); await f.center.expire(f.env);
  saved = await f.center.get(f.env, saved.id);
  assert.ok(saved.deliveries.every(job => job.removalStatus === 'removed' && job.removedAt));
  assert.equal(f.removalCalls.length, 2); assert.equal(f.calls.length, publishCalls);
  const oldRemovals = f.sqlite.prepare('SELECT * FROM cms_publishing_removals ORDER BY delivery_id').all();
  const auditBeforeReturn = f.auditCount(); f.failHistory(true);
  await assert.rejects(f.center.command(f.env, saved.id, 'return', { revision: saved.revision }, actor), errorCode('storage_unavailable', 503));
  f.failHistory(false);
  assert.equal(f.auditCount(), auditBeforeReturn); assert.equal(f.deliveryCount(), 3);
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM cms_publishing_removals ORDER BY delivery_id').all(), oldRemovals);
  saved = await f.center.command(f.env, saved.id, 'return', { revision: saved.revision }, actor);
  assert.equal(saved.state, 'draft'); assert.equal(saved.scheduledAt, null); assert.equal(saved.removeAt, new Date(clock).toISOString());
  assert.deepEqual(saved.deliveries, []);
  const history = f.sqlite.prepare('SELECT * FROM cms_publishing_delivery_history ORDER BY id').all();
  assert.equal(history.length, 3);
  for (const archived of history) {
    const snapshot = JSON.parse(archived.snapshot_json), original = oldJobs.find(job => job.id === archived.id);
    const { removal, ...originalDelivery } = snapshot;
    assert.deepEqual(originalDelivery, { ...original });
    assert.deepEqual(removal, { ...oldRemovals.find(row => row.delivery_id === original.id) });
    assert.equal(archived.revision, saved.revision); assert.equal(archived.actor, actor);
  }
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_removals').get().n, 0);
  assert.equal(f.sqlite.prepare('SELECT value FROM unrelated').get().value, 'preserved');
  f.env.CMS_PUBLISHING_ENABLED = 'true';
  saved = await f.center.update(f.env, saved.id, draft({ revision: saved.revision, title: 'Revised after removal', removeAt: null }), actor);
  saved = await f.center.command(f.env, saved.id, 'submit', { revision: saved.revision }, actor);
  saved = await f.center.command(f.env, saved.id, 'approve', { revision: saved.revision }, actor);
  saved = await f.center.command(f.env, saved.id, 'schedule', { revision: saved.revision }, actor);
  assert.equal(saved.deliveries.length, 1); assert.equal(saved.deliveries[0].channel, 'website');
  assert.equal(oldJobs.some(job => job.id === saved.deliveries[0].id), false);
  await f.center.tick(f.env);
  assert.equal((await f.center.publicGet(f.env, saved.slug)).title, 'Revised after removal');
  assert.equal(f.calls.length, publishCalls, 'Removed social channels are never posted again');
  const referenced = f.sqlite.prepare('SELECT DISTINCT delivery_id FROM cms_publishing_audit WHERE delivery_id IS NOT NULL').all().map(row => row.delivery_id);
  assert.ok(oldJobs.every(job => referenced.includes(job.id)), 'Prior audit delivery references resolve through the retained history');
});

test('partial publication cancels unfinished channels and permits Trash and restore only after confirmed removal', async t => {
  const f = fixture(); t.after(f.close);
  f.setDeliver(async (_env, _post, job) => {
    if (job.channel === 'facebook') throw new CmsError('publishing_permission_denied', 403);
    return { status: 'waiting', containerId: 'retained-unpublished-container', delaySeconds: 30 };
  });
  let saved = await f.schedule({ channels: ['website', 'facebook', 'instagram'], imageUrl: 'https://admin.rayanfm.net/media/shared.jpg' });
  await f.center.tick(f.env); saved = await f.center.get(f.env, saved.id);
  f.removalReadiness.facebook.configured = false; f.removalReadiness.instagram.configured = false;
  saved = await f.center.command(f.env, saved.id, 'unpublish', { revision: saved.revision }, actor);
  assert.deepEqual(saved.deliveries.map(job => job.status), ['published', 'cancelled', 'cancelled']);
  assert.deepEqual(saved.deliveries.map(job => job.removalStatus), ['pending', 'none', 'none']);
  await assert.rejects(f.center.command(f.env, saved.id, 'delete', { revision: saved.revision }, actor), errorCode('revision_conflict', 409));
  await f.center.expire(f.env);
  saved = await f.center.command(f.env, saved.id, 'delete', { revision: saved.revision }, actor);
  assert.ok(saved.deletedAt); assert.equal((await f.center.list(f.env, { deleted: true })).total, 1);
  await assert.rejects(f.center.command(f.env, saved.id, 'unpublish', { revision: saved.revision }, actor), errorCode('deleted', 409));
  saved = await f.center.command(f.env, saved.id, 'restore', { revision: saved.revision }, actor);
  assert.equal(saved.state, 'cancelled'); assert.equal(saved.deliveries[0].removalStatus, 'removed');
  await f.center.tick(f.env); await f.center.expire(f.env);
  assert.equal(f.calls.length, 2); assert.equal(f.removalCalls.length, 0);
  saved = await f.center.command(f.env, saved.id, 'return', { revision: saved.revision }, actor);
  const history = f.sqlite.prepare('SELECT snapshot_json FROM cms_publishing_delivery_history').all().map(row => JSON.parse(row.snapshot_json));
  assert.equal(history.find(row => row.channel === 'instagram').container_id, 'retained-unpublished-container');
  assert.equal(history.find(row => row.channel === 'instagram').removal, null);
  assert.equal(saved.deliveries.length, 0); assert.equal((await f.center.publicList(f.env)).total, 0);
});

test('Unpublish fails closed without removal capability and explicit supported retry preserves failed removal evidence', async t => {
  const f = fixture(); t.after(f.close);
  let saved = await f.schedule({ channels: ['website', 'facebook'] }); await f.center.tick(f.env);
  const count = f.auditCount();
  f.removalReadiness.facebook.configured = false;
  await assert.rejects(f.center.command(f.env, saved.id, 'unpublish', { revision: saved.revision }, actor), errorCode('expiry_channel_not_configured', 409));
  assert.equal(f.auditCount(), count); assert.equal((await f.center.get(f.env, saved.id)).removeAt, null);
  assert.equal((await f.center.publicList(f.env)).total, 1);
  f.removalReadiness.facebook.configured = true; f.env.CMS_EXPIRY_ENABLED = 'false';
  await assert.rejects(f.center.command(f.env, saved.id, 'unpublish', { revision: saved.revision }, actor), errorCode('expiry_channel_not_configured', 409));
  f.env.CMS_EXPIRY_ENABLED = 'true';
  saved = await f.center.command(f.env, saved.id, 'unpublish', { revision: saved.revision }, actor);
  f.setRemove(async () => { throw new CmsError('publishing_removal_media_unsupported', 400); });
  await f.center.expire(f.env); saved = await f.center.get(f.env, saved.id);
  assert.deepEqual(saved.deliveries.map(job => job.removalStatus), ['removed', 'manual_required']);
  for (const action of ['return', 'delete']) await assert.rejects(f.center.command(f.env, saved.id, action,
    { revision: saved.revision }, actor), errorCode('revision_conflict', 409));
  f.removalReadiness.facebook.configured = false;
  await assert.rejects(f.center.command(f.env, saved.id, 'unpublish', { revision: saved.revision }, actor), errorCode('expiry_channel_not_configured', 409));
  f.removalReadiness.facebook.configured = true;
  const websiteRemoval = f.sqlite.prepare("SELECT r.* FROM cms_publishing_removals r JOIN cms_publishing_deliveries d ON d.id=r.delivery_id WHERE d.channel='website'").get();
  saved = await f.center.command(f.env, saved.id, 'unpublish', { revision: saved.revision }, actor);
  assert.equal(saved.deliveries[1].removalStatus, 'pending'); assert.equal(saved.deliveries[1].removalAttempts, 1);
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM cms_publishing_removals WHERE delivery_id=?').get(websiteRemoval.delivery_id), websiteRemoval);
  f.setRemove(async () => ({ removed: true })); await f.center.expire(f.env);
  saved = await f.center.get(f.env, saved.id);
  assert.equal(saved.deliveries[1].removalAttempts, 2); assert.equal(saved.deliveries[1].removalStatus, 'removed');
  assert.equal(f.removalCalls.length, 2); assert.equal(f.calls.length, 1);
});

test('Unpublish cannot cross active publication/removal leases or retry an uncertain removal', async t => {
  const f = fixture(); t.after(f.close);
  let saved = await f.schedule({ channels: ['website', 'facebook'] });
  let releasePublication, publicationStarted;
  const publicationReady = new Promise(resolve => { publicationStarted = resolve; });
  f.setDeliver(async () => { publicationStarted(); return new Promise(resolve => { releasePublication = resolve; }); });
  const tick = f.center.tick(f.env); await publicationReady;
  const count = f.auditCount();
  await assert.rejects(f.center.command(f.env, saved.id, 'unpublish', { revision: saved.revision }, actor), errorCode('revision_conflict', 409));
  assert.equal(f.auditCount(), count); assert.equal((await f.center.get(f.env, saved.id)).removeAt, null);
  releasePublication({ status: 'published', externalId: 'confirmed-facebook' }); await tick;
  saved = await f.center.command(f.env, saved.id, 'unpublish', { revision: saved.revision }, actor);
  let releaseRemoval, removalStarted;
  const removalReady = new Promise(resolve => { removalStarted = resolve; });
  f.setRemove(async () => { removalStarted(); return new Promise(resolve => { releaseRemoval = resolve; }); });
  const cleanup = f.center.expire(f.env); await removalReady;
  for (const action of ['unpublish', 'return', 'delete']) await assert.rejects(f.center.command(f.env, saved.id, action,
    { revision: saved.revision }, actor), errorCode('revision_conflict', 409));
  releaseRemoval({ removed: false }); await cleanup;
  saved = await f.center.get(f.env, saved.id);
  assert.equal(saved.deliveries[1].removalStatus, 'uncertain');
  for (const action of ['unpublish', 'return', 'delete', 'retry-removal']) await assert.rejects(f.center.command(f.env, saved.id, action,
    { revision: saved.revision }, actor), errorCode('revision_conflict', 409));
  await f.center.expire(f.env); assert.equal(f.removalCalls.length, 1);
});

test('Unpublish mutation rollback and concurrent revision guards cannot hide or delete content without its audit', async t => {
  const f = fixture(); t.after(f.close);
  const saved = await f.schedule(); await f.center.tick(f.env);
  const count = f.auditCount(); f.failAudit(true);
  await assert.rejects(f.center.command(f.env, saved.id, 'unpublish', { revision: saved.revision }, actor), errorCode('storage_unavailable', 503));
  f.failAudit(false);
  assert.equal((await f.center.get(f.env, saved.id)).removeAt, null); assert.equal(f.auditCount(), count);
  assert.equal((await f.center.publicList(f.env)).total, 1);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_removals').get().n, 0);
  const results = await Promise.allSettled([1, 2].map(() => f.center.command(f.env, saved.id, 'unpublish', { revision: saved.revision }, actor)));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.ok(errorCode('revision_conflict', 409)(results.find(result => result.status === 'rejected').reason));
  assert.equal(f.auditCount(), count + 1);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_removals').get().n, 1);
});

test('a channel that finishes publishing during Unpublish readiness must be reloaded and checked before removal is promised', async t => {
  const f = fixture(); t.after(f.close);
  f.setDeliver(async () => { throw new CmsError('publishing_permission_denied', 403); });
  const saved = await f.schedule({ channels: ['website', 'facebook'] }); await f.center.tick(f.env);
  f.sqlite.prepare("UPDATE cms_publishing_deliveries SET status='queued',error_code=NULL WHERE post_id=? AND channel='facebook'").run(saved.id);
  f.removalReadiness.facebook.configured = false;
  let raced = false;
  f.provider.removalStatus = () => {
    if (!raced) {
      raced = true;
      f.sqlite.prepare("UPDATE cms_publishing_deliveries SET status='published',external_id='racing-facebook-receipt',published_at=? WHERE post_id=? AND channel='facebook'").run(clock, saved.id);
    }
    return f.removalReadiness;
  };
  const count = f.auditCount();
  await assert.rejects(f.center.command(f.env, saved.id, 'unpublish', { revision: saved.revision }, actor), errorCode('revision_conflict', 409));
  assert.equal(f.auditCount(), count); assert.equal((await f.center.get(f.env, saved.id)).removeAt, null);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_removals').get().n, 0);
  await assert.rejects(f.center.command(f.env, saved.id, 'unpublish', { revision: saved.revision }, actor), errorCode('expiry_channel_not_configured', 409));
});

test('cancelled rows retaining any publication evidence or removal history cannot be reused', async t => {
  const f = fixture(); t.after(f.close);
  for (const evidence of ['external-id', 'published-at', 'removal-row']) {
    let saved = await f.schedule({ slug: `cancelled-${evidence}` });
    saved = await f.center.command(f.env, saved.id, 'cancel', { revision: saved.revision }, actor);
    if (evidence === 'external-id') f.sqlite.prepare("UPDATE cms_publishing_deliveries SET external_id='possibly-published' WHERE post_id=?").run(saved.id);
    else if (evidence === 'published-at') f.sqlite.prepare('UPDATE cms_publishing_deliveries SET published_at=? WHERE post_id=?').run(clock, saved.id);
    else f.sqlite.prepare(`INSERT INTO cms_publishing_removals(delivery_id,due_at,status,next_attempt_at,created_at,updated_at,mutation_token)
      VALUES(?,?,'cancelled',?,?,?,'old-removal')`).run(saved.deliveries[0].id, clock + 60000, clock + 60000, clock, clock);
    for (const action of ['return', 'delete']) await assert.rejects(f.center.command(f.env, saved.id, action, { revision: saved.revision }, actor), errorCode('revision_conflict', 409));
    assert.equal((await f.center.get(f.env, saved.id)).state, 'cancelled');
  }
});

test('concurrent returns have one winner and snapshot each old cancelled job once', async t => {
  const f = fixture(); t.after(f.close);
  let saved = await f.schedule(); saved = await f.center.command(f.env, saved.id, 'cancel', { revision: saved.revision }, actor);
  const count = f.auditCount();
  const results = await Promise.allSettled([1, 2].map(() => f.center.command(f.env, saved.id, 'return', { revision: saved.revision }, actor)));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'publishing_revision_conflict');
  assert.equal(f.auditCount(), count + 1); assert.equal(f.deliveryCount(), 0);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_delivery_history').get().n, 1);
});

test('a failed history snapshot rolls back approval reset, audit and safe-job cleanup together', async t => {
  const f = fixture(); t.after(f.close);
  let saved = await f.schedule(); saved = await f.center.command(f.env, saved.id, 'cancel', { revision: saved.revision }, actor);
  const count = f.auditCount(); f.failHistory(true);
  await assert.rejects(f.center.command(f.env, saved.id, 'return', { revision: saved.revision }, actor), errorCode('storage_unavailable', 503));
  f.failHistory(false);
  const current = await f.center.get(f.env, saved.id);
  assert.equal(current.state, 'cancelled'); assert.equal(current.revision, saved.revision);
  assert.equal(f.auditCount(), count); assert.equal(f.deliveryCount(), 1);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_delivery_history').get().n, 0);
});

test('archived rows are defensively excluded from public pages and background publication or removal', async t => {
  const f = fixture(); t.after(f.close);
  const published = await f.schedule({ removeAt: new Date(clock + 60000).toISOString() }); await f.center.tick(f.env);
  const queued = await f.schedule({ slug: 'archived-queued', channels: ['facebook'] });
  // The API forbids archiving these states; still defend against legacy/manual rows.
  f.sqlite.prepare('UPDATE cms_publishing_posts SET deleted_at=? WHERE id IN (?,?)').run(clock, published.id, queued.id);
  assert.deepEqual(await f.center.publicList(f.env), { posts: [], total: 0, nextOffset: null });
  await assert.rejects(f.center.publicGet(f.env, published.slug), errorCode('not_found', 404));
  await f.center.tick(f.env); f.advance(60000); await f.center.expire(f.env);
  assert.equal(f.calls.length, 0); assert.equal(f.removalCalls.length, 0);
  assert.equal((await f.center.get(f.env, published.id)).deliveries[0].removalStatus, 'pending');
  assert.equal((await f.center.get(f.env, queued.id)).deliveries[0].status, 'queued');
});

test('unconfigured storage and unrelated database errors retain distinct sanitized readiness reasons', async t => {
  const f = fixture(); t.after(f.close);
  const absent = await f.center.status({ CMS_PUBLISHING_ENABLED: 'true' });
  assert.deepEqual(absent.storage, { ready: false, reason: 'not_configured' });
  assert.equal(absent.enabled, false);
  assert.ok(Object.values(absent.channels).every(channel => !channel.configured));
  assert.equal(f.queries.length, 0);
  for (const message of ['private database connection failed', 'no such table: unrelated_table']) {
    const env = { ...f.env, CMS_DB: { ...f.env.CMS_DB, prepare() { throw new Error(message); } } };
    const status = await f.center.status(env);
    assert.deepEqual(status.storage, { ready: false, reason: 'unavailable' });
    assert.equal(status.enabled, false);
    assert.ok(Object.values(status.channels).every(channel => !channel.configured));
    await assert.rejects(f.center.list(env), errorCode('storage_unavailable', 503));
    assert.equal(JSON.stringify(status).includes(message), false);
  }
  const wrapped = { ...f.env, CMS_DB: { ...f.env.CMS_DB, prepare() {
    throw new Error('private D1 request diagnostic', { cause: new Error('D1_ERROR: no such table: cms_publishing_audit: SQLITE_ERROR') });
  } } };
  assert.deepEqual((await f.center.status(wrapped)).storage, { ready: false, reason: 'migration_required' });
  await assert.rejects(f.center.list(wrapped), errorCode('setup_required', 503));
});

test('a stalled schema probe has a bounded readiness deadline and cannot activate delivery', async t => {
  const f = fixture(); t.after(f.close);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const env = { ...f.env, CMS_DB: { ...f.env.CMS_DB, prepare: () => ({ first: () => new Promise(() => {}) }) } };
  const pending = f.center.status(env);
  await Promise.resolve();
  t.mock.timers.tick(3000);
  const status = await pending;
  assert.deepEqual(status.storage, { ready: false, reason: 'unavailable' });
  assert.equal(status.enabled, false);
  assert.ok(Object.values(status.channels).every(channel => !channel.configured));
  assert.equal(f.calls.length, 0);
});

test('publishing migration is additive and validates durable delivery states and uniqueness', async t => {
  const f = fixture(); t.after(f.close);
  assert.equal(f.sqlite.prepare('SELECT value FROM unrelated').get().value, 'preserved');
  const post = await f.schedule();
  assert.equal(post.deliveries.length, 1);
  assert.throws(() => f.sqlite.prepare("UPDATE cms_publishing_deliveries SET status='sent-twice'").run());
  assert.throws(() => f.sqlite.prepare("UPDATE cms_publishing_posts SET state='published'").run());
  assert.throws(() => f.sqlite.prepare(`INSERT INTO cms_publishing_deliveries(id,post_id,channel,next_attempt_at,created_at,updated_at,mutation_token)
    VALUES('duplicate',?,'website',?,?,?,'duplicate')`).run(post.id, clock, clock, clock));
});

test('drafts are private, typed content with no generated audience or provider identifiers', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.create({ summary: 'Summary', author: 'Station editor', facebookCaption: 'Private Facebook variant' });
  assert.equal(post.revision, 1); assert.equal(post.state, 'draft');
  assert.equal(post.author, 'Station editor'); assert.deepEqual(post.deliveries, []);
  assert.equal(f.auditCount(), 1); assert.equal(f.calls.length, 0);
  assert.deepEqual(await f.center.publicList(f.env), { posts: [], total: 0, nextOffset: null });
  await assert.rejects(f.center.publicGet(f.env, post.slug), errorCode('not_found', 404));
  await assert.rejects(f.center.get(f.env, 'missing'), errorCode('not_found', 404));
});

test('strict validation rejects unknown fields, unsafe images, duplicate channels and oversized copy before storage', async t => {
  const f = fixture(); t.after(f.close);
  for (const input of [
    { title: '' }, { title: 'x'.repeat(181) }, { body: 'x'.repeat(20001) }, { summary: 'x'.repeat(321) },
    { author: 'x'.repeat(121) }, { facebookCaption: 'x'.repeat(5001) }, { instagramCaption: 'x'.repeat(2201) },
    { slug: '../escape' }, { slug: 'Bad Slug' }, { channels: [] }, { channels: ['website', 'website'] }, { channels: ['messenger'] },
    { state: 'approved' }, { revision: 1 }, { body: 'bad\u0000content' },
    { imageUrl: 'https://attacker.test/media/test.jpg' }, { imageUrl: 'http://admin.rayanfm.net/media/test.jpg' },
    { imageUrl: 'https://secret@admin.rayanfm.net/media/test.jpg' }, { imageUrl: 'https://admin.rayanfm.net/media/test.jpg?token=secret' },
    { imageUrl: 'https://admin.rayanfm.net:8443/media/test.jpg' }, { imageUrl: 'https://admin.rayanfm.net/private/test.jpg' },
    { imageUrl: 'https://admin.rayanfm.net/media/test.JPG' }, { imageUrl: `https://admin.rayanfm.net/media/${'a'.repeat(101)}.jpg` },
    { channels: ['instagram'] }, { channels: ['instagram'], imageUrl: 'https://admin.rayanfm.net/media/test.webp' },
  ]) await assert.rejects(f.create(input), error => error instanceof CmsError && error.status === 400);
  assert.equal(f.auditCount(), 0); assert.equal(f.deliveryCount(), 0); assert.equal(f.calls.length, 0);
  const valid = await f.create({ channels: ['instagram'], imageUrl: 'https://admin.rayanfm.net/media/test.jpeg' });
  assert.equal(valid.imageUrl, 'https://admin.rayanfm.net/media/test.jpeg');
});

test('social caption fallback is validated before review and explicit shorter variants remain unchanged', async t => {
  const f = fixture(); t.after(f.close);
  for (const [channel, max] of [['facebook', 5000], ['instagram', 2200]]) {
    let post = await f.create({ slug: channel + '-long-body', channels: [channel], body: 'x'.repeat(max), imageUrl: 'https://admin.rayanfm.net/media/post.jpg' });
    const count = f.auditCount();
    await assert.rejects(f.center.command(f.env, post.id, 'submit', { revision: post.revision }, actor), errorCode(channel + '_caption_too_long'));
    assert.equal(f.auditCount(), count);
    const field = channel === 'facebook' ? 'facebookCaption' : 'instagramCaption';
    post = await f.center.update(f.env, post.id, draft({ slug: post.slug, channels: [channel], body: post.body,
      imageUrl: post.imageUrl, [field]: 'A concise reviewed caption.', revision: post.revision }), actor);
    post = await f.center.command(f.env, post.id, 'submit', { revision: post.revision }, actor);
    assert.equal(post.state, 'review'); assert.equal(post[field], 'A concise reviewed caption.');
    assert.equal(post.body.length, max, 'Long website/editorial copy is not silently truncated');
  }
});

test('review and scheduling validate the converted article-body caption at each channel limit', async t => {
  const f = fixture(); t.after(f.close);
  const markup = '[Read more](https://rayanfm.net/source/)';
  const plain = 'Read more (https://rayanfm.net/source/)';
  for (const [channel, maximum] of [['facebook', 5000], ['instagram', 2200]]) {
    const body = markup + 'x'.repeat(maximum - 3 - plain.length);
    let saved = await f.create({ title: 'T', slug: `${channel}-named-link-limit`, channels: [channel], summary: '', body,
      facebookCaption: '', instagramCaption: '', imageUrl: 'https://admin.rayanfm.net/media/post.jpg' });
    saved = await f.center.command(f.env, saved.id, 'submit', { revision: saved.revision }, actor);
    saved = await f.center.command(f.env, saved.id, 'approve', { revision: saved.revision }, actor);
    saved = await f.center.command(f.env, saved.id, 'schedule', { revision: saved.revision }, actor);
    assert.equal(saved.state, 'scheduled'); assert.equal(saved.body, body);
    const overflow = await f.create({ title: 'T', slug: `${channel}-named-link-overflow`, channels: [channel], summary: '', body: body + 'x',
      facebookCaption: '', instagramCaption: '', imageUrl: 'https://admin.rayanfm.net/media/post.jpg' });
    const count = f.auditCount();
    await assert.rejects(f.center.command(f.env, overflow.id, 'submit', { revision: overflow.revision }, actor), errorCode(`${channel}_caption_too_long`));
    assert.equal(f.auditCount(), count);
    assert.equal((await f.center.get(f.env, overflow.id)).state, 'draft');
  }
});

test('review validates expanded Unicode link destinations before approving a short article-body fallback', async t => {
  const f = fixture(); t.after(f.close);
  const body = `[تفاصيل](https://rayanfm.net/${'أ'.repeat(900)})`;
  assert.ok(body.length < 2200);
  for (const channel of ['facebook', 'instagram']) {
    const saved = await f.create({ title: 'T', slug: `${channel}-unicode-destination`, channels: [channel], body,
      imageUrl: 'https://admin.rayanfm.net/media/post.jpg' });
    const count = f.auditCount();
    await assert.rejects(f.center.command(f.env, saved.id, 'submit', { revision: saved.revision }, actor), errorCode(`${channel}_caption_too_long`));
    assert.equal(f.auditCount(), count);
    assert.equal((await f.center.get(f.env, saved.id)).state, 'draft');
  }
});

test('updates use saved revisions and approved content must return to draft before editing', async t => {
  const f = fixture(); t.after(f.close);
  let post = await f.create();
  post = await f.center.update(f.env, post.id, draft({ revision: post.revision, title: 'Updated programme' }), actor);
  assert.equal(post.revision, 2);
  const audit = f.auditCount();
  await assert.rejects(f.center.update(f.env, post.id, draft({ revision: 1 }), actor), errorCode('revision_conflict', 409));
  assert.equal(f.auditCount(), audit);
  post = await f.center.command(f.env, post.id, 'submit', { revision: post.revision }, actor);
  post = await f.center.command(f.env, post.id, 'approve', { revision: post.revision }, actor);
  await assert.rejects(f.center.update(f.env, post.id, draft({ revision: post.revision }), actor), errorCode('draft_required', 409));
  post = await f.center.command(f.env, post.id, 'return', { revision: post.revision }, actor);
  assert.equal(post.state, 'draft');
  assert.equal(f.sqlite.prepare('SELECT approved_revision FROM cms_publishing_posts WHERE id=?').get(post.id).approved_revision, null);
  await assert.rejects(f.center.command(f.env, post.id, 'schedule', { revision: post.revision }, actor), errorCode('invalid_transition', 409));
  const edited = await f.center.update(f.env, post.id, draft({ revision: post.revision, body: 'Reviewed again after this edit.' }), actor);
  assert.equal(edited.state, 'draft');
});

test('simultaneous approvals have one CAS winner and one audit event with no deliveries', async t => {
  const f = fixture(); t.after(f.close);
  let post = await f.create();
  post = await f.center.command(f.env, post.id, 'submit', { revision: post.revision }, actor);
  const count = f.auditCount();
  const results = await Promise.allSettled([1, 2].map(() => f.center.command(f.env, post.id, 'approve', { revision: post.revision }, actor)));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'publishing_revision_conflict');
  assert.equal(f.auditCount(), count + 1); assert.equal(f.deliveryCount(), 0);
});

test('audit failure rolls back the draft mutation instead of accepting an unaudited write', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.create();
  f.failAudit(true);
  await assert.rejects(f.center.update(f.env, post.id, draft({ revision: post.revision, title: 'Must roll back' }), actor), errorCode('storage_unavailable', 503));
  f.failAudit(false);
  const saved = await f.center.get(f.env, post.id);
  assert.equal(saved.title, post.title); assert.equal(saved.revision, post.revision); assert.equal(f.auditCount(), 1);
});

test('schedule checks the kill switch and individual configured channels before creating jobs', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.approve({ channels: ['website', 'facebook'] }), count = f.auditCount();
  for (const flag of [undefined, 'false', true]) {
    f.env.CMS_PUBLISHING_ENABLED = flag;
    await assert.rejects(f.center.command(f.env, post.id, 'schedule', { revision: post.revision }, actor), errorCode('disabled', 409));
  }
  f.env.CMS_PUBLISHING_ENABLED = 'true'; f.readiness.channels.facebook.configured = false;
  await assert.rejects(f.center.command(f.env, post.id, 'schedule', { revision: post.revision }, actor), errorCode('channel_not_configured', 409));
  assert.equal(f.auditCount(), count); assert.equal(f.deliveryCount(), 0);
  assert.deepEqual(await f.center.tick({ ...f.env, CMS_PUBLISHING_ENABLED: 'false' }), { processed: 0 });
});

test('schedule validates dates, tolerates current client latency, and does not duplicate jobs on a stale command', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.approve(), count = f.auditCount();
  for (const scheduledAt of ['invalid', '2026-02-31T12:00:00Z', new Date(clock - 60001).toISOString(), new Date(clock + 181 * 86400000).toISOString()]) {
    await assert.rejects(f.center.command(f.env, post.id, 'schedule', { revision: post.revision, scheduledAt }, actor), errorCode('invalid_schedule'));
  }
  assert.equal(f.auditCount(), count); assert.equal(f.deliveryCount(), 0);
  const scheduled = await f.center.command(f.env, post.id, 'schedule', { revision: post.revision, scheduledAt: new Date(clock - 1000).toISOString() }, actor);
  assert.equal(scheduled.scheduledAt, new Date(clock).toISOString()); assert.equal(f.deliveryCount(), 1);
  await assert.rejects(f.center.command(f.env, post.id, 'schedule', { revision: post.revision }, actor), errorCode('revision_conflict', 409));
  assert.equal(f.auditCount(), count + 1); assert.equal(f.deliveryCount(), 1);
});

test('schedule requires a matching approval revision as well as approved state', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.approve(), count = f.auditCount();
  f.sqlite.prepare('UPDATE cms_publishing_posts SET approved_revision=1 WHERE id=?').run(post.id);
  await assert.rejects(f.center.command(f.env, post.id, 'schedule', { revision: post.revision }, actor), errorCode('approval_required', 409));
  assert.equal(f.auditCount(), count); assert.equal(f.deliveryCount(), 0); assert.equal(f.calls.length, 0);
});

test('simultaneous schedule requests insert one unique job per approved channel', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.approve({ channels: ['website', 'facebook'] }), count = f.auditCount();
  const results = await Promise.allSettled([1, 2].map(() => f.center.command(f.env, post.id, 'schedule', { revision: post.revision }, actor)));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'publishing_revision_conflict');
  assert.equal(f.deliveryCount(), 2); assert.equal(f.auditCount(), count + 1); assert.equal(f.calls.length, 0);
});

test('future website publication remains private until due and returns a sanitized public snapshot', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.schedule({ facebookCaption: 'Private channel variant', instagramCaption: 'Private channel variant' }, new Date(clock + 60000).toISOString());
  assert.equal((await f.center.publicList(f.env)).posts.length, 0);
  assert.deepEqual(await f.center.tick(f.env), { processed: 0 });
  f.advance(60000);
  assert.deepEqual(await f.center.tick(f.env), { processed: 1 });
  const published = await f.center.publicGet(f.env, post.slug);
  assert.deepEqual(Object.keys(published).sort(), ['author', 'body', 'id', 'imageUrl', 'publicUrl', 'publishedAt', 'slug', 'sourceLanguage', 'summary', 'title', 'translation', 'updatedAt']);
  assert.equal(published.publicUrl, `https://rayanfm.net/news/${post.slug}/`);
  assert.equal(published.publishedAt, new Date(clock + 60000).toISOString());
  assert.equal(JSON.stringify(published).includes('Private channel variant'), false);
  assert.equal(f.calls.length, 0, 'Website publication is an atomic local operation, not a social request');
  assert.deepEqual(await f.center.tick(f.env), { processed: 0 });
});

test('concurrent ticks claim one social delivery and never issue a duplicate publish', async t => {
  const f = fixture(); t.after(f.close);
  let release, started;
  const ready = new Promise(resolve => { started = resolve; });
  f.setDeliver(() => new Promise(resolve => { release = resolve; started(); }));
  const post = await f.schedule({ channels: ['facebook'] });
  const first = f.center.tick(f.env);
  await ready;
  assert.equal(f.calls.length, 1);
  const second = await f.center.tick(f.env);
  assert.deepEqual(second, { processed: 0 });
  release({ status: 'published', externalId: 'facebook-post-1', publicUrl: 'https://www.facebook.com/post-1' });
  await first;
  assert.equal((await f.center.get(f.env, post.id)).deliveries[0].status, 'published');
  assert.equal(f.calls.length, 1);
});

test('channel failures remain independent and manual retry never resends already published channels', async t => {
  const f = fixture(); t.after(f.close);
  let failFacebook = true;
  f.setDeliver(async (_env, _post, delivery) => {
    if (delivery.channel === 'facebook' && failFacebook) throw new CmsError('publishing_permission_required', 403);
    return { status: 'published', externalId: delivery.channel + '-post-1' };
  });
  const post = await f.schedule({ channels: ['instagram', 'facebook', 'website'], imageUrl: 'https://admin.rayanfm.net/media/post.jpg' });
  assert.deepEqual(await f.center.tick(f.env), { processed: 3 });
  let saved = await f.center.get(f.env, post.id);
  assert.deepEqual(saved.deliveries.map(item => item.status), ['published', 'failed', 'published']);
  assert.equal((await f.center.publicList(f.env)).posts.length, 1);
  failFacebook = false;
  saved = await f.center.command(f.env, post.id, 'retry', { revision: saved.revision }, actor);
  assert.deepEqual(saved.deliveries.map(item => item.status), ['published', 'queued', 'published']);
  await f.center.tick(f.env);
  assert.deepEqual(f.calls.map(item => item.delivery.channel), ['facebook', 'instagram', 'facebook']);
});

test('Facebook cannot publish a website link until that website delivery was committed successfully', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.schedule({ channels: ['website', 'facebook', 'instagram'], imageUrl: 'https://admin.rayanfm.net/media/post.jpg' });
  f.failDelivery(post.deliveries.find(item => item.channel === 'website').id);
  await f.center.tick(f.env);
  const saved = await f.center.get(f.env, post.id);
  assert.deepEqual(saved.deliveries.map(item => item.status), ['uncertain', 'queued', 'published']);
  assert.deepEqual(f.calls.map(item => item.delivery.channel), ['instagram']);
  await f.center.tick(f.env);
  assert.deepEqual(f.calls.map(item => item.delivery.channel), ['instagram']);
  assert.equal((await f.center.publicList(f.env)).posts.length, 0);
});

test('an unknown POST outcome is uncertain, safely redacted, and cannot be retried or cancelled', async t => {
  const f = fixture(); t.after(f.close);
  f.setDeliver(async () => { const error = new CmsError('publishing_transport_unknown', 502); error.ambiguous = true; error.message = 'private-token secret provider body'; throw error; });
  const post = await f.schedule({ channels: ['facebook'] });
  await f.center.tick(f.env);
  const saved = await f.center.get(f.env, post.id);
  assert.equal(saved.deliveries[0].status, 'uncertain'); assert.equal(saved.deliveries[0].error, 'publishing_transport_unknown');
  assert.equal(JSON.stringify(saved).includes('private-token'), false);
  await assert.rejects(f.center.command(f.env, post.id, 'retry', { revision: saved.revision }, actor), errorCode('revision_conflict', 409));
  await assert.rejects(f.center.command(f.env, post.id, 'cancel', { revision: saved.revision }, actor), errorCode('revision_conflict', 409));
  await f.center.tick(f.env); assert.equal(f.calls.length, 1);
});

test('expired processing leases become uncertain instead of blindly replaying an interrupted publish', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.schedule({ channels: ['facebook'] });
  f.sqlite.prepare("UPDATE cms_publishing_deliveries SET status='processing',lease_token='lost-process',lease_until=?,attempts=1 WHERE post_id=?").run(clock - 1, post.id);
  await f.center.tick(f.env);
  const saved = await f.center.get(f.env, post.id);
  assert.equal(saved.deliveries[0].status, 'uncertain'); assert.equal(saved.deliveries[0].error, 'publishing_interrupted_delivery');
  assert.equal(f.calls.length, 0);
});

test('a late worker completion cannot overwrite an expired lease or publish the job again', async t => {
  const f = fixture(); t.after(f.close);
  let release, started;
  const ready = new Promise(resolve => { started = resolve; });
  f.setDeliver(() => new Promise(resolve => { release = resolve; started(); }));
  const post = await f.schedule({ channels: ['facebook'] });
  const active = f.center.tick(f.env);
  await ready;
  assert.equal(f.calls.length, 1);
  f.advance(121000);
  await f.center.tick(f.env);
  release({ status: 'published', externalId: 'accepted-after-lease-expiry' });
  await active;
  const saved = await f.center.get(f.env, post.id);
  assert.equal(saved.deliveries[0].status, 'uncertain'); assert.equal(saved.deliveries[0].externalId, null);
  await f.center.tick(f.env); assert.equal(f.calls.length, 1);
});

test('unrecognized provider success cannot become a confirmed published delivery', async t => {
  const f = fixture(); t.after(f.close);
  f.setDeliver(async () => ({ status: 'published' }));
  const post = await f.schedule({ channels: ['facebook'] });
  await f.center.tick(f.env);
  const saved = await f.center.get(f.env, post.id);
  assert.equal(saved.deliveries[0].status, 'uncertain');
  assert.equal(saved.deliveries[0].error, 'publishing_invalid_provider_result');
});

test('Instagram processing containers persist across ticks and are reused when publishing finishes', async t => {
  const f = fixture(); t.after(f.close);
  f.setDeliver(async (_env, _post, delivery) => delivery.containerId
    ? { status: 'published', externalId: 'instagram-post-1', containerId: delivery.containerId }
    : { status: 'waiting', containerId: 'instagram-container-1', delaySeconds: 30 });
  const post = await f.schedule({ channels: ['instagram'], imageUrl: 'https://admin.rayanfm.net/media/post.jpg' });
  await f.center.tick(f.env);
  assert.equal((await f.center.get(f.env, post.id)).deliveries[0].containerId, 'instagram-container-1');
  await f.center.tick(f.env); assert.equal(f.calls.length, 1);
  f.advance(30000); await f.center.tick(f.env);
  assert.equal(f.calls[1].delivery.containerId, 'instagram-container-1');
  assert.equal((await f.center.get(f.env, post.id)).deliveries[0].status, 'published');
});

test('explicit retry resets only a known rejected or unready Instagram container and its attempt budget', async t => {
  const f = fixture(); t.after(f.close);
  for (const code of ['publishing_container_rejected', 'publishing_container_not_ready', 'publishing_permission_denied']) {
    const post = await f.schedule({ slug: code.replaceAll('_', '-'), channels: ['instagram'], imageUrl: 'https://admin.rayanfm.net/media/post.jpg' });
    f.sqlite.prepare("UPDATE cms_publishing_deliveries SET status='failed',container_id='old-container',attempts=8,error_code=? WHERE post_id=?").run(code, post.id);
    const retried = await f.center.command(f.env, post.id, 'retry', { revision: post.revision }, actor);
    const job = retried.deliveries[0];
    assert.equal(job.status, 'queued');
    assert.equal(job.containerId, code === 'publishing_permission_denied' ? 'old-container' : null);
    assert.equal(job.attempts, code === 'publishing_permission_denied' ? 8 : 0);
  }
});

test('retrying a known failed channel leaves an uncertain channel untouched', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.schedule({ channels: ['facebook', 'instagram'], imageUrl: 'https://admin.rayanfm.net/media/post.jpg' });
  f.sqlite.prepare("UPDATE cms_publishing_deliveries SET status=CASE channel WHEN 'facebook' THEN 'failed' ELSE 'uncertain' END,error_code='publishing_provider_failed' WHERE post_id=?").run(post.id);
  const retried = await f.center.command(f.env, post.id, 'retry', { revision: post.revision }, actor);
  assert.deepEqual(retried.deliveries.map(item => item.status), ['queued', 'uncertain']);
});

test('queued jobs can be cancelled while active or published deliveries prevent cancellation', async t => {
  const f = fixture(); t.after(f.close);
  const queued = await f.schedule();
  const cancelled = await f.center.command(f.env, queued.id, 'cancel', { revision: queued.revision }, actor);
  assert.equal(cancelled.state, 'cancelled'); assert.equal(cancelled.deliveries[0].status, 'cancelled');
  assert.deepEqual(await f.center.tick(f.env), { processed: 0 });
  const published = await f.schedule({ slug: 'second-programme' });
  await f.center.tick(f.env);
  const count = f.auditCount();
  await assert.rejects(f.center.command(f.env, published.id, 'cancel', { revision: published.revision }, actor), errorCode('revision_conflict', 409));
  assert.equal(f.auditCount(), count);
});

test('cancellation loses atomically when a delivery already holds its processing lease', async t => {
  const f = fixture(); t.after(f.close);
  let release, started;
  const ready = new Promise(resolve => { started = resolve; });
  f.setDeliver(() => new Promise(resolve => { release = resolve; started(); }));
  const post = await f.schedule({ channels: ['facebook'] });
  const active = f.center.tick(f.env);
  await ready;
  const count = f.auditCount();
  await assert.rejects(f.center.command(f.env, post.id, 'cancel', { revision: post.revision }, actor), errorCode('revision_conflict', 409));
  assert.equal(f.auditCount(), count);
  release({ status: 'published', externalId: 'processing-completed' });
  await active;
  assert.equal((await f.center.get(f.env, post.id)).deliveries[0].status, 'published');
});

test('each tick bounds its due jobs to three with website ahead of social delivery', async t => {
  const f = fixture(); t.after(f.close);
  for (let index = 0; index < 6; index++) await f.schedule({ slug: `programme-${index}` });
  assert.deepEqual(await f.center.tick(f.env), { processed: 3 });
  assert.equal((await f.center.publicList(f.env)).posts.length, 3);
  assert.deepEqual(await f.center.tick(f.env), { processed: 3 });
});

test('expiry migration preserves previously published content, delivery history, audit and shared media', async t => {
  const f = fixture({ migrated: false }); t.after(f.close);
  f.sqlite.exec(migration);
  f.sqlite.exec(`CREATE TABLE cms_media(key TEXT PRIMARY KEY,bytes BLOB); INSERT INTO cms_media VALUES('shared-image',X'010203');
    INSERT INTO cms_publishing_posts(id,title,slug,body,channels_json,state,created_at,updated_at,updated_by,mutation_token)
      VALUES('old-post','Old publication','old-publication','Preserved original text.','["website"]','scheduled',1,1,'original-editor','old');
    INSERT INTO cms_publishing_deliveries(id,post_id,channel,status,next_attempt_at,published_at,created_at,updated_at,mutation_token)
      VALUES('old-delivery','old-post','website','published',1,1,1,1,'old');
    INSERT INTO cms_publishing_audit(id,post_id,revision,actor,action,at) VALUES('old-audit','old-post',1,'original-editor','published',1);`);
  f.sqlite.exec(expiryMigration);
  f.sqlite.exec(archiveMigration);
  f.sqlite.exec(translationMigration);
  const saved = await f.center.get(f.env, 'old-post');
  assert.equal(saved.deletedAt, null);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_delivery_history').get().n, 0);
  assert.equal(saved.removeAt, null); assert.equal(saved.deliveries[0].expiresAt, null); assert.equal(saved.deliveries[0].removalStatus, 'none');
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_removals').get().n, 0);
  f.advance(366 * 86400000); await f.center.expire(f.env);
  assert.equal((await f.center.publicGet(f.env, 'old-publication')).body, 'Preserved original text.');
  assert.equal(f.auditCount(), 1); assert.equal(f.deliveryCount(), 1);
  assert.equal(f.sqlite.prepare("SELECT hex(bytes) AS bytes FROM cms_media WHERE key='shared-image'").get().bytes, '010203');
});

test('fixed removal dates are optional, exclusive of unsupported TTL fields, validated and preserved by old draft clients', async t => {
  const f = fixture(); t.after(f.close);
  for (const removeAt of ['invalid', '2027-02-31T12:00:00Z', new Date(clock).toISOString(), new Date(clock - 1).toISOString(), new Date(clock + 366 * 86400000).toISOString(), 123]) {
    await assert.rejects(f.create({ removeAt }), errorCode('invalid_expiry'));
  }
  await assert.rejects(f.create({ ttlSeconds: 60 }), errorCode('invalid_input'));
  const deadline = new Date(clock + 86400000).toISOString();
  let saved = await f.create({ removeAt: deadline });
  saved = await f.center.update(f.env, saved.id, draft({ revision: saved.revision, title: 'Old client update' }), actor);
  assert.equal(saved.removeAt, deadline);
  saved = await f.center.command(f.env, saved.id, 'submit', { revision: saved.revision }, actor);
  saved = await f.center.command(f.env, saved.id, 'approve', { revision: saved.revision }, actor);
  assert.equal(saved.removeAt, deadline);
  await assert.rejects(f.center.update(f.env, saved.id, draft({ revision: saved.revision, removeAt: null }), actor), errorCode('draft_required', 409));
});

test('website content disappears at its exact fixed deadline before cleanup runs and is retained privately', async t => {
  const f = fixture(); t.after(f.close);
  const removeAt = new Date(clock + 60000).toISOString();
  const post = await f.schedule({ removeAt });
  await f.center.tick(f.env);
  let saved = await f.center.get(f.env, post.id);
  assert.equal(saved.deliveries[0].publishedAt, new Date(clock).toISOString());
  assert.equal(saved.deliveries[0].expiresAt, removeAt); assert.equal(saved.deliveries[0].removalStatus, 'pending');
  f.advance(59999); assert.equal((await f.center.publicList(f.env)).total, 1);
  f.advance(1);
  assert.deepEqual(await f.center.publicList(f.env), { posts: [], total: 0, nextOffset: null });
  await assert.rejects(f.center.publicGet(f.env, post.slug), errorCode('expired', 410));
  await assert.rejects(f.center.publicGet(f.env, 'unknown-article'), errorCode('not_found', 404));
  saved = await f.center.get(f.env, post.id);
  assert.equal(saved.body, post.body); assert.equal(saved.deliveries[0].removalStatus, 'pending');
  await f.center.expire(f.env);
  saved = await f.center.get(f.env, post.id);
  assert.equal(saved.deliveries[0].status, 'published'); assert.equal(saved.deliveries[0].removalStatus, 'removed');
  assert.equal(saved.deliveries[0].removedAt, removeAt); assert.equal(saved.deliveries[0].removalAttempts, 1);
  assert.equal(f.deliveryCount(), 1); assert.equal(f.calls.length, 0); assert.equal(f.removalCalls.length, 0);
});

test('expiry readiness is independent of publishing and unavailable social deletion prevents false promises', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.approve({ channels: ['facebook'], removeAt: new Date(clock + 60000).toISOString() });
  f.removalReadiness.facebook.configured = false;
  await assert.rejects(f.center.command(f.env, post.id, 'schedule', { revision: post.revision }, actor), errorCode('expiry_channel_not_configured', 409));
  assert.equal(f.deliveryCount(), 0);
  f.removalReadiness.facebook.configured = true; f.env.CMS_EXPIRY_ENABLED = 'false';
  await assert.rejects(f.center.command(f.env, post.id, 'schedule', { revision: post.revision }, actor), errorCode('expiry_channel_not_configured', 409));
  f.env.CMS_EXPIRY_ENABLED = 'true'; f.env.CMS_PUBLISHING_ENABLED = 'false';
  const status = await f.center.status(f.env);
  assert.equal(status.enabled, false); assert.equal(status.expiry.enabled, true);
});

test('all channels share the selected deadline despite different actual publication times', async t => {
  const f = fixture(); t.after(f.close);
  f.setDeliver(async (_env, _post, delivery) => delivery.channel === 'instagram' && !delivery.containerId
    ? { status: 'waiting', containerId: 'deferred-container', delaySeconds: 30 }
    : { status: 'published', externalId: delivery.channel + '-confirmed' });
  const removeAt = new Date(clock + 60000).toISOString();
  const post = await f.schedule({ channels: ['website', 'facebook', 'instagram'], imageUrl: 'https://admin.rayanfm.net/media/post.jpg', removeAt });
  await f.center.tick(f.env); f.advance(30000); await f.center.tick(f.env);
  const saved = await f.center.get(f.env, post.id);
  assert.equal(saved.deliveries[0].publishedAt, new Date(clock).toISOString());
  assert.equal(saved.deliveries[2].publishedAt, new Date(clock + 30000).toISOString());
  assert.ok(saved.deliveries.every(delivery => delivery.expiresAt === removeAt));
  f.advance(30000); await f.center.expire(f.env);
  assert.deepEqual(f.removalCalls.map(call => call.delivery.channel).sort(), ['facebook', 'instagram']);
  assert.ok((await f.center.get(f.env, post.id)).deliveries.every(delivery => delivery.removalStatus === 'removed'));
});

test('an existing publication can change or clear a future removal policy without reposting', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.schedule(); await f.center.tick(f.env);
  let saved = await f.center.command(f.env, post.id, 'expiry', { revision: post.revision, removeAt: new Date(clock + 60000).toISOString() }, actor);
  assert.equal(saved.revision, post.revision + 1); assert.equal(saved.deliveries[0].removalStatus, 'pending');
  const count = f.auditCount();
  await assert.rejects(f.center.command(f.env, post.id, 'expiry', { revision: post.revision, removeAt: null }, actor), errorCode('revision_conflict', 409));
  assert.equal(f.auditCount(), count);
  saved = await f.center.command(f.env, post.id, 'expiry', { revision: saved.revision, removeAt: null }, actor);
  assert.equal(saved.removeAt, null); assert.equal(saved.deliveries[0].expiresAt, null); assert.equal(saved.deliveries[0].removalStatus, 'cancelled');
  saved = await f.center.command(f.env, post.id, 'expiry', { revision: saved.revision, removeAt: new Date(clock + 120000).toISOString() }, actor);
  assert.equal(saved.deliveries[0].expiresAt, new Date(clock + 120000).toISOString());
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_removals').get().n, 1);
  assert.equal(f.deliveryCount(), 1); assert.equal(saved.deliveries[0].attempts, 1);
  await f.center.tick(f.env); assert.equal(f.calls.length, 0);
});

test('due or already started removals cannot be extended or disabled to resurrect website content', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.schedule({ removeAt: new Date(clock + 60000).toISOString() }); await f.center.tick(f.env);
  f.advance(60000);
  for (const removeAt of [null, new Date(clock + 120000).toISOString()]) {
    const count = f.auditCount();
    await assert.rejects(f.center.command(f.env, post.id, 'expiry', { revision: post.revision, removeAt }, actor), errorCode('revision_conflict', 409));
    assert.equal(f.auditCount(), count);
  }
  await f.center.expire(f.env);
  await assert.rejects(f.center.command(f.env, post.id, 'expiry', { revision: post.revision, removeAt: null }, actor), errorCode('revision_conflict', 409));
  await assert.rejects(f.center.publicGet(f.env, post.slug), errorCode('expired', 410));
});

test('expiry cancels late queued and waiting publications even while publishing is paused', async t => {
  const f = fixture(); t.after(f.close);
  f.setDeliver(async () => ({ status: 'waiting', containerId: 'unpublished-container', delaySeconds: 120 }));
  const removeAt = new Date(clock + 60000).toISOString();
  const waiting = await f.schedule({ channels: ['instagram'], imageUrl: 'https://admin.rayanfm.net/media/post.jpg', removeAt });
  await f.center.tick(f.env);
  const queued = await f.schedule({ slug: 'delayed-queue', removeAt });
  f.env.CMS_PUBLISHING_ENABLED = 'false'; f.advance(60000);
  await f.center.expire(f.env);
  assert.equal((await f.center.get(f.env, waiting.id)).deliveries[0].status, 'cancelled');
  assert.equal((await f.center.get(f.env, queued.id)).deliveries[0].status, 'cancelled');
  f.env.CMS_PUBLISHING_ENABLED = 'true'; await f.center.tick(f.env);
  assert.equal(f.calls.length, 1); assert.equal(f.removalCalls.length, 0);
});

test('scheduled publication time must precede its selected removal date', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.approve({ removeAt: new Date(clock + 60000).toISOString() });
  await assert.rejects(f.center.command(f.env, post.id, 'schedule', { revision: post.revision, scheduledAt: new Date(clock + 60000).toISOString() }, actor), errorCode('invalid_expiry'));
  assert.equal(f.deliveryCount(), 0);
});

test('cleanup continues with publishing paused, never repeats publication, and requires its own switch', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.schedule({ channels: ['facebook'], removeAt: new Date(clock + 60000).toISOString() }); await f.center.tick(f.env);
  f.env.CMS_PUBLISHING_ENABLED = 'false'; f.env.CMS_EXPIRY_ENABLED = 'false'; f.advance(60000);
  assert.deepEqual(await f.center.expire(f.env), { processed: 0 });
  f.env.CMS_EXPIRY_ENABLED = 'true'; assert.deepEqual(await f.center.expire(f.env), { processed: 1 });
  assert.equal(f.calls.length, 1); assert.equal(f.removalCalls.length, 1);
  assert.equal((await f.center.get(f.env, post.id)).deliveries[0].removalStatus, 'removed');
});

test('known deletion failures need explicit revision-aware retry and uncertain outcomes are never replayed', async t => {
  const f = fixture(); t.after(f.close);
  f.setRemove(async (_env, _post, delivery) => {
    const cause = new CmsError(delivery.channel === 'facebook' ? 'publishing_permission_denied' : 'publishing_removal_uncertain', 403);
    if (delivery.channel === 'instagram') cause.ambiguous = true;
    throw cause;
  });
  const post = await f.schedule({ channels: ['facebook', 'instagram'], imageUrl: 'https://admin.rayanfm.net/media/post.jpg', removeAt: new Date(clock + 60000).toISOString() });
  await f.center.tick(f.env); f.advance(60000); await f.center.expire(f.env);
  let saved = await f.center.get(f.env, post.id);
  assert.deepEqual(saved.deliveries.map(delivery => delivery.removalStatus), ['failed', 'uncertain']);
  await f.center.expire(f.env); assert.equal(f.removalCalls.length, 2);
  saved = await f.center.command(f.env, post.id, 'retry-removal', { revision: saved.revision }, actor);
  assert.deepEqual(saved.deliveries.map(delivery => delivery.removalStatus), ['pending', 'uncertain']);
  f.setRemove(async () => ({ removed: true })); await f.center.expire(f.env);
  saved = await f.center.get(f.env, post.id);
  assert.deepEqual(saved.deliveries.map(delivery => delivery.removalStatus), ['removed', 'uncertain']);
  await assert.rejects(f.center.command(f.env, post.id, 'retry-removal', { revision: saved.revision }, actor), errorCode('revision_conflict', 409));
  assert.equal(f.calls.length, 2); assert.equal(f.removalCalls.length, 3);
});

test('unsupported removals are visible as manual work and cannot be reported as removed', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.schedule({ channels: ['facebook'], removeAt: new Date(clock + 60000).toISOString() }); await f.center.tick(f.env);
  f.removalReadiness.facebook.configured = false; f.advance(60000); await f.center.expire(f.env);
  const saved = await f.center.get(f.env, post.id);
  assert.equal(saved.deliveries[0].removalStatus, 'manual_required'); assert.equal(saved.deliveries[0].removedAt, null);
  assert.equal(f.removalCalls.length, 0);
});

test('concurrent cleanup claims issue one removal and policy edits cannot beat an active lease', async t => {
  const f = fixture(); t.after(f.close);
  let release, started;
  const ready = new Promise(resolve => { started = resolve; });
  f.setRemove(() => new Promise(resolve => { release = resolve; started(); }));
  const post = await f.schedule({ channels: ['facebook'], removeAt: new Date(clock + 60000).toISOString() }); await f.center.tick(f.env); f.advance(60000);
  const first = f.center.expire(f.env);
  await ready;
  assert.equal(f.removalCalls.length, 1);
  assert.deepEqual(await f.center.expire(f.env), { processed: 0 });
  const count = f.auditCount();
  await assert.rejects(f.center.command(f.env, post.id, 'expiry', { revision: post.revision, removeAt: null }, actor), errorCode('revision_conflict', 409));
  assert.equal(f.auditCount(), count);
  release({ removed: true }); await first;
  assert.equal((await f.center.get(f.env, post.id)).deliveries[0].removalStatus, 'removed');
});

test('an interrupted social removal becomes uncertain but an interrupted local website removal completes safely', async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.schedule({ channels: ['website', 'facebook'], removeAt: new Date(clock + 60000).toISOString() }); await f.center.tick(f.env); f.advance(60000);
  f.sqlite.prepare("UPDATE cms_publishing_removals SET status='processing',attempts=1,lease_token='interrupted',lease_until=?").run(f.time() - 1);
  await f.center.expire(f.env);
  const saved = await f.center.get(f.env, post.id);
  assert.deepEqual(saved.deliveries.map(delivery => delivery.removalStatus), ['removed', 'uncertain']);
  assert.equal(f.removalCalls.length, 0);
});

test('removal policy cannot change while an in-flight publication holds its approved deadline', async t => {
  const f = fixture(); t.after(f.close);
  let release, started;
  const ready = new Promise(resolve => { started = resolve; });
  f.setDeliver(() => new Promise(resolve => { release = resolve; started(); }));
  const originalDeadline = new Date(clock + 120000).toISOString();
  const post = await f.schedule({ channels: ['facebook'], removeAt: originalDeadline });
  const active = f.center.tick(f.env);
  await ready;
  const removeAt = new Date(clock + 60000).toISOString();
  const count = f.auditCount();
  await assert.rejects(f.center.command(f.env, post.id, 'expiry', { revision: post.revision, removeAt }, actor), errorCode('revision_conflict', 409));
  assert.equal(f.auditCount(), count);
  release({ status: 'published', externalId: 'one-confirmed-post' }); await active;
  const saved = await f.center.get(f.env, post.id);
  assert.equal(saved.deliveries[0].expiresAt, originalDeadline); assert.equal(f.calls.length, 1);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_removals').get().n, 1);
});

for (const unavailable of ['switch', 'channel']) test(`send-time expiry ${unavailable} readiness is rechecked before an external publishing request`, async t => {
  const f = fixture(); t.after(f.close);
  const post = await f.schedule({ channels: ['facebook'], removeAt: new Date(clock + 60000).toISOString() });
  if (unavailable === 'switch') f.env.CMS_EXPIRY_ENABLED = 'false';
  else f.removalReadiness.facebook.configured = false;
  await f.center.tick(f.env);
  const saved = await f.center.get(f.env, post.id);
  assert.equal(saved.deliveries[0].status, 'failed');
  assert.equal(saved.deliveries[0].error, 'publishing_expiry_channel_not_configured');
  assert.equal(f.calls.length, 0); assert.equal(f.removalCalls.length, 0);
});

test('a minute publishing plus cleanup batch remains within fifty D1 queries', async t => {
  const f = fixture(); t.after(f.close);
  for (let index = 0; index < 3; index++) await f.schedule({ slug: `expiry-batch-${index}`, channels: ['facebook'], removeAt: new Date(clock + 60000).toISOString() });
  await f.center.tick(f.env); f.advance(60000);
  for (let index = 0; index < 3; index++) await f.schedule({ slug: `new-batch-${index}`, channels: ['facebook'], removeAt: new Date(clock + 120000).toISOString() });
  f.queries.length = 0;
  assert.deepEqual(await f.center.tick(f.env), { processed: 3 });
  assert.deepEqual(await f.center.expire(f.env), { processed: 3 });
  assert.ok(f.queries.length <= 50, `Combined invocation made ${f.queries.length} D1 queries`);
});

test('public archives paginate deterministically without leaking unpublished or social-only posts', async t => {
  const f = fixture(); t.after(f.close);
  for (let index = 0; index < 101; index++) {
    const id = `public-${String(index).padStart(3, '0')}`;
    f.sqlite.prepare(`INSERT INTO cms_publishing_posts(id,title,slug,body,channels_json,state,created_at,updated_at,updated_by,mutation_token)
      VALUES(?,?,?,?,'["website"]','scheduled',?,?,?,?)`).run(id, id, id, 'Published body.', clock, clock, actor, id);
    f.sqlite.prepare(`INSERT INTO cms_publishing_deliveries(id,post_id,channel,status,next_attempt_at,published_at,created_at,updated_at,mutation_token)
      VALUES(?,?,'website','published',?,?,?,?,?)`).run(id, id, clock, clock, clock, clock, id);
  }
  await f.create({ slug: 'private-draft' });
  const first = await f.center.publicList(f.env);
  const next = await f.center.publicList(f.env, { offset: first.nextOffset });
  assert.equal(first.total, 101); assert.equal(first.posts.length, 100); assert.equal(first.nextOffset, 100);
  assert.equal(first.posts[0].id, 'public-000'); assert.equal(next.posts[0].id, 'public-100'); assert.equal(next.nextOffset, null);
  for (const offset of [-1, 1.5, '1', 1000001]) await assert.rejects(f.center.publicList(f.env, { offset }), errorCode('invalid_offset'));
});

test('the saved library exposes every older post through stable pages using at most three queries per page', async t => {
  const f = fixture(); t.after(f.close);
  for (let index = 0; index < 151; index++) {
    const id = `saved-${String(index).padStart(3, '0')}`;
    f.sqlite.prepare(`INSERT INTO cms_publishing_posts(id,title,slug,body,channels_json,state,created_at,updated_at,updated_by,mutation_token)
      VALUES(?,?,?,?,'["website","facebook"]','scheduled',?,?,?,?)`).run(id, id, id, 'Saved editorial text.', clock, clock, actor, id);
    for (const channel of ['facebook', 'website']) {
      f.sqlite.prepare(`INSERT INTO cms_publishing_deliveries(id,post_id,channel,status,next_attempt_at,created_at,updated_at,mutation_token)
        VALUES(?,?,?,'queued',?,?,?,?)`).run(`${id}-${channel}`, id, channel, clock, clock, clock, id);
    }
  }
  f.queries.length = 0;
  const first = await f.center.list(f.env);
  assert.equal(f.queries.length, 3); assert.equal(first.total, 151); assert.equal(first.posts.length, 100); assert.equal(first.nextOffset, 100);
  assert.equal(first.posts[0].id, 'saved-000'); assert.equal(first.posts.at(-1).id, 'saved-099');
  for (const post of first.posts) {
    assert.deepEqual(post.deliveries.map(job => job.channel), ['website', 'facebook']);
    assert.ok(post.deliveries.every(job => job.id.startsWith(post.id + '-')));
  }
  f.queries.length = 0;
  const second = await f.center.list(f.env, { offset: first.nextOffset });
  assert.equal(f.queries.length, 3); assert.equal(second.total, 151); assert.equal(second.posts.length, 51); assert.equal(second.nextOffset, null);
  assert.equal(second.posts[0].id, 'saved-100'); assert.equal(second.posts.at(-1).id, 'saved-150');
  assert.equal(new Set([...first.posts, ...second.posts].map(post => post.id)).size, 151);
  f.queries.length = 0;
  assert.deepEqual(await f.center.list(f.env, { offset: 1000 }), { posts: [], total: 151, nextOffset: null });
  assert.ok(f.queries.length <= 3);
  for (const offset of [-1, 1.5, '1', 1000001]) await assert.rejects(f.center.list(f.env, { offset }), errorCode('invalid_offset'));
});

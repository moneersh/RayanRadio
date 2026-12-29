import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { createPublishingCenter } from '../../../server/cms/publishing.mjs';
import { createPublishingProvider } from '../../../server/cms/publishing-provider.mjs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { renderPublishingPublic } from '../../../server/cms/publishing-public.mjs';
import { csrfToken } from '../../../server/cms/auth.mjs';

const origin = 'https://admin.rayanfm.net';
const endpoint = '/api/admin/publishing/posts';
const identity = { email: 'rayanfm90.2@gmail.com', sub: 'expiry-test-manager', token: 'expiry-test-session' };
async function fixture(t) {
  const sqlite = new DatabaseSync(':memory:'); t.after(() => sqlite.close());
  for (const file of ['0001_cms.sql', '0013_publishing.sql', '0014_publication_expiry.sql', '0015_publication_archive.sql', '0016_publication_translations.sql', '0024_newsroom.sql', '0025_newsroom_announcements.sql', '0027_newsroom_member_names.sql', '0029_newsroom_role_catalog.sql']) {
    sqlite.exec(readFileSync(new URL(`../../../deployment/cms/migrations/${file}`, import.meta.url), 'utf8'));
  }
  sqlite.prepare('INSERT INTO cms_media(key,content_type,bytes,created_at,created_by) VALUES(?,?,?,?,?)')
    .run('shared-image.jpg', 'image/jpeg', new Uint8Array([255, 216, 255]), 0, identity.email);
  const statement = (sql, values = []) => ({
    bind: (...args) => statement(sql, args),
    async first() { return sqlite.prepare(sql).get(...values) || null; },
    async all() { return { results: sqlite.prepare(sql).all(...values) }; },
    async run() { return { meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }; },
  });
  const database = { prepare: sql => statement(sql), async batch(statements) {
    sqlite.exec('BEGIN');
    try { const results = []; for (const item of statements) results.push(await item.all()); sqlite.exec('COMMIT'); return results; }
    catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  } };
  let at = Date.parse('2026-12-11T12:00:00.000Z');
  const env = { CMS_DB: database, CMS_PUBLISHING_ENABLED: 'true', CMS_EXPIRY_ENABLED: 'true',
    AI: { run() { throw new Error('Use the injected article translator; no external AI calls are allowed'); } },
    CMS_CSRF_SECRET: 'publication-expiry-route-secret-at-least-32-characters' };
  let translationCalls = 0, translationFailure = false;
  const center = createPublishingCenter({ now: () => at, enforceNewsroom: true,
    translate: async (_ai, source, language) => {
      translationCalls++;
      if (translationFailure) throw new Error('Fixture translation failure');
      return { language: language === 'ar' ? 'en' : 'ar',
        title: language === 'ar' ? 'Station news' : 'أخبار المحطة', summary: source.summary ? language === 'ar' ? 'Station update' : 'تحديث المحطة' : '',
        body: language === 'ar' ? 'Translated station announcement.' : 'خبر المحطة المترجم.', author: source.author ? language === 'ar' ? 'Editorial team' : 'فريق التحرير' : '' };
    },
    provider: createPublishingProvider({ fetchImpl() { throw new Error('No external publishing is allowed in this fixture'); } }) });
  const worker = createCmsWorker({ publishingCenter: center, publishingPage: renderPublishingPublic, authenticate: async () => identity,
    storeFactory: () => ({ async consumeWriteRate() {} }), logger: { error() {} },
  });
  const headers = { Origin: origin, 'Content-Type': 'application/json', 'X-CSRF-Token': await csrfToken(identity, env) };
  const read = path => worker.fetch(new Request(origin + path), env);
  const write = (path, input, method = 'POST') => worker.fetch(new Request(origin + path, { method, headers, body: JSON.stringify(input) }), env);
  const publish = async (slug, removeAt, body = 'Editorial content retained privately.') => {
    const created = await write(endpoint, { title: slug, slug, summary: 'Station announcement', body, channels: ['website'], removeAt });
    assert.equal(created.status, 201);
    let post = await created.json();
    for (const action of ['submit', 'approve', 'schedule']) {
      const response = await write(`${endpoint}/${post.id}/${action}`, { revision: post.revision });
      assert.equal(response.status, 200, `${action}: ${await response.clone().text()}`);
      post = await response.json();
    }
    await center.tick(env);
    return (await read(`${endpoint}/${post.id}`)).json();
  };
  return { sqlite, env, center, worker, read, write, publish, now: () => at, advance: ms => { at += ms; },
    translationCalls: () => translationCalls, failTranslation: value => { translationFailure = value; } };
}

test('a selected removal date hides the article, feeds and sitemap at its exact deadline before cleanup runs', async t => {
  const f = await fixture(t);
  const permanent = await f.publish('permanent-update', null);
  const expires = new Date(f.now() + 60000).toISOString();
  const post = await f.publish('temporary-update', expires);
  assert.equal(post.deliveries[0].status, 'published');
  assert.equal(post.deliveries[0].expiresAt, expires);
  assert.equal((await f.read('/news/temporary-update/')).status, 200);
  assert.ok((await (await f.read('/news/rss.xml')).text()).includes('/news/temporary-update/'));
  f.advance(60000);
  const gone = await f.read('/news/temporary-update/');
  assert.equal(gone.status, 410); assert.match(gone.headers.get('X-Robots-Tag'), /noindex/);
  assert.equal((await f.read('/api/public/publications/temporary-update')).status, 410);
  for (const route of ['/news/', '/news/rss.xml', '/news/sitemap-1.xml']) {
    const response = await f.read(route); assert.equal(response.status, 200);
    const body = await response.text();
    assert.equal(body.includes('/news/temporary-update/'), false, route);
    assert.ok(body.includes('/news/permanent-update/'), route);
  }
  const list = await (await f.read('/api/public/publications')).json();
  assert.equal(list.total, 1); assert.equal(list.posts[0].id, permanent.id);
  f.env.CMS_PUBLISHING_ENABLED = 'false';
  const tasks = [];
  await f.worker.scheduled({ cron: '* * * * *' }, f.env, { waitUntil: promise => tasks.push(promise) });
  await Promise.all(tasks);
  const retained = await (await f.read(`${endpoint}/${post.id}`)).json();
  assert.equal(retained.deliveries[0].removalStatus, 'removed');
  assert.equal(retained.deliveries[0].status, 'published');
  assert.equal(retained.body, 'Editorial content retained privately.');
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_media').get().n, 1);
  assert.ok(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_audit WHERE post_id=?').get(post.id).n >= 5);
});

test('updating an existing publication removal date requires its revision and does not create another delivery', async t => {
  const f = await fixture(t);
  const post = await f.publish('existing-publication', null);
  const removeAt = new Date(f.now() + 3600000).toISOString();
  const changed = await f.write(`${endpoint}/${post.id}/expiry`, { revision: post.revision, removeAt });
  assert.equal(changed.status, 200);
  const saved = await changed.json();
  assert.equal(saved.removeAt, removeAt);
  assert.equal(saved.deliveries[0].expiresAt, removeAt);
  assert.equal(saved.deliveries[0].externalId, post.deliveries[0].externalId);
  assert.equal(saved.deliveries[0].attempts, 1);
  assert.equal((await f.write(`${endpoint}/${post.id}/expiry`, { revision: post.revision, removeAt: null })).status, 409);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_deliveries WHERE post_id=?').get(post.id).n, 1);
  const cleared = await f.write(`${endpoint}/${post.id}/expiry`, { revision: saved.revision, removeAt: null });
  assert.equal(cleared.status, 200);
  assert.equal((await cleared.json()).removeAt, null);
  f.advance(3600001);
  assert.equal((await f.read('/news/existing-publication/')).status, 200);
});

async function cancelledPost(f, slug) {
  let response = await f.write(endpoint, { title: 'Original cancelled content', slug, body: 'The original cancelled article.', channels: ['website'] });
  assert.equal(response.status, 201);
  let post = await response.json();
  for (const action of ['submit', 'approve', 'schedule', 'cancel']) {
    response = await f.write(`${endpoint}/${post.id}/${action}`, { revision: post.revision,
      ...(action === 'schedule' ? { scheduledAt: new Date(f.now() + 86400000).toISOString() } : {}) });
    assert.equal(response.status, 200, action);
    post = await response.json();
  }
  return post;
}

test('a cancelled publication returns to editing and publishes the edited version through a fresh approved cycle', async t => {
  const f = await fixture(t);
  let post = await cancelledPost(f, 'cancelled-to-edited');
  const id = post.id, stoppedJobId = post.deliveries[0].id;
  let response = await f.write(`${endpoint}/${id}/return`, { revision: post.revision });
  assert.equal(response.status, 200);
  post = await response.json();
  assert.equal(post.id, id); assert.equal(post.state, 'draft');
  assert.equal(post.scheduledAt, null); assert.deepEqual(post.deliveries, []);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_delivery_history WHERE id=?').get(stoppedJobId).n, 1);
  response = await f.write(`${endpoint}/${id}`, { title: 'Edited and reviewed content', slug: post.slug,
    body: 'The replacement article.', channels: ['website'], removeAt: null, revision: post.revision }, 'PUT');
  assert.equal(response.status, 200); post = await response.json();
  assert.equal((await f.write(`${endpoint}/${id}/schedule`, { revision: post.revision })).status, 409);
  for (const action of ['submit', 'approve', 'schedule']) {
    response = await f.write(`${endpoint}/${id}/${action}`, { revision: post.revision });
    assert.equal(response.status, 200, action); post = await response.json();
  }
  assert.notEqual(post.deliveries[0].id, stoppedJobId);
  await f.center.tick(f.env);
  const article = await f.read('/news/cancelled-to-edited/?lang=en');
  assert.equal(article.status, 200);
  const body = await article.text();
  assert.ok(body.includes('Edited and reviewed content'));
  assert.equal(body.includes('The original cancelled article.'), false);
  const saved = await (await f.read(`${endpoint}/${id}`)).json();
  assert.equal(saved.deliveries.length, 1); assert.equal(saved.deliveries[0].status, 'published');
  assert.equal((await f.write(`${endpoint}/${id}/return`, { revision: saved.revision })).status, 409);
  assert.equal((await f.write(`${endpoint}/${id}/delete`, { revision: saved.revision })).status, 409);
});

test('deleting a cancelled post moves it to Deleted and restoring it never schedules a publication', async t => {
  const f = await fixture(t);
  const cancelled = await cancelledPost(f, 'cancelled-to-deleted');
  const removed = await f.write(`${endpoint}/${cancelled.id}/delete`, { revision: cancelled.revision });
  assert.equal(removed.status, 200);
  const deleted = await removed.json();
  assert.ok(deleted.deletedAt);
  assert.equal((await (await f.read(endpoint)).json()).total, 0);
  assert.equal((await (await f.read(`${endpoint}?deleted=1`)).json()).posts[0].id, cancelled.id);
  assert.equal((await f.read('/news/cancelled-to-deleted/')).status, 404);
  const restored = await f.write(`${endpoint}/${cancelled.id}/restore`, { revision: deleted.revision });
  assert.equal(restored.status, 200);
  const post = await restored.json();
  assert.equal(post.deletedAt, null); assert.equal(post.state, 'cancelled');
  assert.ok(post.deliveries.every(delivery => delivery.status === 'cancelled'));
  await f.center.tick(f.env);
  assert.equal((await f.read('/news/cancelled-to-deleted/')).status, 404);
  assert.equal((await (await f.read(endpoint)).json()).total, 1);
  assert.equal((await (await f.read(`${endpoint}?deleted=1`)).json()).total, 0);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_media').get().n, 1);
});

test('unpublish withdraws a live article immediately and permits editing and a fresh approved publication only after removal confirmation', async t => {
  const f = await fixture(t);
  const permanent = await f.publish('unaffected-publication', null);
  let post = await f.publish('unpublish-edit-publish', new Date(f.now() + 86400000).toISOString());
  const id = post.id, oldJob = post.deliveries[0].id, oldReceipt = post.deliveries[0].externalId;
  let response = await f.write(`${endpoint}/${id}/unpublish`, { revision: post.revision });
  assert.equal(response.status, 200); post = await response.json();
  assert.equal(post.removeAt, new Date(f.now()).toISOString());
  assert.equal(post.deliveries[0].externalId, oldReceipt);
  assert.equal(post.deliveries[0].removalStatus, 'pending');
  const gone = await f.read('/news/unpublish-edit-publish/');
  assert.equal(gone.status, 410); assert.match(gone.headers.get('X-Robots-Tag'), /noindex/);
  assert.equal((await f.read('/api/public/publications/unpublish-edit-publish')).status, 410);
  for (const path of ['/news/', '/news/rss.xml', '/news/sitemap-1.xml']) {
    const body = await (await f.read(path)).text();
    assert.equal(body.includes('/news/unpublish-edit-publish/'), false, path);
    assert.ok(body.includes('/news/unaffected-publication/'), path);
  }
  for (const action of ['return', 'delete']) assert.equal((await f.write(`${endpoint}/${id}/${action}`, { revision: post.revision })).status, 409);
  f.env.CMS_PUBLISHING_ENABLED = 'false';
  const tasks = [];
  await f.worker.scheduled({ cron: '* * * * *' }, f.env, { waitUntil: task => tasks.push(task) });
  await Promise.all(tasks);
  post = await (await f.read(`${endpoint}/${id}`)).json();
  assert.equal(post.deliveries[0].removalStatus, 'removed');
  response = await f.write(`${endpoint}/${id}/return`, { revision: post.revision });
  assert.equal(response.status, 200); post = await response.json();
  assert.equal(post.id, id); assert.equal(post.state, 'draft');
  assert.equal(post.scheduledAt, null); assert.deepEqual(post.deliveries, []);
  const historical = JSON.parse(f.sqlite.prepare('SELECT snapshot_json FROM cms_publishing_delivery_history WHERE id=?').get(oldJob).snapshot_json);
  assert.equal(historical.external_id, oldReceipt);
  assert.equal(historical.removal.delivery_id, oldJob);
  assert.equal(historical.removal.status, 'removed');
  assert.equal(historical.removal.removed_at, f.now());
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_removals WHERE delivery_id=?').get(oldJob).n, 0);
  assert.equal((await f.read('/news/unpublish-edit-publish/')).status, 404);
  response = await f.write(`${endpoint}/${id}`, { revision: post.revision, title: 'Revised after unpublishing',
    slug: post.slug, body: 'An edited and approved new version.', channels: ['website'], removeAt: null }, 'PUT');
  assert.equal(response.status, 200); post = await response.json();
  assert.equal((await f.write(`${endpoint}/${id}/schedule`, { revision: post.revision })).status, 409);
  f.env.CMS_PUBLISHING_ENABLED = 'true';
  for (const action of ['submit', 'approve', 'schedule']) {
    response = await f.write(`${endpoint}/${id}/${action}`, { revision: post.revision });
    assert.equal(response.status, 200, action); post = await response.json();
  }
  assert.notEqual(post.deliveries[0].id, oldJob);
  await f.center.tick(f.env);
  const article = await f.read('/news/unpublish-edit-publish/?lang=en');
  assert.equal(article.status, 200); assert.ok((await article.text()).includes('Revised after unpublishing'));
  const retained = await (await f.read(`${endpoint}/${permanent.id}`)).json();
  assert.equal(retained.deliveries[0].removalStatus, 'none');
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_media').get().n, 1);
});

test('a confirmed unpublished post can be deleted and restored without becoming public again', async t => {
  const f = await fixture(t);
  let post = await f.publish('unpublish-then-delete', null);
  let response = await f.write(`${endpoint}/${post.id}/unpublish`, { revision: post.revision });
  assert.equal(response.status, 200); post = await response.json();
  await f.center.expire(f.env);
  post = await (await f.read(`${endpoint}/${post.id}`)).json();
  assert.equal(post.deliveries[0].removalStatus, 'removed');
  response = await f.write(`${endpoint}/${post.id}/delete`, { revision: post.revision });
  assert.equal(response.status, 200); post = await response.json();
  assert.ok(post.deletedAt);
  assert.equal((await (await f.read(endpoint)).json()).total, 0);
  assert.equal((await (await f.read(`${endpoint}?deleted=1`)).json()).posts[0].id, post.id);
  response = await f.write(`${endpoint}/${post.id}/restore`, { revision: post.revision });
  assert.equal(response.status, 200); post = await response.json();
  assert.equal(post.state, 'cancelled'); assert.equal(post.deletedAt, null);
  assert.equal(post.deliveries[0].removalStatus, 'removed');
  await f.center.tick(f.env);
  assert.equal((await f.read('/news/unpublish-then-delete/')).status, 410);
  assert.equal((await (await f.read('/api/public/publications')).json()).total, 0);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_media').get().n, 1);
});

test('approved article text retains saved links and renders safe clickable labels and full URLs on the website', async t => {
  const f = await fixture(t);
  const body = 'تابع [قناتنا على يوتيوب](https://www.youtube.com/@RayanFMRadio) للاطلاع على البرامج.\n\nالموقع: https://rayanfm.net/contact/?a=1&b=2\n\n<script>alert("unsafe")</script>';
  const post = await f.publish('article-with-links', null, body);
  assert.equal(post.body, body);
  const response = await f.read('/news/article-with-links/');
  assert.equal(response.status, 200);
  const document = new JSDOM(await response.text()).window.document;
  const article = document.querySelector('.article-body');
  const links = [...article.querySelectorAll('a')];
  assert.equal(links.length, 2);
  assert.equal(links[0].textContent, 'قناتنا على يوتيوب');
  assert.equal(links[0].href, 'https://www.youtube.com/@RayanFMRadio');
  assert.equal(links[1].href, 'https://rayanfm.net/contact/?a=1&b=2');
  for (const link of links) {
    assert.equal(link.target, '_blank');
    assert.ok(link.relList.contains('noopener'));
    assert.ok(link.relList.contains('noreferrer'));
  }
  assert.equal(article.querySelector('script'), null);
  assert.ok(article.textContent.includes('<script>alert("unsafe")</script>'));
  assert.equal((await (await f.read(`${endpoint}/${post.id}`)).json()).body, body);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_media').get().n, 1);
});

test('saving Arabic generates a stored English version that publishes and expires with the same article without public AI calls', async t => {
  const f = await fixture(t);
  const source = { title: 'أخبار جديدة من الإذاعة', slug: 'bilingual-arabic', summary: 'ملخص خبر المحطة.',
    body: 'تفاصيل الخبر الأصلي من إذاعة الريان إلى الجمهور.', author: 'فريق التحرير', channels: ['website'],
    removeAt: new Date(f.now() + 60000).toISOString() };
  let response = await f.write(endpoint, source);
  assert.equal(response.status, 201); let post = await response.json();
  assert.equal(post.sourceLanguage, 'ar'); assert.equal(post.translation.language, 'en');
  assert.equal(post.translation.status, 'current'); assert.equal(post.body, source.body);
  assert.equal(f.translationCalls(), 1);
  response = await f.write(`${endpoint}/${post.id}`, { ...source, revision: post.revision }, 'PUT');
  assert.equal(response.status, 200); post = await response.json();
  assert.equal(f.translationCalls(), 1, 'Saving the same source reuses its current translation');
  for (const action of ['submit', 'approve', 'schedule']) {
    response = await f.write(`${endpoint}/${post.id}/${action}`, { revision: post.revision });
    assert.equal(response.status, 200); post = await response.json();
  }
  await f.center.tick(f.env);
  const arabic = new JSDOM(await (await f.read('/news/bilingual-arabic/')).text()).window.document;
  const english = new JSDOM(await (await f.read('/news/bilingual-arabic/?lang=en')).text()).window.document;
  assert.equal(arabic.querySelector('h1').textContent, source.title);
  assert.equal(english.querySelector('h1').textContent, 'Station news');
  assert.equal(english.querySelector('article').lang, 'en');
  assert.equal(english.querySelector('article').dir, 'ltr');
  assert.equal(english.querySelector('link[rel="canonical"]').href, 'https://rayanfm.net/news/bilingual-arabic/?lang=en');
  assert.equal(english.querySelector('link[hreflang="ar"]').href, 'https://rayanfm.net/news/bilingual-arabic/');
  assert.ok(english.querySelector('.translation-note').textContent.includes('Automatically translated'));
  assert.ok((await (await f.read('/news/rss.xml?lang=en')).text()).includes('Station news'));
  const sitemap = await (await f.read('/news/sitemap-1.xml')).text();
  assert.ok(sitemap.includes('/news/bilingual-arabic/?lang=en'));
  assert.equal(f.translationCalls(), 1, 'Readers, feeds and sitemap never invoke AI');
  f.advance(60000);
  for (const path of ['/news/bilingual-arabic/', '/news/bilingual-arabic/?lang=en']) assert.equal((await f.read(path)).status, 410);
  for (const path of ['/news/', '/news/?lang=en', '/news/rss.xml', '/news/rss.xml?lang=en', '/news/sitemap-1.xml']) {
    assert.equal((await (await f.read(path)).text()).includes('/news/bilingual-arabic/'), false, path);
  }
  assert.equal(f.translationCalls(), 1);
});

test('authenticated manual translation corrections save without AI and publish in the selected website language', async t => {
  const f = await fixture(t);
  const source = { title: 'أخبار المجتمع من الإذاعة', slug: 'reviewed-translation', summary: 'ملخص الخبر الأصلي.',
    body: 'تفاصيل الخبر الأصلي من إذاعة الريان إلى المستمعين.', author: 'فريق التحرير', channels: ['website'] };
  let response = await f.write(endpoint, source);
  assert.equal(response.status, 201); let post = await response.json();
  const translation = { language: 'en', title: 'Reviewed community report', summary: 'The corrected summary.',
    body: '**Corrected** English report.\n\n[Verified source](https://example.com/report)', author: 'Reviewed byline' };
  delete f.env.AI;
  response = await f.write(`${endpoint}/${post.id}`, { ...source, revision: post.revision, translation }, 'PUT');
  assert.equal(response.status, 200, await response.clone().text()); post = await response.json();
  assert.deepEqual(post.translation, { ...translation, status: 'current' });
  assert.equal(post.body, source.body); assert.equal(post.sourceLanguage, 'ar');
  assert.equal(f.translationCalls(), 1);
  const beforeRevision = post.revision;
  response = await f.write(`${endpoint}/${post.id}`, { ...source, body: source.body + ' نص جديد.', revision: post.revision, translation }, 'PUT');
  assert.equal(response.status, 409); assert.equal((await response.json()).error, 'publishing_translation_source_changed');
  response = await f.write(`${endpoint}/${post.id}`, { ...source, revision: post.revision, translation: { ...translation, status: 'current' } }, 'PUT');
  assert.equal(response.status, 400); assert.equal((await response.json()).error, 'publishing_invalid_translation');
  post = await (await f.read(`${endpoint}/${post.id}`)).json(); assert.equal(post.revision, beforeRevision);
  for (const action of ['submit', 'approve', 'schedule']) {
    response = await f.write(`${endpoint}/${post.id}/${action}`, { revision: post.revision });
    assert.equal(response.status, 200, `${action}: ${await response.clone().text()}`); post = await response.json();
  }
  await f.center.tick(f.env);
  const original = new JSDOM(await (await f.read(`/news/${source.slug}/`)).text()).window.document;
  const reviewed = new JSDOM(await (await f.read(`/news/${source.slug}/?lang=en`)).text()).window.document;
  assert.equal(original.querySelector('h1').textContent, source.title);
  assert.equal(reviewed.querySelector('h1').textContent, translation.title);
  assert.equal(reviewed.querySelector('article').lang, 'en');
  assert.equal(reviewed.querySelector('.article-body strong').textContent, 'Corrected');
  const visible = await (await f.read(`/api/news/${source.slug}?lang=en`)).json();
  assert.equal(visible.post.title, translation.title); assert.equal(visible.post.body, translation.body);
  assert.equal(f.translationCalls(), 1);
});

test('translation failure saves the source and authenticated retry/backfill adds both languages without republishing', async t => {
  const f = await fixture(t);
  f.failTranslation(true);
  let response = await f.write(endpoint, { title: 'الأخبار المحلية', slug: 'translation-retry', body: 'خبر مهم من المحطة إلى المستمعين.', channels: ['website'] });
  assert.equal(response.status, 201); let failed = await response.json();
  assert.equal(failed.translation.status, 'failed'); assert.equal(failed.body, 'خبر مهم من المحطة إلى المستمعين.');
  assert.equal((await f.write(`${endpoint}/${failed.id}/submit`, { revision: failed.revision })).status, 409);
  f.failTranslation(false);
  response = await f.write(`${endpoint}/${failed.id}/translate`, { revision: failed.revision });
  assert.equal(response.status, 200); failed = await response.json();
  assert.equal(failed.translation.status, 'current'); assert.equal(failed.state, 'draft');
  const published = await f.publish('legacy-english-news', new Date(f.now() + 86400000).toISOString());
  const receipt = published.deliveries[0];
  f.sqlite.prepare("UPDATE cms_publishing_posts SET source_language=NULL,translation_language=NULL,translated_title='',translated_summary='',translated_body='',translated_author='',translation_status='none',translation_source_hash=NULL WHERE id=?").run(published.id);
  const beforeCalls = f.translationCalls();
  const fallback = new JSDOM(await (await f.read('/news/legacy-english-news/')).text()).window.document;
  assert.equal(fallback.querySelector('article').lang, 'en');
  assert.equal(f.translationCalls(), beforeCalls);
  response = await f.write(`${endpoint}/${published.id}/translate`, { revision: published.revision });
  assert.equal(response.status, 200); const translated = await response.json();
  assert.equal(translated.sourceLanguage, 'en'); assert.equal(translated.translation.language, 'ar');
  assert.equal(translated.state, 'scheduled'); assert.equal(translated.removeAt, published.removeAt);
  assert.equal(translated.deliveries[0].id, receipt.id); assert.equal(translated.deliveries[0].externalId, receipt.externalId);
  assert.equal(translated.deliveries[0].attempts, receipt.attempts);
  const arabic = new JSDOM(await (await f.read('/news/legacy-english-news/')).text()).window.document;
  const english = new JSDOM(await (await f.read('/news/legacy-english-news/?lang=en')).text()).window.document;
  assert.equal(arabic.querySelector('h1').textContent, 'أخبار المحطة'); assert.equal(arabic.querySelector('article').dir, 'rtl');
  assert.equal(english.querySelector('h1').textContent, 'legacy-english-news');
  await f.center.tick(f.env);
  assert.equal(f.sqlite.prepare('SELECT attempts FROM cms_publishing_deliveries WHERE id=?').get(receipt.id).attempts, receipt.attempts);
});

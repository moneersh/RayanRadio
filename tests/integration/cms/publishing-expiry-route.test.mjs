import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { createPublishingCenter } from '../../../server/cms/publishing.mjs';
import { createPublishingProvider } from '../../../server/cms/publishing-provider.mjs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { csrfToken } from '../../../server/cms/auth.mjs';

const origin = 'https://admin.rayanfm.net';
const endpoint = '/api/admin/publishing/posts';
const identity = { email: 'rayanfm90.2@gmail.com', sub: 'expiry-test-manager', token: 'expiry-test-session' };
async function fixture(t) {
  const sqlite = new DatabaseSync(':memory:'); t.after(() => sqlite.close());
  for (const file of ['0001_cms.sql', '0013_publishing.sql', '0014_publication_expiry.sql', '0015_publication_archive.sql']) {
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
    CMS_CSRF_SECRET: 'publication-expiry-route-secret-at-least-32-characters' };
  const center = createPublishingCenter({ now: () => at, provider: createPublishingProvider({ fetchImpl() { throw new Error('No external publishing is allowed in this fixture'); } }) });
  const worker = createCmsWorker({ publishingCenter: center, authenticate: async () => identity,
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
  return { sqlite, env, center, worker, read, write, publish, now: () => at, advance: ms => { at += ms; } };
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
  const article = await f.read('/news/cancelled-to-edited/');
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
  const article = await f.read('/news/unpublish-edit-publish/');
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

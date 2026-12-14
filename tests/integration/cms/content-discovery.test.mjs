import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createContentDiscovery } from '../../../server/cms/content-discovery.mjs';
import { createPublishingDiscovery } from '../../../server/cms/publishing-discovery.mjs';
import { CONTENT_FEEDS, CONTENT_WEBSUB_HUB } from '../../../shared/content-discovery.mjs';

const clock = Date.parse('2026-12-11T12:00:00Z');
const stamp = new Date(clock - 60000).toISOString();
const snapshot = () => ({
  page: { title: 'برامج الإذاعة', titleEn: 'Radio programs', description: 'دليل البرامج', descriptionEn: 'Current radio shows', updatedAt: stamp },
  programsUpdatedAt: stamp,
  programs: [{ slug: 'current-show', title: 'برنامج ثقافي', titleEn: 'Cultural show', description: 'حديث عن الثقافة', descriptionEn: 'Cultural conversation', updatedAt: stamp }],
  opportunities: [{ slug: 'current-position', title: 'Current position', title_ar: 'فرصة حالية', description: 'Published requirements.', description_ar: 'متطلبات منشورة.', updated_at: stamp }],
  careersUpdatedAt: stamp,
});

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  for (const name of ['0017_publication_discovery', '0020_content_discovery']) {
    sqlite.exec(readFileSync(new URL(`../../../deployment/cms/migrations/${name}.sql`, import.meta.url), 'utf8'));
  }
  sqlite.prepare("UPDATE cms_publishing_discovery SET notified_hash='existing-news-receipt',last_notified_at=?").run(clock - 1);
  const queries = [], requests = [], logs = [];
  let current = snapshot(), reads = 0, at = clock, status = 202, sourceFailure = false;
  const env = { CMS_SEARCH_DISCOVERY_ENABLED: 'true', CMS_DB: {
    prepare(sql) { return { bind(...args) { return { async first() {
      queries.push(sql); return sqlite.prepare(sql).get(...args) || null;
    } }; } }; },
  } };
  const discovery = createContentDiscovery({ now: () => at, logger: { error: value => logs.push(JSON.parse(value)) },
    snapshotReader: async received => {
      assert.equal(received, env); reads++;
      if (sourceFailure) throw Error('PRIVATE_provider_response_and_applicant');
      return current;
    },
    fetcher: async (url, init) => {
      assert.equal(url, CONTENT_WEBSUB_HUB);
      assert.equal(init.credentials, 'omit'); assert.equal(init.redirect, 'manual');
      assert.deepEqual(Object.keys(init.headers), ['Content-Type']);
      requests.push({ url, init }); return new Response(null, { status });
    },
  });
  return { sqlite, env, discovery, queries, requests, logs, reads: () => reads,
    state: language => sqlite.prepare('SELECT * FROM cms_content_discovery WHERE language=?').get(language),
    news: () => sqlite.prepare('SELECT * FROM cms_publishing_discovery ORDER BY language').all(),
    source: value => { current = value; }, failSource: () => { sourceFailure = true; },
    failHub: () => { status = 503; }, recoverHub: () => { status = 202; }, advance: ms => { at += ms; },
  };
}

test('Programs and Careers announcements share one public snapshot per run and preserve News receipts', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  const news = f.news();
  assert.deepEqual(await f.discovery.synchronize(f.env), { enabled: true, notified: 2, unchanged: 0, deferred: 0, failed: 0 });
  assert.equal(f.reads(), 1);
  assert.deepEqual(f.requests.map(call => new URLSearchParams(call.init.body).get('hub.url')).sort(), Object.values(CONTENT_FEEDS).sort());
  for (const locale of ['ar', 'en']) {
    assert.ok(f.state(locale).notified_hash); assert.equal(f.state(locale).last_notified_at, clock);
  }
  assert.equal((await f.discovery.synchronize(f.env)).unchanged, 2);
  assert.equal(f.reads(), 2, 'A new run must read current CMS data instead of reusing an isolate cache');
  assert.equal(f.requests.length, 2);
  assert.deepEqual(f.news(), news);
  assert.ok(f.queries.every(sql => sql.includes('cms_content_discovery')));
});

test('saved program revisions and opportunity removals automatically create fresh language announcements', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  await f.discovery.synchronize(f.env);
  const changed = snapshot();
  changed.programs[0].updatedAt = new Date(clock).toISOString();
  f.source(changed);
  assert.equal((await f.discovery.synchronize(f.env)).notified, 2, 'A schedule/artwork revision is discoverable even with the same title and summary');
  changed.opportunities = []; changed.careersUpdatedAt = new Date(clock).toISOString();
  assert.equal((await f.discovery.synchronize(f.env)).notified, 2);
  assert.equal(f.requests.length, 6);
});

test('saved staff revisions and archives automatically announce current public employee pages in both languages', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  const current = snapshot(); current.team = { titleAr: 'فريق الإذاعة', titleEn: 'Radio team' }; current.staffUpdatedAt = stamp;
  current.members = [{ id: 'current-presenter', nameAr: 'مقدم الإذاعة', nameEn: 'Radio presenter', positionAr: 'تقديم', positionEn: 'Presenter', bio: { ar: '', en: '' }, updatedAt: stamp }];
  f.source(current); assert.equal((await f.discovery.synchronize(f.env)).notified, 2);
  current.members[0].updatedAt = new Date(clock).toISOString(); current.staffUpdatedAt = new Date(clock).toISOString();
  assert.equal((await f.discovery.synchronize(f.env)).notified, 2, 'A public photo, role or bio revision changes both feeds');
  current.members[0].profileSlug = 'renamed_presenter'; current.members[0].profileAliases = ['radio_presenter'];
  assert.equal((await f.discovery.synchronize(f.env)).notified, 2, 'A canonical profile URL change announces both current feeds');
  current.members = []; assert.equal((await f.discovery.synchronize(f.env)).notified, 2);
  assert.equal(f.requests.length, 8);
});

test('failed announcements retry the newest public snapshot after durable backoff without replaying expired content', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  f.failHub();
  assert.equal((await f.discovery.synchronize(f.env)).failed, 2);
  assert.equal(f.state('en').last_error, 'hub_http'); assert.equal(f.state('ar').notified_hash, null);
  assert.equal((await f.discovery.synchronize(f.env)).deferred, 2); assert.equal(f.reads(), 1);
  const changed = snapshot(); changed.opportunities = []; f.source(changed);
  f.recoverHub(); f.advance(300001);
  assert.equal((await f.discovery.synchronize(f.env)).notified, 2);
  assert.equal(f.reads(), 2); assert.equal(f.state('ar').last_error, null);
  assert.equal((await f.discovery.synchronize(f.env)).unchanged, 2);
});

test('concurrent content ticks coalesce notifications and disabled or failed sources never announce private data', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  const results = await Promise.all([f.discovery.synchronize(f.env), f.discovery.synchronize(f.env)]);
  assert.equal(results.reduce((sum, result) => sum + result.notified, 0), 2);
  assert.equal(f.requests.length, 2);
  f.env.CMS_SEARCH_DISCOVERY_ENABLED = 'false';
  const before = f.reads(); await f.discovery.synchronize(f.env); assert.equal(f.reads(), before);
  f.env.CMS_SEARCH_DISCOVERY_ENABLED = 'true'; f.failSource();
  assert.equal((await f.discovery.synchronize(f.env)).failed, 2);
  assert.equal(f.requests.length, 2);
  assert.ok(!JSON.stringify(f.logs).includes('PRIVATE_'));
  assert.deepEqual(new Set(f.logs.map(item => item.event)), new Set(['cms_content_discovery_failed']));
});

test('discovery channels cannot select arbitrary feeds, SQL tables or log labels', () => {
  for (const channel of ['unknown', '__proto__', 'content; DROP TABLE cms_publishing_posts', null]) {
    assert.throws(() => createPublishingDiscovery({ channel }), /invalid_discovery_channel/);
  }
});

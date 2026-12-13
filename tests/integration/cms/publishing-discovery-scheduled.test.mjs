import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { createFacebookComments } from '../../../server/cms/facebook-comments.mjs';
import { createRadioHistory } from '../../../server/cms/radio-history.mjs';
import { createPublishingCenter } from '../../../server/cms/publishing.mjs';
import { renderPublishingPublic } from '../../../server/cms/publishing-public.mjs';
import { createPublishingDiscovery } from '../../../server/cms/publishing-discovery.mjs';
import { createContentDiscovery } from '../../../server/cms/content-discovery.mjs';
import { NEWS_FEEDS, NEWS_WEBSUB_HUB } from '../../../shared/news-discovery.mjs';
import { CONTENT_FEEDS } from '../../../shared/content-discovery.mjs';

const page = '160133870515753';
const clock = Date.parse('2026-12-11T12:00:00.000Z');
const commentText = 'Approved cultural community comment.';
const json = value => Response.json(value);
const digest = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(byte => byte.toString(16).padStart(2, '0')).join('');

function fixture({ hubFailure = false } = {}) {
  const db = new DatabaseSync(':memory:');
  for (const name of ['0001_cms', '0002_optional_staff_details', '0007_staff_social_links', '0006_facebook_comments', '0012_radio_listener_history', '0013_publishing', '0014_publication_expiry',
    '0015_publication_archive', '0016_publication_translations', '0017_publication_discovery', '0018_station_programs', '0019_hr', '0020_content_discovery']) {
    db.exec(readFileSync(new URL(`../../../deployment/cms/migrations/${name}.sql`, import.meta.url), 'utf8'));
  }
  const approved = Array.from({ length: 100 }, (_, index) => ({ index, post: `${page}_${1000 + index}`, id: `${1000 + index}_${5000 + index}` }));
  const discovered = Array.from({ length: 10 }, (_, index) => `${page}_${2000 + index}`);
  const created = clock - 3600000;
  db.prepare("INSERT INTO cms_settings(key,value) VALUES('teamInfo',?),('departments','[]')").run(JSON.stringify({ titleAr: 'فريق الإذاعة', titleEn: 'The radio team' }));
  db.prepare('UPDATE cms_programs_page SET content_json=?,updated_at=? WHERE id=1').run(JSON.stringify({ title: 'برامج الإذاعة', titleEn: 'Radio programs', description: 'برامج منشورة', descriptionEn: 'Published programs' }), created);
  db.prepare('UPDATE cms_programs SET created_at=?,updated_at=?').run(created, created);
  db.prepare('INSERT INTO cms_programs(id,slug,content_json,active,created_at,updated_at) VALUES(?,?,?,?,?,?)').run('current-program', 'current-program', JSON.stringify({ title: 'برنامج ثقافي', titleEn: 'Cultural program', description: 'حول الثقافة', descriptionEn: 'About culture', image: '' }), 1, created, created);
  db.prepare("INSERT INTO opportunities(id,slug,title,title_ar,description,description_ar,status,published_at,created_by,updated_by,created_at,updated_at) VALUES(?,?,?,?,?,?,'published',?,'fixture','fixture',?,?)").run('current-opportunity', 'current-opportunity', 'Current opportunity', 'فرصة حالية', 'Published opportunity.', 'فرصة منشورة.', new Date(created).toISOString(), new Date(created).toISOString(), new Date(created).toISOString());
  for (const item of approved) {
    db.prepare(`INSERT INTO cms_facebook_comment_posts(id,post_url,created_at,needs_scan,last_scan_at) VALUES(?,?,?,0,?)`)
      .run(item.post, `https://www.facebook.com/${item.post}`, created, clock - 60000);
    db.prepare(`INSERT INTO cms_facebook_comments(id,post_id,post_url,text,created_at,status,verified_at,valid_until)
      VALUES(?,?,?,?,?,'approved',?,?)`).run(item.id, item.post, `https://www.facebook.com/${item.post}`, commentText, created, clock - 60000, clock - 1);
  }
  db.prepare('INSERT INTO cms_radio_listener_history VALUES(?,?,?,?)').run(clock - 91 * 86400000, clock - 91 * 86400000, 1, 2);
  for (const [id, published] of [['visible-news', true], ['private-draft', false]]) {
    db.prepare(`INSERT INTO cms_publishing_posts(id,title,slug,body,channels_json,state,created_at,updated_at,updated_by,mutation_token)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).run(id, id, id, 'Preserved editorial body.', '["website"]', published ? 'scheduled' : 'draft', clock, clock, 'fixture', id);
    if (published) db.prepare(`INSERT INTO cms_publishing_deliveries(id,post_id,channel,status,next_attempt_at,external_id,published_at,created_at,updated_at,mutation_token)
      VALUES(?,?,'website','published',?,?,?,?,?,?)`).run('visible-job', id, clock, id, clock, clock, clock, id);
  }
  const calls = [], graphCalls = [], hubCalls = [], feeds = new Map(), logs = [];
  const owner = sql => sql.includes('cms_facebook_') ? 'facebook' : sql.includes('cms_radio_') ? 'radio'
    : sql.includes('cms_publishing_discovery') ? 'discovery' : sql.includes('cms_content_discovery') ? 'contentDiscovery'
      : sql.includes('cms_programs') ? 'programs' : sql.includes('opportunities') ? 'careers' : 'publications';
  const count = (method, sql, statements = 1) => {
    calls.push({ method, owner: owner(sql), statements });
    assert.ok(calls.length <= 50, 'The combined scheduled invocation exceeded the Free-plan D1 binding-call limit');
  };
  const statement = (sql, args = []) => {
    const execute = () => { const result = db.prepare(sql).run(...args); return { results: [], meta: { changes: Number(result.changes) } }; };
    return { bind: (...values) => statement(sql, values), execute,
      async first() { count('first', sql); const row = db.prepare(sql).get(...args); return row ? { ...row } : null; },
      async all() { count('all', sql); return { results: db.prepare(sql).all(...args) }; },
      async run() { count('run', sql); return execute(); }, sql };
  };
  const env = { CMS_SEARCH_DISCOVERY_ENABLED: 'true', CMS_PUBLISHING_ENABLED: 'true', CMS_EXPIRY_ENABLED: 'true',
    META_PAGE_ID: page, META_GRAPH_VERSION: 'v27.0', META_PAGE_ACCESS_TOKEN: 'private-fixture-token',
    CMS_DB: { prepare: sql => statement(sql), async batch(statements) {
      // D1 counts the batch binding call once, rather than each SQL statement.
      count('batch', statements.map(item => item.sql).join('\n'), statements.length);
      db.exec('BEGIN');
      try { const results = statements.map(item => item.execute()); db.exec('COMMIT'); return results; }
      catch (cause) { db.exec('ROLLBACK'); throw cause; }
    } }, AI: { run: () => assert.fail('Scheduled discovery must never translate editorial content') } };
  const postData = id => ({ id, permalink_url: `https://www.facebook.com/${id}`, created_time: new Date(created).toISOString(), is_hidden: false, is_published: true });
  const commentData = (id, message = commentText) => ({ id, message, created_time: new Date(created).toISOString(), is_hidden: false, is_private: false });
  const facebookComments = createFacebookComments({ now: () => clock, logger: { error: line => logs.push(JSON.parse(line)) }, fetchImpl: async (input, options) => {
    const url = new URL(input); graphCalls.push(url);
    assert.equal(url.origin, 'https://graph.facebook.com');
    assert.equal(options.headers.Authorization, 'Bearer private-fixture-token');
    assert.ok(!options.method || options.method === 'GET');
    if (url.pathname.endsWith('/me')) return json({ id: page });
    if (url.searchParams.has('ids')) {
      const ids = url.searchParams.get('ids').split(',');
      const comments = url.searchParams.get('fields').includes('message');
      return json(Object.fromEntries(ids.flatMap(id => {
        const item = approved.find(value => comments ? value.id === id : value.post === id);
        assert.ok(item);
        // One unavailable post adds the initial invalidation batch. Every
        // remaining comment group mixes live and missing source nodes.
        if (!comments && item.index === 99 || comments && item.index % 2 === 0) return [];
        return [[id, comments ? commentData(id) : postData(id)]];
      })));
    }
    if (url.pathname.endsWith('/published_posts')) return json({ data: discovered.map(postData) });
    if (url.pathname.endsWith('/comments')) {
      const id = url.pathname.split('/').at(-2), index = discovered.indexOf(id);
      assert.ok(index >= 0 && index < 3);
      assert.equal(url.searchParams.get('limit'), '100');
      return json({ data: Array.from({ length: 100 }, (_, comment) => commentData(`${2000 + index}_${10000 + comment}`, 'Thank you for the station’s cultural programmes.')) });
    }
    const id = url.pathname.split('/').at(-1);
    assert.ok(discovered.includes(id));
    return json(postData(id));
  } });
  let radioReads = 0;
  const radioHistory = createRadioHistory({ now: () => clock, radioStatus: async () => {
    radioReads++;
    return { station: 'Rayan FM', stale: false, updatedAt: new Date(clock).toISOString(), currentListeners: 23, peakListeners: 80 };
  } });
  const publishingCenter = createPublishingCenter({ now: () => clock });
  const publishingDiscovery = createPublishingDiscovery({ now: () => clock, logger: { error: line => logs.push(JSON.parse(line)) },
    feedReader: async (url, receivedEnv) => {
      assert.ok(Object.values(NEWS_FEEDS).includes(url));
      const response = await renderPublishingPublic(new Request(url), receivedEnv, publishingCenter);
      feeds.set(url, await response.clone().text()); return response;
    }, fetcher: async (url, init) => {
      assert.equal(url, NEWS_WEBSUB_HUB); hubCalls.push({ url, init });
      return new Response(null, { status: hubFailure ? 503 : 202 });
    } });
  const contentDiscovery = createContentDiscovery({ now: () => clock, logger: { error: line => logs.push(JSON.parse(line)) }, fetcher: async (url, init) => {
    assert.equal(url, NEWS_WEBSUB_HUB); hubCalls.push({ url, init }); return new Response(null, { status: hubFailure ? 503 : 202 });
  } });
  const worker = createCmsWorker({ facebookComments, radioHistory, publishingCenter, publishingDiscovery, contentDiscovery,
    logger: { error: line => logs.push(JSON.parse(line)) } });
  const snapshot = () => ({ posts: db.prepare('SELECT * FROM cms_publishing_posts ORDER BY id').all(),
    deliveries: db.prepare('SELECT * FROM cms_publishing_deliveries ORDER BY id').all(),
    removals: db.prepare('SELECT * FROM cms_publishing_removals ORDER BY delivery_id').all(), audit: db.prepare('SELECT * FROM cms_publishing_audit ORDER BY id').all() });
  return { db, env, worker, calls, graphCalls, hubCalls, feeds, logs, snapshot, radioReads: () => radioReads };
}

async function runScheduled(f) {
  const tasks = [];
  await f.worker.scheduled({ cron: '*/15 * * * *' }, f.env, { waitUntil: task => tasks.push(task) });
  await Promise.all(tasks);
  assert.equal(tasks.length, 4, 'The reporting cadence runs Facebook, radio history, News and public-content discovery independently');
}

function assertPriorJobs(f) {
  assert.equal(f.db.prepare('SELECT last_success_at FROM cms_facebook_comments_state').get().last_success_at, clock);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM cms_facebook_comments WHERE status=\'approved\'').get().n, 49);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM cms_facebook_comments WHERE source_deleted=1').get().n, 51);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM cms_facebook_comments').get().n, 400);
  assert.equal(f.graphCalls.filter(url => url.pathname.endsWith('/comments')).length, 3);
  const batches = f.graphCalls.filter(url => url.searchParams.has('ids') && url.searchParams.get('fields').includes('message'));
  assert.equal(batches.length, 5);
  assert.deepEqual(batches.map(url => url.searchParams.get('ids').split(',').length), [20, 20, 20, 20, 19]);
  assert.equal(f.radioReads(), 1);
  assert.deepEqual({ ...f.db.prepare('SELECT * FROM cms_radio_listener_history').get() }, { sampled_at: clock, observed_at: clock, current_listeners: 23, peak_listeners: 80 });
}

test('maximum reporting load and public discovery share the fifteen-minute invocation within 50 D1 binding calls', async t => {
  const f = fixture(); t.after(() => f.db.close());
  const before = f.snapshot();
  await runScheduled(f);
  assertPriorJobs(f);
  assert.equal(f.hubCalls.length, 4, JSON.stringify(f.logs));
  for (const [language, url] of Object.entries(NEWS_FEEDS)) {
    const state = f.db.prepare('SELECT * FROM cms_publishing_discovery WHERE language=?').get(language);
    assert.equal(state.notified_hash, await digest(f.feeds.get(url)));
    assert.equal(state.last_notified_at, clock); assert.equal(state.last_error, null);
    assert.equal(new URLSearchParams(f.hubCalls.find(call => new URLSearchParams(call.init.body).get('hub.url') === url).init.body).get('hub.mode'), 'publish');
    assert.ok(!f.feeds.get(url).includes('private-draft'));
  }
  for (const [language, url] of Object.entries(CONTENT_FEEDS)) {
    const state = f.db.prepare('SELECT * FROM cms_content_discovery WHERE language=?').get(language);
    assert.equal(state.last_notified_at, clock); assert.equal(state.last_error, null);
    assert.ok(f.hubCalls.some(call => new URLSearchParams(call.init.body).get('hub.url') === url));
  }
  assert.deepEqual(f.snapshot(), before);
  const counts = Object.fromEntries(['facebook', 'radio', 'discovery', 'publications', 'contentDiscovery', 'programs', 'careers'].map(name => [name, f.calls.filter(call => call.owner === name).length]));
  assert.equal(counts.radio, 2);
  assert.equal(counts.programs, 3, 'Both languages share one Programs snapshot');
  assert.equal(counts.careers, 2, 'Both languages share public positions and their last modification read');
  assert.ok(f.calls.length <= 50);
  assert.ok(f.calls.reduce((sum, call) => sum + call.statements, 0) > 300, 'Batches execute the full SQL workload without counting each statement as a binding request');
  assert.deepEqual(f.logs, []);
  t.diagnostic(JSON.stringify({ bindingCalls: f.calls.length, counts }));
});

test('hub failure does not prevent maximum Facebook refresh or real radio-history collection', async t => {
  const f = fixture({ hubFailure: true }); t.after(() => f.db.close());
  const before = f.snapshot();
  await runScheduled(f);
  assertPriorJobs(f);
  assert.equal(f.hubCalls.length, 4, JSON.stringify(f.logs));
  for (const language of Object.keys(NEWS_FEEDS)) {
    const state = f.db.prepare('SELECT * FROM cms_publishing_discovery WHERE language=?').get(language);
    assert.equal(state.notified_hash, null); assert.equal(state.last_error, 'hub_http');
    assert.equal(state.next_attempt_at, clock + 300000);
  }
  for (const language of Object.keys(CONTENT_FEEDS)) {
    const state = f.db.prepare('SELECT * FROM cms_content_discovery WHERE language=?').get(language);
    assert.equal(state.notified_hash, null); assert.equal(state.last_error, 'hub_http');
    assert.equal(state.next_attempt_at, clock + 300000);
  }
  assert.deepEqual(f.snapshot(), before);
  assert.ok(f.calls.length <= 50);
  assert.ok(!JSON.stringify(f.logs).includes('private-fixture-token'));
  t.diagnostic(JSON.stringify({ bindingCalls: f.calls.length, hubFailure: true }));
});

test('the CMS public content-feed route is read-only and never initiates a hub announcement', async t => {
  const f = fixture(); t.after(() => f.db.close());
  for (const language of ['ar', 'en']) {
    const response = await f.worker.fetch(new Request(CONTENT_FEEDS[language]), f.env, {});
    assert.equal(response.status, 200);
    assert.match(response.headers.get('Content-Type'), /application\/rss\+xml/);
    const body = await response.text();
    assert.ok(body.includes(`<language>${language}</language>`));
    assert.ok(body.includes('current-program') && body.includes('current-opportunity'));
    assert.ok(!body.includes('private-draft') && !body.includes('privacy_notice') && !body.includes('fixture-token'));
  }
  const before = f.calls.length;
  const blocked = await f.worker.fetch(new Request(CONTENT_FEEDS.ar, { method: 'POST', body: '{}' }), f.env, {});
  assert.equal(blocked.status, 405); assert.equal(f.calls.length, before);
  const admin = await f.worker.fetch(new Request('https://admin.rayanfm.net/content-updates.xml'), f.env, {});
  assert.equal(admin.status, 404); assert.equal(f.calls.length, before);
  assert.equal(f.hubCalls.length, 0);
});

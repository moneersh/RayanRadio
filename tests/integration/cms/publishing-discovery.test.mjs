import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createPublishingDiscovery } from '../../../server/cms/publishing-discovery.mjs';
import { createPublishingCenter } from '../../../server/cms/publishing.mjs';
import { renderPublishingPublic } from '../../../server/cms/publishing-public.mjs';
import { NEWS_FEEDS, NEWS_WEBSUB_HUB } from '../../../shared/news-discovery.mjs';

const migration = readFileSync(new URL('../../../deployment/cms/migrations/0017_publication_discovery.sql', import.meta.url), 'utf8');
const clock = Date.parse('2026-12-11T12:00:00Z');
const rss = (language, title = 'Public article') => `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>Rayan FM</title><link>https://rayanfm.net/news/</link><language>${language}</language><description>Public news</description><atom:link href="${NEWS_FEEDS[language]}" rel="self"/><atom:link href="${NEWS_WEBSUB_HUB}" rel="hub"/><item><title>${title}</title><link>https://rayanfm.net/news/public-article/</link><guid>public-article</guid></item></channel></rss>`;
const response = body => new Response(body, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
const digest = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(byte => byte.toString(16).padStart(2, '0')).join('');
const deferred = () => { let resolve; const promise = new Promise(complete => { resolve = complete; }); return { promise, resolve }; };

function fixture({ migrated = true } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  if (migrated) sqlite.exec(migration);
  let at = clock, behavior, hook;
  const requests = [], queries = [], logs = [], feeds = { ar: rss('ar'), en: rss('en') };
  const env = { CMS_SEARCH_DISCOVERY_ENABLED: 'true', CMS_PUBLISHING_ENABLED: 'false',
    PRIVATE_TOKEN: 'private-credential-never-use', AI: { run() { throw new Error('AI must never run'); } },
    CMS_DB: { prepare(sql) { return { bind(...args) { return { async first() {
      queries.push(sql); hook?.(sql, args);
      const row = sqlite.prepare(sql).get(...args); return row ? { ...row } : null;
    }, async all() {
      queries.push(sql); hook?.(sql, args);
      return { results: sqlite.prepare(sql).all(...args).map(row => ({ ...row })) };
    } }; } }; }, batch() { throw new Error('Public feed rendering cannot mutate editorial data'); } } };
  const feedReader = async (url, receivedEnv, init) => {
    assert.equal(receivedEnv, env, 'Only the injected public renderer receives the local binding context');
    requests.push({ url, init });
    const language = Object.keys(NEWS_FEEDS).find(key => NEWS_FEEDS[key] === url);
    return behavior ? behavior(url, init, language) : response(feeds[language]);
  };
  const fetcher = async (url, init) => {
    assert.equal(url, NEWS_WEBSUB_HUB, 'Network fetch is reserved for the external hub');
    requests.push({ url, init });
    return behavior ? behavior(url, init) : new Response(null, { status: 202 });
  };
  const discovery = createPublishingDiscovery({ now: () => at, feedReader, fetcher, logger: { error(line) { logs.push(JSON.parse(line)); } } });
  return { sqlite, env, discovery, requests, queries, logs, feeds, time: () => at, advance: ms => { at += ms; },
    state: language => ({ ...sqlite.prepare('SELECT * FROM cms_publishing_discovery WHERE language=?').get(language) }),
    fetch: value => { behavior = value; }, hook: value => { hook = value; }, close: () => sqlite.close() };
}

test('disabled discovery has no database, feed, AI or other side effects; configuration failures stay categorical', async t => {
  const f = fixture({ migrated: false }); t.after(f.close);
  for (const value of [undefined, false, 'false', 'TRUE']) {
    f.env.CMS_SEARCH_DISCOVERY_ENABLED = value;
    assert.deepEqual(await f.discovery.synchronize(f.env), { enabled: false, notified: 0, unchanged: 0, deferred: 0, failed: 0 });
  }
  assert.equal(f.queries.length, 0); assert.equal(f.requests.length, 0);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='cms_publishing_discovery'").get().n, 0);
  assert.equal((await f.discovery.synchronize({ CMS_SEARCH_DISCOVERY_ENABLED: 'true' })).failed, 2);
  f.env.CMS_SEARCH_DISCOVERY_ENABLED = 'true';
  assert.equal((await f.discovery.synchronize(f.env)).failed, 2);
  assert.equal(f.requests.length, 0);
  assert.deepEqual(new Set(f.logs.map(log => log.code)), new Set(['not_configured', 'storage_unavailable']));
  assert.equal(JSON.stringify(f.logs).includes('private-'), false);
  const unconfigured = createPublishingDiscovery({ fetcher() { throw new Error('Same-zone HTTP fetch must never be the default'); }, logger: null });
  assert.equal((await unconfigured.synchronize({ CMS_SEARCH_DISCOVERY_ENABLED: 'true', CMS_DB: f.env.CMS_DB })).failed, 2);
});

test('the actual SQL-backed public renderer exposes only published visible website articles, with no private editorial mutations', async t => {
  const f = fixture(); t.after(f.close);
  for (const name of ['0013_publishing', '0014_publication_expiry', '0015_publication_archive', '0016_publication_translations']) {
    f.sqlite.exec(readFileSync(new URL(`../../../deployment/cms/migrations/${name}.sql`, import.meta.url), 'utf8'));
  }
  const add = (id, { status, channel = 'website', removeAt = null, deletedAt = null } = {}) => {
    f.sqlite.prepare(`INSERT INTO cms_publishing_posts(id,title,slug,body,channels_json,state,created_at,updated_at,updated_by,mutation_token,remove_at,deleted_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, id === 'public-article' ? 'Public visible article' : 'PRIVATE_' + id, id,
    'Editorial body', JSON.stringify([channel]), status ? 'scheduled' : 'draft', clock, clock, 'fixture', id, removeAt, deletedAt);
    if (status) f.sqlite.prepare(`INSERT INTO cms_publishing_deliveries(id,post_id,channel,status,next_attempt_at,external_id,published_at,created_at,updated_at,mutation_token)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).run(id + '-job', id, channel, status, clock, status === 'published' ? id : null, status === 'published' ? clock : null, clock, clock, id);
  };
  add('public-article', { status: 'published' }); add('draft'); add('queued', { status: 'queued' });
  add('expired', { status: 'published', removeAt: clock - 1 });
  add('deleted', { status: 'published', deletedAt: clock });
  add('facebook-only', { status: 'published', channel: 'facebook' });
  add('removed', { status: 'published' });
  f.sqlite.prepare(`INSERT INTO cms_publishing_removals(delivery_id,due_at,status,next_attempt_at,removed_at,created_at,updated_at,mutation_token)
    VALUES('removed-job',?,'removed',?,?,?,?,'removed-fixture')`).run(clock - 1, clock - 1, clock, clock, clock);
  const before = f.sqlite.prepare('SELECT * FROM cms_publishing_posts ORDER BY id').all();
  const center = createPublishingCenter({ now: f.time });
  const bodies = [], hubCalls = [];
  const discovery = createPublishingDiscovery({ now: f.time, logger: null,
    feedReader: async (url, env) => {
      const reply = await renderPublishingPublic(new Request(url), env, center);
      bodies.push(await reply.clone().text()); return reply;
    },
    fetcher: async (url, init) => { hubCalls.push({ url, init }); return new Response(null, { status: 202 }); },
  });
  assert.equal((await discovery.synchronize(f.env)).notified, 2);
  assert.equal(bodies.length, 2);
  assert.ok(bodies.every(body => body.includes('Public visible article') && !body.includes('PRIVATE_')));
  assert.ok(hubCalls.every(call => call.url === NEWS_WEBSUB_HUB && !call.init.body.includes('PRIVATE_')));
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM cms_publishing_posts ORDER BY id').all(), before);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM cms_publishing_audit').get().n, 0);
  assert.ok(f.queries.length <= 20, 'Public rendering and discovery writes together fit the dedicated cron query budget');
  assert.equal((await discovery.synchronize(f.env)).unchanged, 2, 'Random response metadata does not change the deterministic RSS body hash');
  assert.equal(hubCalls.length, 2);
});

test('first run announces fixed Arabic and English topics, persists exact RSS hashes and deduplicates unchanged feeds', async t => {
  const f = fixture(); t.after(f.close);
  assert.deepEqual(await f.discovery.synchronize(f.env), { enabled: true, notified: 2, unchanged: 0, deferred: 0, failed: 0 });
  assert.ok(f.queries.length <= 20);
  assert.ok(f.queries.every(sql => sql.includes('cms_publishing_discovery')));
  const announcements = f.requests.filter(call => call.init.method === 'POST');
  assert.equal(announcements.length, 2);
  for (const [language, url] of Object.entries(NEWS_FEEDS)) {
    const state = f.state(language);
    assert.equal(state.notified_hash, await digest(f.feeds[language]));
    assert.equal(state.last_notified_at, clock); assert.equal(state.attempts, 0); assert.equal(state.next_attempt_at, 0);
    assert.equal(state.last_error, null); assert.equal(state.lease_token, null); assert.equal(state.lease_until, null);
    const call = announcements.find(item => new URLSearchParams(item.init.body).get('hub.url') === url);
    assert.equal(call.url, NEWS_WEBSUB_HUB);
    assert.deepEqual([...new URLSearchParams(call.init.body)], [['hub.mode', 'publish'], ['hub.url', url]]);
    assert.equal(call.init.headers['Content-Type'], 'application/x-www-form-urlencoded');
  }
  for (const call of f.requests) {
    assert.equal(call.init.credentials, 'omit');
    assert.equal(call.init.redirect, 'manual', 'The pinned Workers compatibility date rejects redirect:error before network I/O; manual mode never follows redirects');
    assert.equal(new Headers(call.init.headers).get('authorization'), null);
    assert.equal(new Headers(call.init.headers).get('cookie'), null);
    assert.ok([NEWS_WEBSUB_HUB, ...Object.values(NEWS_FEEDS)].includes(call.url));
  }
  assert.equal(JSON.stringify(announcements).includes('Public article'), false, 'Only topic URLs go to the hub');
  assert.equal(JSON.stringify(f.logs).includes('private-'), false);
  f.requests.length = 0; f.queries.length = 0;
  assert.deepEqual(await f.discovery.synchronize(f.env), { enabled: true, notified: 0, unchanged: 2, deferred: 0, failed: 0 });
  assert.equal(f.requests.length, 2, 'Each unchanged public feed is checked once without posting');
  assert.equal(f.queries.length, 2);
});

test('failed announcements persist backoff and announce the newest public feed rather than replaying an expired snapshot', async t => {
  const f = fixture(); t.after(f.close);
  f.fetch((url, init, language) => language ? response(f.feeds[language]) : new Response('private-provider-details', { status: 503 }));
  assert.equal((await f.discovery.synchronize(f.env)).failed, 2);
  for (const language of ['ar', 'en']) {
    assert.equal(f.state(language).notified_hash, null); assert.equal(f.state(language).attempts, 1);
    assert.equal(f.state(language).next_attempt_at, clock + 300000); assert.equal(f.state(language).last_error, 'hub_http');
  }
  const count = f.requests.length;
  assert.equal((await f.discovery.synchronize(f.env)).deferred, 2); assert.equal(f.requests.length, count);
  f.feeds.ar = rss('ar', 'Latest public article; expired item removed');
  f.advance(300000); f.fetch(null);
  assert.equal((await f.discovery.synchronize(f.env)).notified, 2);
  assert.equal(f.state('ar').notified_hash, await digest(f.feeds.ar));
  assert.equal(f.state('ar').last_error, null); assert.equal(f.state('ar').attempts, 0);
  assert.equal(JSON.stringify(f.logs).includes('private-provider-details'), false);
});

test('consecutive failures back off exponentially with a bounded interval and saturating attempt count', async t => {
  const f = fixture(); t.after(f.close);
  f.fetch(() => { throw new Error('private-network-auth-diagnostic'); });
  assert.equal((await f.discovery.synchronize(f.env)).failed, 2);
  f.advance(300000);
  assert.equal((await f.discovery.synchronize(f.env)).failed, 2);
  assert.equal(f.state('ar').attempts, 2); assert.equal(f.state('ar').next_attempt_at, f.time() + 600000);
  f.sqlite.prepare('UPDATE cms_publishing_discovery SET attempts=32,next_attempt_at=0').run();
  assert.equal((await f.discovery.synchronize(f.env)).failed, 2);
  assert.equal(f.state('ar').attempts, 32); assert.equal(f.state('ar').next_attempt_at, f.time() + 3600000);
  assert.equal(JSON.stringify(f.logs).includes('private-'), false);
});

test('overlapping invocations with the same snapshot announce each language once through conditional leases', async t => {
  const f = fixture(); t.after(f.close);
  const outcomes = await Promise.all([f.discovery.synchronize(f.env), f.discovery.synchronize(f.env)]);
  assert.equal(outcomes.reduce((sum, value) => sum + value.notified, 0), 2);
  assert.equal(outcomes.reduce((sum, value) => sum + value.deferred, 0), 2);
  assert.equal(f.requests.filter(call => call.init.method === 'POST').length, 2);
  assert.ok(f.queries.length <= 20, 'Both concurrent invocations stay within the per-invocation query budget');
});

test('expired lease recovery coalesces the latest feed and an old completion cannot overwrite the new receipt', async t => {
  const f = fixture(); t.after(f.close);
  const ready = deferred(), oldResponse = deferred(); let firstArabic = true;
  f.fetch((url, init, language) => {
    if (language) return response(f.feeds[language]);
    if (new URLSearchParams(init.body).get('hub.url') === NEWS_FEEDS.ar && firstArabic) {
      firstArabic = false; ready.resolve(); return oldResponse.promise;
    }
    return new Response(null, { status: 204 });
  });
  const original = f.discovery.synchronize(f.env); await ready.promise;
  f.advance(60001); f.feeds.ar = rss('ar', 'Current replacement after removal');
  const newer = await f.discovery.synchronize(f.env);
  assert.equal(newer.notified, 1);
  const notifiedHash = await digest(f.feeds.ar);
  assert.equal(f.state('ar').notified_hash, notifiedHash);
  oldResponse.resolve(new Response(null, { status: 202 }));
  const stale = await original;
  assert.equal(stale.deferred, 1); assert.equal(f.state('ar').notified_hash, notifiedHash);
  assert.equal(f.state('ar').last_notified_at, f.time()); assert.equal(f.state('ar').last_error, null);
});

test('a lease already expired when a delayed claim returns never sends a notification', async t => {
  const f = fixture(); t.after(f.close);
  let advanced = false;
  f.hook((sql, args) => {
    if (!advanced && sql.includes('SET lease_token=') && args[2] === 'ar') { advanced = true; f.advance(60001); }
  });
  const result = await f.discovery.synchronize(f.env);
  assert.equal(result.deferred, 1);
  assert.ok(f.requests.filter(call => call.init.method === 'POST').every(call => new URLSearchParams(call.init.body).get('hub.url') !== NEWS_FEEDS.ar));
});

test('invalid RSS, redirects, unsafe XML and malformed provider responses cannot become successful announcements', async t => {
  const cases = [
    () => new Response('private-html-login', { headers: { 'Content-Type': 'text/html' } }),
    () => response('<rss version="2.0"><channel></rss>'),
    language => response(rss(language).replace('</item>', '')),
    language => response(rss(language).replace('<title>Public article</title>', '<title>&private;</title>')),
    language => response(rss(language).replace('<channel>', '<!DOCTYPE channel SYSTEM "https://private.example/"><channel>')),
    language => response(rss(language).replace('rel="hub"', 'rel="private"')),
    language => response(rss(language).replace(`href="${NEWS_WEBSUB_HUB}"`, 'href="https://private.example/"')),
    language => response(rss(language).replace('xmlns:atom=', 'xmlns:private=')),
    () => response(new Uint8Array([0xff, 0xfe, 0xff])),
    () => new Response('private-redirect', { status: 302, headers: { Location: 'https://private.example/' } }),
    language => { const value = response(rss(language)); Object.defineProperty(value, 'redirected', { value: true }); return value; },
  ];
  for (const makeResponse of cases) {
    const f = fixture();
    try {
      f.fetch((url, init, language) => language ? makeResponse(language) : new Response(null, { status: 202 }));
      assert.equal((await f.discovery.synchronize(f.env)).failed, 2);
      assert.equal(f.requests.filter(call => call.init.method === 'POST').length, 0);
      assert.equal(f.state('ar').notified_hash, null); assert.ok(f.state('ar').next_attempt_at > f.time());
      assert.equal(JSON.stringify(f.logs).includes('private'), false);
    } finally { f.close(); }
  }
  for (const reply of [
    { status: 202, headers: new Headers() },
    new Response('private-hub-redirect', { status: 307, headers: { Location: 'https://private.example/' } }),
  ]) {
    const f = fixture(); t.after(f.close);
    f.fetch((url, init, language) => language ? response(f.feeds[language]) : reply);
    assert.equal((await f.discovery.synchronize(f.env)).failed, 2);
    assert.equal(f.state('ar').notified_hash, null);
  }
});

test('feed and hub bodies are bounded before successful receipts and no automatic HTTP retries occur', async t => {
  for (const kind of ['feed', 'hub']) {
    const f = fixture(); t.after(f.close);
    f.fetch((url, init, language) => {
      if (kind === 'feed' && language) return new Response('private-source', { headers: { 'Content-Type': 'application/rss+xml', 'Content-Length': '1048577' } });
      if (language) return response(f.feeds[language]);
      return new Response('x'.repeat(8193));
    });
    assert.equal((await f.discovery.synchronize(f.env)).failed, 2);
    assert.equal(f.state('ar').last_error, `${kind}_too_large`);
    assert.equal(f.state('ar').notified_hash, null);
    assert.equal(f.requests.length, kind === 'feed' ? 2 : 4);
  }
});

test('early HTTP, content-type and declared-size rejection cancels unread owned response bodies', async t => {
  for (const scenario of ['http', 'type', 'size', 'hub-http', 'hub-size']) {
    const f = fixture(); t.after(f.close); let cancelled = 0;
    f.fetch((url, init, language) => {
      if (scenario.startsWith('hub-') && language) return response(f.feeds[language]);
      const body = new ReadableStream({ cancel() { cancelled++; } });
      const status = scenario.endsWith('http') ? 503 : 200;
      const headers = { 'Content-Type': scenario === 'type' ? 'text/html' : 'application/rss+xml' };
      if (scenario.endsWith('size')) headers['Content-Length'] = '1048577';
      return new Response(body, { status, headers });
    });
    assert.equal((await f.discovery.synchronize(f.env)).failed, 2, scenario);
    assert.equal(cancelled, 2, scenario);
    assert.equal(f.state('ar').notified_hash, null);
  }
});

test('request deadlines include stalled response bodies and persist only categorical timeout diagnostics', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(); t.after(f.close);
  const ready = deferred(); let started = 0;
  f.fetch(() => {
    if (++started === 2) ready.resolve();
    return new Response(new ReadableStream({ pull() { return new Promise(() => {}); } }), { headers: { 'Content-Type': 'application/rss+xml' } });
  });
  const running = f.discovery.synchronize(f.env); await ready.promise;
  t.mock.timers.tick(8000);
  assert.equal((await running).failed, 2);
  assert.equal(f.state('ar').last_error, 'feed_timeout');
  assert.ok(f.requests.every(call => call.init.signal.aborted));
  assert.deepEqual(f.logs.map(log => log.code), ['feed_timeout', 'feed_timeout']);
});

test('a late feed response after the deadline is cancelled and cannot announce or update stored state', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(); t.after(f.close);
  const ready = deferred(), pending = { ar: deferred(), en: deferred() }; let started = 0, cancelled = 0;
  f.fetch((url, init, language) => {
    assert.ok(language, 'No hub post is permitted for an expired feed request');
    if (++started === 2) ready.resolve(); return pending[language].promise;
  });
  const running = f.discovery.synchronize(f.env); await ready.promise; t.mock.timers.tick(8000);
  assert.equal((await running).failed, 2);
  const queries = f.queries.length;
  for (const language of ['ar', 'en']) pending[language].resolve(new Response(new ReadableStream({ cancel() { cancelled++; } }), { headers: { 'Content-Type': 'application/rss+xml' } }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cancelled, 2); assert.equal(f.queries.length, queries); assert.equal(f.requests.length, 2);
  assert.equal(f.state('ar').notified_hash, null);
});

test('a stalled hub response body times out without recording its 2xx status as an accepted receipt', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(); t.after(f.close);
  const ready = deferred(); let started = 0, cancelled = 0;
  f.fetch((url, init, language) => {
    if (language) return response(f.feeds[language]);
    if (++started === 2) ready.resolve();
    return new Response(new ReadableStream({ pull() { return new Promise(() => {}); }, cancel() { cancelled++; } }), { status: 202 });
  });
  const running = f.discovery.synchronize(f.env); await ready.promise; t.mock.timers.tick(8000);
  assert.equal((await running).failed, 2); assert.equal(cancelled, 2);
  assert.equal(f.state('ar').last_error, 'hub_timeout'); assert.equal(f.state('ar').notified_hash, null);
});

test('missing seeded state and a failed commit remain safe and do not expose storage or provider messages', async t => {
  const f = fixture(); t.after(f.close);
  f.sqlite.prepare("DELETE FROM cms_publishing_discovery WHERE language='ar'").run();
  f.hook(sql => { if (sql.includes('SET notified_hash=')) throw new Error('private-sql-secret'); });
  assert.equal((await f.discovery.synchronize(f.env)).failed, 2);
  assert.ok(f.logs.every(log => ['state_missing', 'storage_unavailable'].includes(log.code)));
  assert.equal(JSON.stringify(f.logs).includes('private-'), false);
  assert.equal(f.state('en').notified_hash, null);
  assert.ok(f.state('en').next_attempt_at > f.time(), 'A failed receipt commit retries with backoff rather than claiming success');
});

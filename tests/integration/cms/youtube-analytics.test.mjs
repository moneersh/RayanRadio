import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createYouTubeAnalytics, createYouTubeLiveAnalytics } from '../../../server/cms/youtube-analytics.mjs';

const channelId = 'UCjCoA6w1QXUVmUfTqhPt8Yw';
const env = { CMS_YOUTUBE_CHANNEL_ID: channelId };
const scopes = [
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
];
const monetaryScope = 'https://www.googleapis.com/auth/yt-analytics-monetary.readonly';
const connection = {
  accessToken: 'private-owner-access-token', channelId, cacheIdentity: 'stored-connection-revision1', scopes,
  channel: { id: channelId, title: 'Rayan FM', thumbnail: 'https://yt3.ggpht.com/public-channel.jpg' },
};
const videoId = 'abcDEF012_-';
const startTime = Date.parse('2026-11-21T17:00:00Z');
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
});
const failure = (suffix, status) => value => value.code === `youtube_analytics_${suffix}` && value.status === status;
const metrics = {
  views: 1200, estimatedMinutesWatched: 360.5, subscribersGained: 5, subscribersLost: 2, averageViewDuration: 18.025,
  likes: 20, comments: 3, estimatedRevenue: 12.4, estimatedAdRevenue: 9.3, monetizedPlaybacks: 100, cpm: 3.2, playbackBasedCpm: 4.1,
};
const counts = new Set(['views', 'subscribersGained', 'subscribersLost', 'likes', 'comments', 'monetizedPlaybacks']);

function providerReport(url, { empty = false } = {}) {
  const requested = url.searchParams.get('metrics').split(',');
  const dimensions = url.searchParams.get('dimensions')?.split(',') || [];
  const dimensionValues = { day: url.searchParams.get('endDate'), video: videoId, country: 'SY' };
  return {
    kind: 'youtubeAnalytics#resultTable',
    columnHeaders: [
      ...dimensions.map(name => ({ name, columnType: 'DIMENSION', dataType: 'STRING' })),
      ...requested.map(name => ({ name, columnType: 'METRIC', dataType: counts.has(name) ? 'INTEGER' : 'FLOAT' })),
    ],
    ...(empty ? {} : { rows: [[...dimensions.map(name => dimensionValues[name]), ...requested.map(name => metrics[name])]] }),
  };
}

function fixture({ empty = false, intercept, transform } = {}) {
  const clock = { value: startTime };
  const calls = [];
  const logs = [];
  const fetchImpl = async (value, options) => {
    const url = new URL(value);
    calls.push({ url, options });
    const response = await intercept?.(url, options, calls);
    if (response !== undefined) return response;
    const data = url.hostname === 'youtubeanalytics.googleapis.com' ? providerReport(url, { empty }) : {
      items: [{ id: videoId, snippet: { channelId, title: 'Actual interview title', thumbnails: {
        medium: { url: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` },
      } }, status: { privacyStatus: 'public' } }],
    };
    transform?.(url, data);
    return json(data);
  };
  const report = createYouTubeAnalytics({ fetchImpl, now: () => clock.value, logger: { error(value) { logs.push(value); } } });
  return { report, clock, calls, logs };
}

test('owner reports use fixed APIs, pinned channel and native metrics without disclosing OAuth tokens', async () => {
  const context = fixture();
  const result = await context.report(env, { connection });
  assert.equal(result.channelId, channelId);
  assert.deepEqual(result.channel, connection.channel);
  assert.equal(result.range, '28d');
  assert.deepEqual(result.summary, Object.fromEntries(Object.entries(metrics).slice(0, 7)));
  assert.deepEqual(result.videos[0], {
    videoId, title: 'Actual interview title', thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
    views: 1200, estimatedMinutesWatched: 360.5, averageViewDuration: 18.025, likes: 20, comments: 3,
  });
  assert.equal(context.calls.length, 5);
  for (const { url, options } of context.calls) {
    assert.equal(url.protocol, 'https:');
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'manual');
    assert.equal(options.headers.Authorization, `Bearer ${connection.accessToken}`);
    assert.equal(options.headers.Cookie, undefined);
    assert.equal(url.href.includes(connection.accessToken), false);
    if (url.hostname === 'youtubeanalytics.googleapis.com') assert.equal(url.searchParams.get('ids'), `channel==${channelId}`);
    else {
      assert.equal(url.href.startsWith('https://www.googleapis.com/youtube/v3/videos?'), true);
      assert.equal(url.searchParams.get('id'), videoId);
      assert.equal(url.searchParams.get('maxResults'), null, 'videos.list forbids maxResults with explicit id');
      assert.equal(url.searchParams.get('key'), null);
    }
  }
  assert.equal(JSON.stringify(result).includes(connection.accessToken), false);
  assert.equal(JSON.stringify(result).includes(connection.cacheIdentity), false);
  assert.equal(result.cache.cached, false);
});

test('all date ranges request completed Pacific civil days and bounded documented report dimensions', async () => {
  for (const [range, days, startDate] of [['7d', 7, '2026-11-14'], ['28d', 28, '2026-10-24'], ['90d', 90, '2026-08-23']]) {
    const context = fixture();
    const result = await context.report(env, { range, connection });
    assert.deepEqual(result.period, { days, startDate, endDate: '2026-11-20', timeZone: 'America/Los_Angeles', dataThrough: null });
    const reports = context.calls.filter(call => call.url.hostname === 'youtubeanalytics.googleapis.com');
    assert.deepEqual(reports.map(call => call.url.searchParams.get('dimensions')), [null, 'day', 'country', 'video']);
    for (const { url } of reports) {
      assert.equal(url.searchParams.get('startDate'), startDate);
      assert.equal(url.searchParams.get('endDate'), '2026-11-20');
    }
    assert.equal(reports[1].url.searchParams.get('maxResults'), String(days));
    assert.equal(reports[1].url.searchParams.get('sort'), 'day');
    assert.equal(reports[3].url.searchParams.get('sort'), '-views');
    assert.equal(reports[3].url.searchParams.get('maxResults'), '10');
  }
});

test('valid missing rows remain no-data nulls and missing recent activity days are never filled with fabricated zeroes', async () => {
  const empty = fixture({ empty: true });
  const result = await empty.report(env, { connection: { ...connection, scopes: [...scopes, monetaryScope] } });
  assert.ok(Object.values(result.summary).every(value => value === null));
  assert.deepEqual(result.daily, []);
  assert.deepEqual(result.countries, []);
  assert.deepEqual(result.videos, []);
  assert.equal(result.revenue.status, 'unavailable');
  assert.equal(result.revenue.reason, 'no_data');
  assert.equal(result.revenue.estimatedRevenue, null);
  assert.equal(empty.calls.length, 5, 'No videos.list call is needed without ranked videos');
  const delayed = fixture({ transform(url, data) {
    if (url.searchParams.get('dimensions') === 'day') data.rows[0][0] = '2026-11-18';
  } });
  const report = await delayed.report(env, { connection });
  assert.equal(report.daily.length, 1);
  assert.equal(report.daily[0].date, '2026-11-18');
  assert.equal(report.period.dataThrough, null);
  assert.equal(report.dataQuality.mayBeDelayed, true);
});

test('revenue is queried separately only with monetary scope and explicit reported zero remains available', async () => {
  const context = fixture();
  const base = await context.report(env, { connection });
  assert.equal(base.revenue.status, 'not_authorized');
  assert.equal(base.revenue.reason, 'monetary_scope_required');
  assert.equal(base.revenue.estimatedRevenue, null);
  const authorized = await context.report(env, { connection: { ...connection, scopes: [...scopes, monetaryScope] } });
  assert.equal(authorized.revenue.status, 'available');
  assert.equal(authorized.revenue.currency, 'USD');
  assert.equal(authorized.revenue.estimatedRevenue, 12.4);
  assert.equal(authorized.revenue.playbackBasedCpm, 4.1);
  assert.equal(authorized.revenue.rpm, 12.4 / 1200 * 1000);
  const monetaryCalls = context.calls.filter(call => call.url.searchParams.get('currency') === 'USD');
  assert.equal(monetaryCalls.length, 1);
  assert.equal(monetaryCalls[0].url.searchParams.get('metrics'), 'estimatedRevenue,estimatedAdRevenue,monetizedPlaybacks,cpm,playbackBasedCpm');
  const zero = fixture({ transform(url, data) {
    if (url.searchParams.get('currency') === 'USD') data.rows[0] = [0, 0, 0, 0, 0];
  } });
  assert.equal((await zero.report(env, { connection: { ...connection, scopes: [scopes[0], monetaryScope] } })).revenue.estimatedRevenue, 0);
});

test('monetary denial, missing data, invalid shape or transient failure never breaks core reports or fabricates revenue', async () => {
  for (const [response, status, reason] of [
    [() => json({ error: { message: 'private-non-YPP-or-permission-error' } }, 403), 'not_authorized', 'youtube_analytics_permission_denied'],
    [() => json({ error: 'expired-token' }, 401), 'not_authorized', 'youtube_analytics_reconnect_required'],
    [() => json({ bad: 'shape' }), 'unavailable', 'youtube_analytics_invalid_response'],
    [() => json({ error: 'quota-private' }, 429, { 'Retry-After': '120' }), 'unavailable', 'youtube_analytics_rate_limited'],
  ]) {
    const context = fixture({ intercept(url) { if (url.searchParams.get('currency')) return response(); } });
    const result = await context.report(env, { connection: { ...connection, scopes: [...scopes, monetaryScope] } });
    assert.equal(result.summary.views, 1200);
    assert.equal(result.revenue.status, status);
    assert.equal(result.revenue.reason, reason);
    for (const name of ['estimatedRevenue', 'estimatedAdRevenue', 'monetizedPlaybacks', 'cpm', 'playbackBasedCpm', 'rpm']) assert.equal(result.revenue[name], null);
    assert.equal(JSON.stringify(result).includes('private'), false);
  }
});

test('video metadata is public, channel-owned and optional, with no untrusted image URL or arbitrary ID fetched', async () => {
  for (const change of [
    data => { data.items[0].status.privacyStatus = 'private'; },
    data => { data.items[0].snippet.channelId = 'UCXXXXXXXXXXXXXXXXXXXXXX'; },
    data => { data.items[0].id = 'untrustedID'; },
  ]) {
    const context = fixture({ transform(url, data) { if (url.hostname === 'www.googleapis.com') change(data); } });
    const report = await context.report(env, { connection });
    assert.equal(report.videos[0].videoId, videoId);
    assert.equal(report.videos[0].title, null);
    assert.equal(report.videos[0].thumbnailUrl, null);
  }
  const unsafe = fixture({ transform(url, data) {
    if (url.hostname === 'www.googleapis.com') data.items[0].snippet.thumbnails.medium.url = 'https://evil.example/private-token';
  } });
  assert.equal((await unsafe.report(env, { connection })).videos[0].thumbnailUrl, null);
  const denied = fixture({ intercept(url) { if (url.hostname === 'www.googleapis.com') return json({ error: 'denied' }, 403); } });
  const report = await denied.report(env, { connection });
  assert.equal(report.videos[0].title, null);
  assert.equal(report.videos[0].views, 1200);
  assert.equal(report.dataQuality.videoMetadataAvailable, false);
});

test('report caches coalesce requests, isolate response copies and enforce refresh cooldown and credential rotation', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const context = fixture({ async intercept() { await gate; } });
  const one = context.report(env, { connection });
  const two = context.report(env, { connection });
  release();
  assert.deepEqual((await one).summary, (await two).summary);
  assert.equal(context.calls.length, 5);
  const first = await one;
  first.summary.views = 999;
  assert.equal((await context.report(env, { connection })).summary.views, 1200);
  assert.equal((await context.report(env, { connection })).cache.cached, true);
  await assert.rejects(() => context.report(env, { connection, refresh: true }), failure('refresh_limited', 429));
  context.clock.value += 60001;
  assert.equal((await context.report(env, { connection, refresh: true })).cache.cached, false);
  context.clock.value += 15 * 60000 + 1;
  assert.equal((await context.report(env, { connection })).cache.cached, false);
  const prior = context.calls.length;
  await context.report(env, { connection: { ...connection, accessToken: 'rotated-private-token' } });
  await context.report(env, { connection: { ...connection, cacheIdentity: 'reconnected-revision2' } });
  assert.equal(context.calls.length, prior + 10);
});

test('Pacific midnight invalidates cached date windows before their TTL expires, including the DST boundary', async () => {
  const context = fixture();
  context.clock.value = Date.parse('2026-03-09T06:58:00Z'); // March8 23:58PDT, after DST started.
  const first = await context.report(env, { connection, range: '7d' });
  assert.equal(first.period.startDate, '2026-03-01');
  assert.equal(first.period.endDate, '2026-03-07');
  context.clock.value += 3 * 60000;
  const next = await context.report(env, { connection, range: '7d' });
  assert.ok(Date.parse(first.cache.expiresAt) > context.clock.value);
  assert.equal(next.cache.cached, false);
  assert.equal(next.period.startDate, '2026-03-02');
  assert.equal(next.period.endDate, '2026-03-08');
});

test('invalid setup, unauthorized channel, scopes and token fail before network access, including on cache hits', async () => {
  const context = fixture();
  await context.report(env, { connection });
  const count = context.calls.length;
  for (const [badEnv, input, code, status] of [
    [{}, { connection }, 'not_configured', 503],
    [env, {}, 'not_connected', 409],
    [env, { connection: { ...connection, channelId: 'UCXXXXXXXXXXXXXXXXXXXXXX' } }, 'channel_mismatch', 403],
    [env, { connection: { ...connection, channel: { id: 'UCXXXXXXXXXXXXXXXXXXXXXX' } } }, 'channel_mismatch', 403],
    [env, { connection: { ...connection, scopes: [scopes[1]] } }, 'scope_required', 403],
    [env, { connection: { ...connection, scopes: [scopes[0]] } }, 'scope_required', 403],
    [env, { connection: { ...connection, accessToken: 'invalid\r\nToken' } }, 'reconnect_required', 401],
    [env, { connection, range: '1d' }, 'invalid_range', 400],
    [env, { connection, range: '__proto__' }, 'invalid_range', 400],
    [env, { connection, refresh: '1' }, 'invalid_range', 400],
  ]) await assert.rejects(() => context.report(badEnv, input), failure(code, status));
  assert.equal(context.calls.length, count);
});

test('upstream authentication, permissions and long quota errors remain distinct, bounded and secret-free', async () => {
  for (const [status, code] of [[401, 'reconnect_required'], [403, 'permission_denied'], [429, 'rate_limited']]) {
    const context = fixture({ intercept(url) {
      if (!url.searchParams.has('dimensions')) return json({ error: { message: `private upstream ${connection.accessToken}` } }, status, { 'Retry-After': '120' });
    } });
    let thrown;
    try { await context.report(env, { connection }); } catch (error) { thrown = error; }
    assert.ok(failure(code, status)(thrown));
    const visible = JSON.stringify({ error: thrown, message: thrown.message, logs: context.logs });
    assert.equal(visible.includes(connection.accessToken), false);
    assert.equal(visible.includes('private upstream'), false);
    const count = context.calls.length;
    await assert.rejects(() => context.report(env, { connection }), failure('refresh_limited', 429));
    assert.equal(context.calls.length, count);
  }
});

test('a transient response retries once while malformed data is never retried into a successful report', async () => {
  let attempts = 0;
  const context = fixture({ intercept(url) {
    if (url.hostname === 'youtubeanalytics.googleapis.com' && !url.searchParams.has('dimensions') && attempts++ === 0) return json({ error: 'temporary' }, 503);
  } });
  assert.equal((await context.report(env, { connection })).summary.views, 1200);
  assert.equal(attempts, 2);
});

test('invalid Google table headers, row shapes, numeric values and dimensions cannot masquerade as analytics', async () => {
  const changes = [
    data => { data.columnHeaders[0].name = 'unknownMetric'; },
    data => { data.columnHeaders[0].columnType = 'DIMENSION'; },
    data => { data.columnHeaders[0].dataType = 'STRING'; },
    data => { data.rows[0].pop(); },
    data => { data.rows[0][0] = -1; },
    data => { data.rows[0][0] = 1.5; },
    data => { data.rows[0][0] = 'Infinity'; },
    data => { data.rows[0][0] = Number.MAX_SAFE_INTEGER + 1; },
    data => { data.rows.push([...data.rows[0]]); },
  ];
  for (const change of changes) {
    const context = fixture({ transform(url, data) { if (!url.searchParams.has('dimensions') && url.hostname === 'youtubeanalytics.googleapis.com') change(data); } });
    await assert.rejects(() => context.report(env, { connection }), failure('invalid_response', 502));
  }
  for (const [dim, value] of [['day', '2026-11-30'], ['day', '2026-02-30'], ['country', 'Syria'], ['video', 'https://evil.example']]) {
    const context = fixture({ transform(url, data) { if (url.searchParams.get('dimensions') === dim) data.rows[0][0] = value; } });
    await assert.rejects(() => context.report(env, { connection }), failure('invalid_response', 502));
  }
});

test('parser diagnostics expose only known report/field names and structural metadata, never raw provider values', async () => {
  for (const [dimensionName, alter, expected] of [
    ['country', data => { data.rows[0][0] = 'private-country-text-and-token'; }, { report: 'countries', stage: 'dimension_format', field: 'country', type: 'string', headerCount: 3, rowCount: 1, position: 0, rowPosition: 0 }],
    [null, data => { data.rows[0][0] = 'private-metric-value-and-token'; }, { report: 'summary', stage: 'metric_syntax', field: 'views', type: 'string', dataType: 'INTEGER', headerCount: 7, rowCount: 1, position: 0, rowPosition: 0 }],
    [null, data => { data.columnHeaders[0].name = 'private-provider-header'; }, { report: 'summary', stage: 'header_name', field: 'views', headerCount: 7, rowCount: 1, position: 0 }],
  ]) {
    const context = fixture({ transform(url, data) {
      if (url.hostname === 'youtubeanalytics.googleapis.com' && url.searchParams.get('dimensions') === dimensionName) alter(data);
    } });
    let thrown;
    try { await context.report(env, { connection }); } catch (error) { thrown = error; }
    assert.equal(thrown.code, 'youtube_analytics_invalid_response');
    assert.deepEqual(thrown.diagnostic, expected);
    assert.deepEqual(JSON.parse(context.logs[0]).diagnostic, expected);
    const logged = JSON.stringify({ error: thrown, logs: context.logs });
    assert.equal(logged.includes('private-'), false);
    assert.equal(logged.includes('1200'), false, 'Observed metric counts are not diagnostic fields');
    assert.equal(logged.includes('youtubeanalytics.googleapis.com'), false);
  }
});

test('signed integer likes returned by YouTube remain unchanged in daily, summary and ranked-video reports', async () => {
  const context = fixture({ transform(url, data) {
    if (url.hostname !== 'youtubeanalytics.googleapis.com') return;
    const column = data.columnHeaders.findIndex(header => header.name === 'likes');
    if (column >= 0) data.rows[0][column] = url.searchParams.get('dimensions') === 'day' ? '-3' : -2;
  } });
  const report = await context.report(env, { connection, range: '90d' });
  assert.equal(report.summary.likes, -2);
  assert.equal(report.daily[0].likes, -3);
  assert.equal(report.videos[0].likes, -2);
  assert.equal(report.summary.views, 1200);
  assert.equal(context.logs.length, 0);
});

test('signed likes still require safe integers and other activity metrics still reject negative values', async () => {
  for (const [name, value] of [
    ['likes', -1.5], ['likes', '-1.5'], ['likes', -9007199254740992], ['likes', '-9007199254740992'],
    ['views', -1], ['estimatedMinutesWatched', -1], ['subscribersGained', -1], ['subscribersLost', -1],
    ['averageViewDuration', -1], ['comments', -1],
  ]) {
    const context = fixture({ transform(url, data) {
      if (url.hostname !== 'youtubeanalytics.googleapis.com' || url.searchParams.get('dimensions') !== 'day') return;
      const column = data.columnHeaders.findIndex(header => header.name === name);
      data.rows[0][column] = value;
    } });
    await assert.rejects(() => context.report(env, { connection, range: '90d' }), failure('invalid_response', 502));
    const diagnostic = JSON.parse(context.logs[0]).diagnostic;
    assert.equal(diagnostic.report, 'daily');
    assert.equal(diagnostic.field, name);
    assert.equal(diagnostic.stage, name === 'likes' ? Math.abs(Number(value)) > Number.MAX_SAFE_INTEGER ? 'metric_bounds' : 'metric_integer' : 'metric_negative');
  }
});

test('oversized, redirect and non-JSON provider responses never become successful reports', async () => {
  for (const response of [
    () => json({ ignored: 'x'.repeat(524289) }),
    () => new Response('{}', { headers: { 'Content-Type': 'text/html' } }),
    () => new Response('', { status: 302, headers: { Location: 'https://evil.example' } }),
    () => new Response('{broken', { headers: { 'Content-Type': 'application/json' } }),
  ]) {
    const context = fixture({ intercept(url) { if (!url.searchParams.has('dimensions')) return response(); } });
    await assert.rejects(() => context.report(env, { connection }), error => error.status === 502);
  }
});

test('bounded request timeout covers stalled fetches and response bodies without publishing zero metrics', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const stalledBody of [false, true]) {
    let started;
    const ready = new Promise(resolve => { started = resolve; });
    let signal;
    const context = fixture({ intercept(url, options) {
      if (url.searchParams.has('dimensions')) return;
      signal = options.signal;
      if (!stalledBody) { started(); return new Promise(() => {}); }
      return new Response(new ReadableStream({ pull() { started(); return new Promise(() => {}); } }), {
        headers: { 'Content-Type': 'application/json' },
      });
    } });
    const pending = context.report(env, { connection });
    const rejected = assert.rejects(pending, failure('timeout', 504));
    await ready;
    t.mock.timers.tick(5000);
    await rejected;
    assert.equal(signal.aborted, true);
  }
});

function liveFixture({ empty = false, intercept, transform } = {}) {
  const clock = { value: startTime };
  const calls = [];
  const logs = [];
  const liveConnection = { ...connection, scopes: [scopes[0]] };
  const read = createYouTubeLiveAnalytics({
    now: () => clock.value, logger: { error(value) { logs.push(value); } },
    async fetchImpl(value, options) {
      const url = new URL(value);
      calls.push({ url, options });
      const response = await intercept?.(url, options, calls);
      if (response !== undefined) return response;
      const data = url.pathname.endsWith('/liveBroadcasts') ? {
        items: empty ? [] : [{ id: videoId, snippet: { channelId, title: 'Rayan live' }, status: { lifeCycleStatus: 'live' } }],
      } : {
        items: [{ id: videoId, snippet: { channelId, title: 'Rayan live', liveBroadcastContent: 'live', thumbnails: {
          medium: { url: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` },
        } }, status: { privacyStatus: 'public' }, liveStreamingDetails: {
          concurrentViewers: '12', actualStartTime: '2026-11-21T16:00:00Z',
        } }],
      };
      transform?.(url, data);
      return json(data);
    },
  });
  return { read: () => read(env, { connection: liveConnection }), rawRead: read, liveConnection, clock, calls, logs };
}

test('live monitoring needs only youtube.readonly and uses bounded active-broadcast and exact-ID video requests', async () => {
  const context = liveFixture();
  const result = await context.read();
  assert.deepEqual(result, {
    status: 'available', reason: null, generatedAt: new Date(startTime).toISOString(),
    streams: [{ videoId, title: 'Rayan live', thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`, concurrentViewers: 12, actualStartTime: '2026-11-21T16:00:00.000Z' }],
  });
  assert.equal(context.calls.length, 2);
  const [broadcasts, details] = context.calls;
  assert.equal(broadcasts.url.origin + broadcasts.url.pathname, 'https://www.googleapis.com/youtube/v3/liveBroadcasts');
  assert.equal(broadcasts.url.searchParams.get('broadcastStatus'), 'active');
  assert.equal(broadcasts.url.searchParams.get('broadcastType'), 'all');
  assert.equal(broadcasts.url.searchParams.get('part'), 'id,snippet,status');
  assert.equal(broadcasts.url.searchParams.get('maxResults'), '5');
  assert.equal(broadcasts.url.searchParams.get('mine'), null, 'mine and broadcastStatus are mutually exclusive');
  assert.equal(details.url.searchParams.get('id'), videoId);
  assert.equal(details.url.searchParams.get('maxResults'), null);
  assert.equal(details.url.searchParams.get('part'), 'liveStreamingDetails,snippet,status');
  for (const { url, options } of context.calls) {
    assert.equal(options.redirect, 'manual');
    assert.equal(options.headers.Authorization, `Bearer ${connection.accessToken}`);
    assert.equal(url.href.includes(connection.accessToken), false);
    assert.equal(url.searchParams.has('key'), false);
    assert.equal(url.pathname.includes('/search'), false);
  }
  assert.equal(JSON.stringify(result).includes(connection.accessToken), false);
});

test('successful empty live lists are available while missing viewers stay null and actual zero is retained', async () => {
  const empty = liveFixture({ empty: true });
  assert.deepEqual((await empty.read()).streams, []);
  assert.equal((await empty.read()).status, 'available');
  assert.equal(empty.calls.length, 1);
  for (const [value, expected] of [[undefined, null], ['0', 0]]) {
    const context = liveFixture({ transform(url, data) {
      if (url.pathname.endsWith('/videos')) {
        data.items[0].liveStreamingDetails.concurrentViewers = value;
        delete data.items[0].liveStreamingDetails.actualStartTime;
      }
    } });
    const result = await context.read();
    assert.equal(result.streams[0].concurrentViewers, expected);
    assert.equal(result.streams[0].actualStartTime, null);
  }
});

test('ended or no-longer-live videos are not presented as current concurrent viewers', async () => {
  for (const ended of [false, true]) {
    const context = liveFixture({ transform(url, data) {
      if (url.pathname.endsWith('/videos')) {
        if (ended) data.items[0].liveStreamingDetails.actualEndTime = '2026-11-21T16:59:00Z';
        else data.items[0].snippet.liveBroadcastContent = 'none';
      }
    } });
    const result = await context.read();
    assert.equal(result.status, 'available');
    assert.deepEqual(result.streams, []);
  }
});

test('live permission and malformed responses produce unavailable, not a fabricated no-broadcast result', async () => {
  const denied = liveFixture({ intercept() { return json({ error: { reason: 'liveStreamingNotEnabled', message: 'private-provider-detail' } }, 403); } });
  const result = await denied.read();
  assert.equal(result.status, 'unavailable');
  assert.equal(result.reason, 'youtube_analytics_permission_denied');
  assert.deepEqual(result.streams, []);
  assert.equal(JSON.stringify({ result, logs: denied.logs }).includes('private-provider-detail'), false);
  for (const change of [
    data => { data.items[0].snippet.channelId = 'UCXXXXXXXXXXXXXXXXXXXXXX'; },
    data => { data.items[0].id = 'https://evil.example'; },
    data => { data.items.push(data.items[0]); },
  ]) {
    const context = liveFixture({ transform(url, data) { if (url.pathname.endsWith('/liveBroadcasts')) change(data); } });
    const report = await context.read();
    assert.equal(report.status, 'unavailable');
    assert.equal(report.reason, 'youtube_analytics_invalid_response');
    assert.equal(context.calls.length, 1, 'Untrusted broadcast IDs are never sent to videos.list');
  }
  for (const change of [
    data => { data.items[0].snippet.channelId = 'UCXXXXXXXXXXXXXXXXXXXXXX'; },
    data => { data.items[0].liveStreamingDetails.concurrentViewers = '-1'; },
    data => { data.items[0].liveStreamingDetails.concurrentViewers = 'NaN'; },
    data => { data.items[0].liveStreamingDetails.actualStartTime = 'not-a-timestamp'; },
  ]) {
    const context = liveFixture({ transform(url, data) { if (url.pathname.endsWith('/videos')) change(data); } });
    assert.equal((await context.read()).status, 'unavailable');
  }
});

test('live cache coalesces and isolates copies for thirty seconds, including failures, without bypassing channel or scope checks', async () => {
  const context = liveFixture();
  const [one, two] = await Promise.all([context.read(), context.read()]);
  assert.deepEqual(one, two);
  assert.equal(context.calls.length, 2);
  one.streams[0].concurrentViewers = 999;
  assert.equal((await context.read()).streams[0].concurrentViewers, 12);
  context.clock.value += 30000;
  await context.read();
  assert.equal(context.calls.length, 4);
  await context.rawRead(env, { connection: { ...context.liveConnection, cacheIdentity: 'rotated-live-connection' } });
  assert.equal(context.calls.length, 6);
  await assert.rejects(() => context.rawRead(env, { connection: { ...context.liveConnection, channelId: 'wrong-channel' } }), failure('channel_mismatch', 403));
  await assert.rejects(() => context.rawRead(env, { connection: { ...context.liveConnection, scopes: [] } }), failure('scope_required', 403));
  assert.equal(context.calls.length, 6);
  const denied = liveFixture({ intercept() { return json({ error: 'not-authorized' }, 403); } });
  assert.equal((await denied.read()).status, 'unavailable');
  assert.equal((await denied.read()).status, 'unavailable');
  assert.equal(denied.calls.length, 1, 'Denied live requests also have a bounded cache to prevent repeated provider calls');
});

test('live monitoring has bounded timeout and does not affect separately cached historical reports', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  let signal;
  const live = liveFixture({ intercept(_url, options) {
    signal = options.signal;
    started();
    return new Promise(() => {});
  } });
  const historical = fixture();
  await historical.report(env, { connection });
  const pending = live.read();
  await ready;
  t.mock.timers.tick(5000);
  assert.equal((await pending).reason, 'youtube_analytics_timeout');
  assert.equal(signal.aborted, true);
  assert.equal((await historical.report(env, { connection })).cache.cached, true);
  assert.equal(historical.calls.length, 5);
});

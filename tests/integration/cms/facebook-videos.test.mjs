import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFacebookVideoAnalytics } from '../../../server/cms/facebook-videos.mjs';

const pageId = '160133870515753', videoId = '900000001';
const env = { META_PAGE_ID: pageId, META_GRAPH_VERSION: 'v27.0', META_PAGE_ACCESS_TOKEN: 'private-meta-video-token' };
const time = Date.parse('2026-12-29T12:00:00Z');
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const failed = (code, status) => error => error.code === `facebook_analytics_${code}` && error.status === status;
const post = (index = 1, target = videoId) => ({
  id: `${pageId}_${index}`, from: { id: pageId }, created_time: '2026-12-28T12:00:00+0000', is_published: true,
  permalink_url: `https://facebook.com/${pageId}_${index}`,
  attachments: { data: [{ media_type: 'video', type: 'video_inline', target: { id: target } }] },
});
function fixture({ intercept, transform, posts = [post()] } = {}) {
  const calls = [], logs = [], clock = { value: time };
  const report = createFacebookVideoAnalytics({ now: () => clock.value, logger: { error(value) { logs.push(value); } },
    async fetchImpl(value, options) {
      const url = new URL(value); calls.push({ url, options });
      const response = await intercept?.(url, options, calls);
      if (response !== undefined) return response;
      let data;
      if (url.pathname.endsWith('/me')) data = { id: pageId, name: 'Rayan FM 90.2' };
      else if (url.pathname.endsWith('/published_posts')) data = { data: structuredClone(posts), paging: {
        next: `https://evil.example/?access_token=${env.META_PAGE_ACCESS_TOKEN}`, cursors: { after: 'SAFE_after-2=' },
      } };
      else if (url.pathname.endsWith('/video_insights')) {
        const name = url.searchParams.get('metric');
        data = { data: [{ name, period: 'lifetime', values: [{ value: name === 'total_video_views' ? 1234 : 12345 }] }] };
      } else {
        const id = url.pathname.split('/').at(-1);
        data = { id, from: { id: pageId }, title: 'Page-owned video', created_time: '2026-12-28T10:00:00+0000',
          permalink_url: `https://www.facebook.com/watch/?v=${id}&access_token=private-url-token` };
      }
      transform?.(url, data);
      return json(data);
    },
  });
  return { report, calls, logs, clock };
}

test('verifies Page and video ownership before fixed read-only insight calls and converts only documented US cents', async () => {
  const context = fixture();
  const result = await context.report(env, { range: '7d' });
  assert.equal(context.calls[0].url.pathname, '/v27.0/me');
  assert.deepEqual(result.page, { id: pageId, name: 'Rayan FM 90.2' });
  assert.equal(result.scope, 'published_video_sample');
  assert.equal(result.metricPeriod, 'lifetime');
  assert.equal(result.limit, 10);
  assert.equal(result.status, 'available');
  assert.equal(result.items.length, 1);
  const item = result.items[0];
  assert.equal(item.views.value, 1234);
  assert.equal(item.estimatedEarnings.value, 123.45);
  assert.equal(item.estimatedEarnings.currency, 'USD');
  assert.equal(item.estimatedEarnings.unit, 'major_currency');
  assert.equal(item.estimatedEarnings.source, 'total_video_ad_break_earnings');
  assert.equal(item.estimatedEarnings.period, 'lifetime');
  assert.equal(item.url, `https://www.facebook.com/watch/?v=${videoId}`);
  const identityIndex = context.calls.findIndex(({ url }) => url.pathname === `/v27.0/${videoId}`);
  const insightIndex = context.calls.findIndex(({ url }) => url.pathname.endsWith('/video_insights'));
  assert.ok(identityIndex > 0 && insightIndex > identityIndex);
  for (const { url, options } of context.calls) {
    assert.equal(url.origin, 'https://graph.facebook.com'); assert.ok(url.pathname.startsWith('/v27.0/'));
    assert.equal(options.method, 'GET'); assert.equal(options.redirect, 'manual');
    assert.equal(options.headers.Authorization, `Bearer ${env.META_PAGE_ACCESS_TOKEN}`);
    assert.equal(url.searchParams.has('access_token'), false);
    assert.equal(options.headers.Cookie, undefined);
  }
  const output = JSON.stringify(result);
  for (const secret of ['private', 'evil.example', env.META_PAGE_ACCESS_TOKEN]) assert.equal(output.includes(secret), false);
});

test('uses completed UTC 7/28/90-day bounds and bounded Page published-post fields', async () => {
  for (const [range, days] of [['7d', 7], ['28d', 28], ['90d', 90]]) {
    const context = fixture(); await context.report(env, { range });
    const request = context.calls.find(({ url }) => url.pathname.endsWith('/published_posts')).url;
    assert.equal(request.searchParams.get('until'), String(Date.parse('2026-12-29T00:00:00Z') / 1000));
    assert.equal(Number(request.searchParams.get('until')) - Number(request.searchParams.get('since')), days * 86400);
    assert.equal(request.searchParams.get('limit'), '10');
    assert.ok(request.searchParams.get('fields').includes('attachments{media_type,type,target{id},subattachments'));
  }
});

test('reconstructs pagination from a bounded cursor and never follows provider next URLs', async () => {
  const context = fixture();
  const first = await context.report(env);
  assert.equal(first.hasMore, true); assert.equal(first.nextCursor, 'SAFE_after-2=');
  await context.report(env, { cursor: first.nextCursor });
  const listings = context.calls.filter(({ url }) => url.pathname.endsWith('/published_posts'));
  assert.equal(listings.length, 2);
  assert.equal(listings[1].url.searchParams.get('after'), 'SAFE_after-2=');
  assert.ok(context.calls.every(({ url }) => url.hostname === 'graph.facebook.com'));
});

test('an empty video sample still carries a next cursor for later post pages', async () => {
  const context = fixture({ posts: [{ ...post(), attachments: { data: [{ media_type: 'photo', target: { id: '333' } }] } }] });
  const result = await context.report(env);
  assert.deepEqual(result.items, []); assert.equal(result.hasMore, true);
  assert.equal(result.nextCursor, 'SAFE_after-2='); assert.equal(context.calls.length, 2);
});

test('ignores missing, invalid, or repeated provider cursors without following next links', async () => {
  for (const after of [undefined, '../secret', 'x'.repeat(2049), 'same_cursor']) {
    const context = fixture({ transform(url, data) { if (url.pathname.endsWith('/published_posts')) data.paging.cursors.after = after; } });
    const result = await context.report(env, { cursor: 'same_cursor' });
    assert.equal(result.hasMore, false); assert.equal(result.nextCursor, null);
  }
});

test('discovers nested video attachments, deduplicates IDs, and caps output at ten verified videos', async () => {
  const photos = { media_type: 'photo', target: { id: '333' } };
  const album = { media_type: 'album', subattachments: { data: [photos, { type: 'video_autoplay', target: { id: videoId } }] } };
  const context = fixture({ posts: [{ ...post(), attachments: { data: [album, ...Array.from({ length: 15 }, (_, index) => ({
    media_type: 'video', target: { id: String(Number(videoId) + index) },
  }))] } }] });
  const result = await context.report(env);
  assert.equal(result.items.length, 10);
  assert.equal(new Set(result.items.map(item => item.id)).size, 10);
  assert.equal(context.calls.some(({ url }) => url.pathname === '/v27.0/333'), false);
});

test('skips unpublished or out-of-window posts before deriving video IDs', async () => {
  for (const override of [{ is_published: false }, { created_time: '2020-01-01T00:00:00Z' }, { created_time: '2026-12-29T00:00:00Z' }]) {
    const context = fixture({ posts: [{ ...post(), ...override }] });
    assert.deepEqual((await context.report(env)).items, []); assert.equal(context.calls.length, 2);
  }
});

test('fails closed on foreign, malformed, duplicate posts and unsafe video targets without arbitrary reads', async () => {
  for (const posts of [
    [{ ...post(), id: '111_222' }], [{ ...post(), from: { id: '999' } }], [{ ...post(), from: undefined }],
    [post(), post()], [post(1, '../private')], [post(1, 'https://evil.example')],
  ]) {
    const context = fixture({ posts });
    await assert.rejects(() => context.report(env), failed('invalid_response', 502));
    assert.equal(context.calls.length, 2);
  }
});

test('does not read foreign or unverifiable videos even when a Page post shares them', async () => {
  for (const override of [{ from: { id: '999' } }, { from: undefined }, { id: '777' }]) {
    const context = fixture({ transform(url, data) { if (url.pathname === `/v27.0/${videoId}`) Object.assign(data, override); } });
    const result = await context.report(env);
    assert.deepEqual(result.items, []);
    assert.equal(context.calls.some(({ url }) => url.pathname.endsWith('/video_insights')), false);
  }
});

test('keeps accessible videos when another video metadata request is denied', async () => {
  const secondId = '900000002';
  const context = fixture({ posts: [post(), post(2, secondId)], intercept(url) {
    if (url.pathname === `/v27.0/${videoId}`) return json({ error: { code: 200, message: 'private-denial' } }, 400);
  } });
  const result = await context.report(env);
  assert.deepEqual(result.items.map(item => item.id), [secondId]);
  assert.equal(result.items[0].estimatedEarnings.value, 123.45);
  assert.equal(result.status, 'available'); assert.equal(result.reason, 'partial_video_data');
  const denied = fixture({ intercept(url) {
    if (url.pathname === `/v27.0/${videoId}`) return json({ error: { code: 200 } }, 400);
  } });
  const unavailable = await denied.report(env);
  assert.equal(unavailable.status, 'unavailable');
  assert.equal(unavailable.reason, 'facebook_analytics_permission_denied');
  assert.deepEqual(unavailable.items, []);
  assert.equal(unavailable.hasMore, true, 'Other post pages remain reachable when this page cannot be verified');
});

test('separates unavailable video views and earnings from other valid readings', async () => {
  for (const [source, code, expected] of [
    ['total_video_ad_break_earnings', 200, 'permission_denied'], ['total_video_views', 100, 'metric_unavailable'],
  ]) {
    const context = fixture({ intercept(url) { if (url.searchParams.get('metric') === source) return json({ error: { code, message: 'private-provider-message' } }, 400); } });
    const item = (await context.report(env)).items[0];
    const unavailable = source === 'total_video_views' ? item.views : item.estimatedEarnings;
    const available = source === 'total_video_views' ? item.estimatedEarnings : item.views;
    assert.equal(unavailable.value, null); assert.equal(unavailable.reason, `facebook_analytics_${expected}`);
    assert.equal(available.status, 'available');
    assert.equal(JSON.stringify(item).includes('private'), false);
  }
});

test('preserves genuine zero earnings and views and keeps missing values unavailable', async () => {
  const zero = fixture({ transform(url, data) { if (url.pathname.endsWith('/video_insights')) data.data[0].values[0].value = 0; } });
  const row = (await zero.report(env)).items[0];
  assert.equal(row.views.value, 0); assert.equal(row.estimatedEarnings.value, 0);
  assert.equal(row.estimatedEarnings.status, 'available');
  for (const replacement of [[], [{ name: 'total_video_ad_break_earnings', period: 'lifetime', values: [] }]]) {
    const empty = fixture({ transform(url, data) { if (url.searchParams.get('metric') === 'total_video_ad_break_earnings') data.data = replacement; } });
    const item = (await empty.report(env)).items[0];
    assert.equal(item.estimatedEarnings.value, null); assert.equal(item.estimatedEarnings.reason, 'no_data');
    assert.equal(item.views.value, 1234);
  }
});

test('rejects ambiguous monetary units, fractional cents, negatives, and invalid lifetime shapes independently', async () => {
  for (const change of [
    data => { data.data[0].values[0].value = -1; }, data => { data.data[0].values[0].value = 1.5; },
    data => { data.data[0].values[0].value = { USD: 12345 }; }, data => { data.data[0].values[0].value = 'private-value'; },
    data => { data.data[0].values[0].value = Number.MAX_SAFE_INTEGER + 1; }, data => { data.data[0].name = 'other_earnings'; },
    data => { data.data[0].period = 'day'; }, data => { data.data[0].values.push({ value: 12 }); },
    data => { data.data[0].values[0].end_time = '2026-02-30T00:00:00Z'; },
  ]) {
    const context = fixture({ transform(url, data) { if (url.searchParams.get('metric') === 'total_video_ad_break_earnings') change(data); } });
    const item = (await context.report(env)).items[0];
    assert.equal(item.estimatedEarnings.value, null); assert.equal(item.estimatedEarnings.reason, 'facebook_analytics_invalid_response');
    assert.equal(item.views.value, 1234); assert.equal(JSON.stringify(item).includes('private'), false);
  }
  const numeric = fixture({ transform(url, data) { if (url.searchParams.get('metric') === 'total_video_ad_break_earnings') data.data[0].values[0].value = '12345'; } });
  assert.equal((await numeric.report(env)).items[0].estimatedEarnings.value, 123.45);
});

test('listing permission errors return an unavailable report and an invalid identity fails before any listing', async () => {
  const denied = fixture({ intercept(url) { if (url.pathname.endsWith('/published_posts')) return json({ error: { code: 200 } }, 400); } });
  const result = await denied.report(env);
  assert.equal(result.status, 'unavailable'); assert.equal(result.reason, 'facebook_analytics_permission_denied');
  assert.deepEqual(result.items, []); assert.equal(denied.calls.length, 2);
  const wrong = fixture({ transform(url, data) { if (url.pathname.endsWith('/me')) { data.id = '999'; data.name = 'private-foreign'; } } });
  await assert.rejects(() => wrong.report(env), failed('page_mismatch', 403)); assert.equal(wrong.calls.length, 1);
});

test('token revocation during metrics forces reauthorization rather than returning partial privileged data', async () => {
  const context = fixture({ intercept(url) { if (url.searchParams.get('metric') === 'total_video_ad_break_earnings') return json({ error: { code: 190 } }, 400); } });
  await assert.rejects(() => context.report(env), failed('reconnect_required', 401));
  assert.equal(context.logs.join('').includes('private'), false);
});

test('caches, coalesces, clones and partitions by credentials, range, day, and cursor with refresh cooldown', async () => {
  const context = fixture();
  const [first, second] = await Promise.all([context.report(env), context.report(env)]);
  assert.deepEqual(first.items, second.items);
  const initial = context.calls.length;
  first.items[0].estimatedEarnings.value = 999;
  assert.equal((await context.report(env)).items[0].estimatedEarnings.value, 123.45);
  assert.equal((await context.report(env)).cache.cached, true); assert.equal(context.calls.length, initial);
  await assert.rejects(() => context.report(env, { refresh: true }), failed('refresh_limited', 429));
  context.clock.value += 60001;
  assert.equal((await context.report(env, { refresh: true })).cache.cached, false);
  context.clock.value += 15 * 60000 + 1;
  assert.equal((await context.report(env)).cache.cached, false);
  await context.report(env, { cursor: 'other_cursor' }); await context.report(env, { range: '7d' });
  await context.report({ ...env, META_PAGE_ACCESS_TOKEN: 'private-rotated-video-token' });
  assert.equal(context.calls.length, initial * 6);
  context.clock.value = Date.parse('2026-12-29T23:59:00Z'); await context.report(env);
  context.clock.value += 120000;
  assert.equal((await context.report(env)).cache.cached, false);
});

test('outbound concurrency stays at three across parallel reports', async () => {
  let active = 0, maximum = 0;
  const context = fixture({ posts: Array.from({ length: 5 }, (_, index) => post(index + 1, String(Number(videoId) + index))),
    async intercept() { active++; maximum = Math.max(maximum, active); await new Promise(resolve => setImmediate(resolve)); active--; },
  });
  const results = await Promise.all([context.report(env), context.report(env, { range: '7d' })]);
  assert.equal(results[0].items.length, 5); assert.equal(results[1].items.length, 5); assert.equal(maximum, 3);
});

test('provider rate limits stop queued requests across report ranges and preserve sanitized cooldowns', async () => {
  const context = fixture({ intercept() { return json({ error: { code: 4, message: 'private-quota' } }, 400, { 'Retry-After': '120' }); } });
  await assert.rejects(() => context.report(env), error => failed('rate_limited', 429)(error) && error.retryAfter === 120);
  await assert.rejects(() => context.report(env, { range: '7d' }), failed('rate_limited', 429));
  assert.equal(context.calls.length, 1); assert.equal(context.logs.join('').includes('private'), false);
});

test('invalid configuration, inputs, redirects, oversized and malformed provider bodies fail safely', async () => {
  const context = fixture();
  for (const bad of [{}, { ...env, META_PAGE_ID: '../other' }, { ...env, META_GRAPH_VERSION: 'v26.0' }, { ...env, META_PAGE_ACCESS_TOKEN: 'bad\nvalue' }]) {
    await assert.rejects(() => context.report(bad), failed('not_configured', 503));
  }
  for (const options of [{ range: '__proto__' }, { range: '365d' }, { refresh: '1' }, { cursor: '' }, { cursor: '../private' }, { cursor: 'x'.repeat(2049) }, { cursor: {} }]) {
    await assert.rejects(() => context.report(env, options), error => error.status === 400);
  }
  assert.equal(context.calls.length, 0);
  for (const response of [
    () => new Response('', { status: 302, headers: { Location: 'https://evil.example/private' } }),
    () => new Response('{}', { headers: { 'Content-Type': 'text/html' } }),
    () => new Response('{private-invalid', { headers: { 'Content-Type': 'application/json' } }),
    () => json({ ignored: 'x'.repeat(524289) }),
  ]) {
    const invalid = fixture({ intercept: response });
    await assert.rejects(() => invalid.report(env), error => error.status === 502);
    assert.equal(invalid.calls.length, 1); assert.equal(invalid.logs.join('').includes('private'), false);
  }
});

test('request deadlines cover stalled fetches and stalled response bodies', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const stalledBody of [false, true]) {
    let started;
    const ready = new Promise(resolve => { started = resolve; });
    let signal;
    const context = fixture({ intercept(_url, options) {
      signal = options.signal;
      if (!stalledBody) { started(); return new Promise(() => {}); }
      return new Response(new ReadableStream({ pull() { started(); return new Promise(() => {}); } }), { headers: { 'Content-Type': 'application/json' } });
    } });
    const rejection = assert.rejects(context.report(env), failed('timeout', 504));
    await ready; t.mock.timers.tick(4000); await rejection;
    assert.equal(signal.aborted, true);
  }
});

test('post video views remain separately labeled when video insights are denied', async () => {
  const context = fixture({ intercept(url) {
    const source = url.searchParams.get('metric');
    if (source === 'total_video_views') return json({ error: { code: 200 } }, 403);
    if (source === 'post_video_views') {
      assert.equal(url.pathname, `/v27.0/${pageId}_1/insights`);
      return json({ data: [{ name: source, period: 'lifetime', values: [{ value: 789 }] }] });
    }
  } });
  const [item] = (await context.report(env)).items;
  assert.equal(item.views.value, null);
  assert.equal(item.postViews.value, 789);
  assert.equal(item.postViews.source, 'post_video_views');
  assert.equal(item.estimatedEarnings.value, 123.45);
});
test('Reel lifetime plays are requested only for a verified Reel permalink', async () => {
  const context = fixture({ transform(url, data) {
    if (url.pathname === `/v27.0/${videoId}`) data.permalink_url = `https://www.facebook.com/reel/${videoId}`;
  } });
  const [item] = (await context.report(env)).items;
  assert.equal(item.reelPlays.source, 'fb_reels_total_plays');
  assert.equal(item.reelPlays.value, 12345);
  const ordinary = fixture();
  await ordinary.report(env);
  assert.equal(ordinary.calls.some(({ url }) => url.searchParams.get('metric') === 'fb_reels_total_plays'), false);
});

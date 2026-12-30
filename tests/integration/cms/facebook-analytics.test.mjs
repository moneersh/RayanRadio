import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFacebookAnalytics, facebookConfigurationStatus } from '../../../server/cms/facebook-analytics.mjs';

const pageId = '160133870515753';
const postId = `${pageId}_123456789012345`;
const env = { META_PAGE_ID: pageId, META_GRAPH_VERSION: 'v27.0', META_PAGE_ACCESS_TOKEN: 'private-meta-test-token-never-exposed' };
const startTime = Date.parse('2026-11-22T12:00:00Z');
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const failed = (suffix, status) => error => error.code === `facebook_analytics_${suffix}` && error.status === status;

function insight(url) {
  const name = url.searchParams.get('metric');
  const period = url.searchParams.get('period');
  if (period === 'lifetime') return { data: [{ name, period, values: [{ value: 321 }] }] };
  const since = Number(url.searchParams.get('since')) * 1000;
  const until = Number(url.searchParams.get('until')) * 1000;
  const days = Math.round((until - since) / 86400000);
  const value = name === 'page_media_view' ? 10 : name === 'page_total_media_view_unique' ? 50 : name === 'page_post_engagements' ? 2 : 987654.321;
  const values = Array.from({ length: period === 'day' ? days : 1 }, (_, index) => ({
    value: period === 'day' ? value : 120,
    end_time: new Date(period === 'day' ? since + index * 86400000 + 8 * 3600000 : until - 16 * 3600000).toISOString().replace('.000Z', '+0000'),
  }));
  return { data: [{ name, period, title: 'private-provider-title', description: 'private-provider-description', values }], paging: {
    next: `https://graph.facebook.com/private?access_token=${env.META_PAGE_ACCESS_TOKEN}`,
  } };
}

function fixture({ intercept, transform, noPosts = false } = {}) {
  const calls = [], logs = [], clock = { value: startTime };
  const report = createFacebookAnalytics({
    now: () => clock.value, logger: { error(value) { logs.push(value); } },
    async fetchImpl(value, options) {
      const url = new URL(value);
      calls.push({ url, options });
      const response = await intercept?.(url, options, calls);
      if (response !== undefined) return response;
      let data;
      if (url.pathname.endsWith('/me')) data = { id: pageId, name: 'Rayan FM 90.2' };
      else if (url.pathname.endsWith('/insights')) data = insight(url);
      else if (url.pathname.endsWith('/published_posts')) data = { data: noPosts ? [] : [{
        id: postId, from: { id: pageId }, message: 'Actual public Page post', created_time: '2026-11-20T14:00:00+0000',
        is_published: true, permalink_url: `https://www.facebook.com/${postId}?access_token=private-url-token`,
      }], paging: { next: 'https://evil.example/?access_token=private-next-token' } };
      else if (url.pathname.endsWith('/' + postId)) data = { id: postId, reactions: { summary: { total_count: 15 } }, comments: { summary: { total_count: 3 } }, shares: { count: 2 } };
      else data = { id: pageId, followers_count: 500 };
      transform?.(url, data);
      return json(data);
    },
  });
  return { report, calls, logs, clock };
}

test('configuration status shares strict version/Page/token validation without provider calls or token disclosure', async () => {
  assert.deepEqual(facebookConfigurationStatus(env), { configured: true, pageId, graphVersion: 'v27.0' });
  const context = fixture();
  for (const badEnv of [{}, { ...env, META_PAGE_ID: '../other' }, { ...env, META_PAGE_ID: 123 }, { ...env, META_GRAPH_VERSION: 'v26.0' }, { ...env, META_GRAPH_VERSION: 'v99.0' }, { ...env, META_PAGE_ACCESS_TOKEN: 'bad\r\ntoken' }]) {
    assert.deepEqual(facebookConfigurationStatus(badEnv), { configured: false, pageId: null, graphVersion: null });
    await assert.rejects(() => context.report(badEnv), failed('not_configured', 503));
  }
  assert.equal(context.calls.length, 0);
});

test('Page-token identity is verified through me before Page data and all requests stay on fixed read-only Graph URLs', async () => {
  const context = fixture();
  const result = await context.report(env, { range: '7d' });
  assert.equal(context.calls[0].url.href, 'https://graph.facebook.com/v27.0/me?fields=id%2Cname');
  assert.deepEqual(result.page, { id: pageId, name: 'Rayan FM 90.2' });
  assert.equal(result.graphVersion, 'v27.0');
  for (const { url, options } of context.calls) {
    assert.equal(url.origin, 'https://graph.facebook.com');
    assert.ok(url.pathname.startsWith('/v27.0/'));
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'manual');
    assert.equal(options.headers.Authorization, `Bearer ${env.META_PAGE_ACCESS_TOKEN}`);
    assert.equal(options.headers.Cookie, undefined);
    assert.equal(url.searchParams.has('access_token'), false);
    assert.equal(url.searchParams.has('appsecret_proof'), false);
    assert.equal(url.href.includes('private'), false);
  }
  const body = JSON.stringify(result);
  for (const secret of [env.META_PAGE_ACCESS_TOKEN, 'private-provider-title', 'private-provider-description', 'private-url-token', 'private-next-token', '987654.321']) assert.equal(body.includes(secret), false, secret);
  assert.equal(result.posts.hasMore, true);
  assert.equal(result.posts.items[0].url, `https://www.facebook.com/${postId}`);
});

test('a token for another Page fails closed before any other identity or analytics is returned', async () => {
  const context = fixture({ transform(url, data) { if (url.pathname.endsWith('/me')) { data.id = '111111111'; data.name = 'private-other-Page'; } } });
  let thrown;
  try { await context.report(env); } catch (error) { thrown = error; }
  assert.ok(failed('page_mismatch', 403)(thrown));
  assert.equal(context.calls.length, 1);
  assert.equal(JSON.stringify({ error: thrown, logs: context.logs }).includes('private-other-Page'), false);
});

test('7/28/90-day UTC request bounds preserve provider bucket-end offsets and do not invent a provider timezone', async () => {
  for (const [range, days, startDate] of [['7d', 7, '2026-11-15'], ['28d', 28, '2026-10-25'], ['90d', 90, '2026-08-24']]) {
    const context = fixture();
    const result = await context.report(env, { range });
    assert.deepEqual(result.period, { days, startDate, endDate: '2026-11-21', timeZone: 'UTC', providerTimeZone: null });
    assert.equal(result.daily.items.length, days);
    assert.equal(result.daily.items[0].date, startDate);
    assert.equal(result.daily.items[0].endTime, `${startDate}T08:00:00+0000`);
    const calls = context.calls.filter(call => call.url.pathname === `/v27.0/${pageId}/insights`);
    for (const { url } of calls) {
      assert.equal(Number(url.searchParams.get('until')) * 1000, Date.parse('2026-11-22T00:00:00Z'));
      assert.equal(Number(url.searchParams.get('since')) * 1000, Date.parse(`${startDate}T00:00:00Z`));
      assert.equal(url.searchParams.has('date_preset'), false);
    }
    assert.equal(result.summary.views.value, days * 10);
    assert.deepEqual(result.summary.views.coverage, { expectedDays: days, observedDays: days, complete: true });
    assert.equal(result.summary.engagement.value, days * 2);
    assert.equal(result.summary.followers.value, 500);
    assert.equal(result.summary.followers.period, 'current');
    assert.equal(result.summary.followers.source, 'followers_count');
  }
});

test('complete provider-selected daily buckets remain available when the final end is after the UTC request boundary', async () => {
  for (const [range, days] of [['7d', 7], ['28d', 28], ['90d', 90]]) {
    const context = fixture({ transform(url, data) {
      if (url.pathname === `/v27.0/${pageId}/insights`) {
        for (const value of data.data[0].values) value.end_time = new Date(Date.parse(value.end_time) + 86400000).toISOString().replace('.000Z', '+0000');
      }
    } });
    const result = await context.report(env, { range });
    assert.equal(result.daily.items.length, days);
    assert.equal(result.daily.items.at(-1).endTime, '2026-11-22T08:00:00+0000');
    assert.deepEqual(result.summary.views.coverage, { expectedDays: days, observedDays: days, complete: true });
    assert.equal(result.summary.views.value, days * 10);
    assert.equal(result.summary.engagement.value, days * 2);
    if (range !== '90d') {
      assert.equal(result.summary.uniqueViewers.value, 120);
      assert.equal(result.summary.uniqueViewers.asOf, result.daily.items.at(-1).endTime);
    }
  }
});

test('a missing middle or final provider-selected bucket remains incomplete after retaining end times beyond UTC until', async () => {
  for (const missingIndex of [2, 6]) {
    const context = fixture({ transform(url, data) {
      if (url.pathname !== `/v27.0/${pageId}/insights`) return;
      for (const value of data.data[0].values) value.end_time = new Date(Date.parse(value.end_time) + 86400000).toISOString().replace('.000Z', '+0000');
      if (url.searchParams.get('period') === 'day') data.data[0].values.splice(missingIndex, 1);
    } });
    const result = await context.report(env, { range: '7d' });
    assert.equal(result.daily.items.length, 6);
    for (const name of ['views', 'engagement']) {
      assert.equal(result.summary[name].value, null);
      assert.equal(result.summary[name].reason, 'incomplete_coverage');
      assert.deepEqual(result.summary[name].coverage, { expectedDays: 7, observedDays: 6, complete: false });
    }
    assert.equal(result.daily.items.at(-1).endTime, missingIndex === 6 ? '2026-11-21T08:00:00+0000' : '2026-11-22T08:00:00+0000');
  }
});

test('provider bucket offsets survive a daylight-saving change without requiring twenty-four-hour intervals', async () => {
  const endTimes = [
    '2026-10-29T00:00:00-0700', '2026-10-30T00:00:00-0700', '2026-10-31T00:00:00-0700',
    '2026-11-01T00:00:00-0700', '2026-11-02T00:00:00-0800', '2026-11-03T00:00:00-0800', '2026-11-04T00:00:00-0800',
  ];
  const context = fixture({ transform(url, data) {
    if (url.pathname !== `/v27.0/${pageId}/insights`) return;
    const values = data.data[0].values;
    if (url.searchParams.get('period') === 'day') {
      values.forEach((value, index) => { value.end_time = endTimes[index]; });
      values.reverse();
    } else values[0].end_time = endTimes.at(-1);
  } });
  context.clock.value = Date.parse('2026-11-04T12:00:00Z');
  const result = await context.report(env, { range: '7d' });
  assert.deepEqual(result.daily.items.map(item => item.endTime), endTimes);
  assert.equal(Date.parse(endTimes[4]) - Date.parse(endTimes[3]), 25 * 3600000);
  assert.deepEqual(result.summary.views.coverage, { expectedDays: 7, observedDays: 7, complete: true });
  assert.equal(result.summary.views.value, 70);
  assert.equal(result.summary.uniqueViewers.asOf, endTimes.at(-1));
  assert.equal(result.period.providerTimeZone, null);
});

test('unique viewers use matching provider rolling aggregates and never sum daily uniques into selected-period reach', async () => {
  for (const [range, period] of [['7d', 'week'], ['28d', 'days_28']]) {
    const context = fixture();
    const result = await context.report(env, { range });
    assert.equal(result.summary.uniqueViewers.value, 120);
    assert.equal(result.summary.uniqueViewers.period, period);
    assert.equal(result.summary.uniqueViewers.asOf, result.daily.items.at(-1).endTime);
    assert.notEqual(result.summary.uniqueViewers.value, result.daily.items.reduce((sum, item) => sum + item.uniqueViewers, 0));
  }
  const ninety = fixture();
  const result = await ninety.report(env, { range: '90d' });
  assert.equal(result.summary.uniqueViewers.value, null);
  assert.equal(result.summary.uniqueViewers.reason, 'unsupported_period');
  assert.equal(ninety.calls.some(call => call.url.searchParams.get('metric') === 'page_total_media_view_unique' && call.url.searchParams.get('period') !== 'day'), false);
  const mismatched = fixture({ transform(url, data) {
    if (url.searchParams.get('metric') === 'page_total_media_view_unique' && url.searchParams.get('period') === 'week') data.data[0].values[0].end_time = '2026-11-20T08:00:00+0000';
  } });
  assert.equal((await mismatched.report(env, { range: '7d' })).summary.uniqueViewers.reason, 'aggregation_end_mismatch');
});

test('incomplete daily coverage remains visible without an invented total, while explicit zero is real zero', async () => {
  const partial = fixture({ transform(url, data) {
    if (url.searchParams.get('metric') === 'page_media_view') data.data[0].values.splice(2, 1);
  } });
  const result = await partial.report(env, { range: '7d' });
  assert.equal(result.summary.views.value, null);
  assert.equal(result.summary.views.reason, 'incomplete_coverage');
  assert.deepEqual(result.summary.views.coverage, { expectedDays: 7, observedDays: 6, complete: false });
  assert.equal(result.daily.items.length, 7);
  assert.equal(result.daily.items[2].views, null);
  assert.equal(result.summary.engagement.value, 14);
  const zero = fixture({ noPosts: true, transform(url, data) {
    if (url.pathname.endsWith('/insights')) for (const item of data.data[0].values) item.value = 0;
    if (url.searchParams.get('fields') === 'id,followers_count') data.followers_count = 0;
  } });
  const zeros = await zero.report(env, { range: '7d' });
  assert.equal(zeros.summary.views.status, 'available');
  assert.equal(zeros.summary.views.value, 0);
  assert.equal(zeros.summary.followers.value, 0);
  assert.equal(zeros.revenue.contentMonetizationEarnings.value, null, 'Even an explicit zero monetary value has unverified units');
});

test('unsupported engagement, follower and money metrics are independent, with no fake follower flows or earnings units', async () => {
  const context = fixture({ intercept(url) {
    if (url.searchParams.get('metric') === 'page_post_engagements' || url.searchParams.get('metric') === 'content_monetization_earnings'
      || url.searchParams.get('fields') === 'id,followers_count') return json({ error: { code: 100, message: 'private-provider-error' } }, 400);
  } });
  const result = await context.report(env, { range: '7d' });
  assert.equal(result.summary.views.value, 70);
  assert.equal(result.summary.engagement.reason, 'facebook_analytics_metric_unavailable');
  assert.equal(result.summary.followers.reason, 'facebook_analytics_metric_unavailable');
  assert.equal(result.summary.followers.value, null);
  assert.equal(context.calls.some(call => call.url.searchParams.get('metric') === 'page_follows'), false);
  assert.equal(result.revenue.contentMonetizationEarnings.reason, 'facebook_analytics_metric_unavailable');
  assert.equal(result.revenue.approximateEarnings.reason, 'unknown_currency_unit');
  for (const item of Object.values(result.revenue)) {
    assert.equal(item.value, null);
    assert.equal(item.currency, null);
    assert.equal(item.unit, null);
    assert.equal(item.status, 'unavailable');
  }
  assert.equal(JSON.stringify(result).includes('private-provider-error'), false);
});

test('valid no-data metrics remain unavailable with empty tables rather than fabricated zero counts', async () => {
  const context = fixture({ noPosts: true, transform(url, data) {
    if (url.pathname.endsWith('/insights')) data.data = [];
    if (url.searchParams.get('fields') === 'id,followers_count') delete data.followers_count;
  } });
  const result = await context.report(env, { range: '7d' });
  for (const item of Object.values(result.summary)) assert.equal(item.value, null);
  assert.deepEqual(result.daily.items, []);
  assert.equal(result.daily.status, 'unavailable');
  assert.equal(result.summary.views.reason, 'no_data');
  assert.equal(result.revenue.contentMonetizationEarnings.reason, 'no_data');
});

test('posts are a bounded lifetime sample with independent media views and native reactions/comments/shares', async () => {
  const context = fixture();
  const result = await context.report(env, { range: '7d' });
  assert.equal(result.posts.scope, 'bounded_published_posts_sample');
  assert.equal(result.posts.metricPeriod, 'lifetime');
  assert.equal(result.posts.limit, 5);
  assert.equal(result.posts.items.length, 1);
  assert.equal(result.posts.items[0].views.value, 321);
  assert.equal(result.posts.items[0].views.period, 'lifetime');
  assert.equal(result.posts.items[0].engagement.value, null);
  assert.equal(result.posts.items[0].engagement.reason, 'unsupported_metric');
  assert.equal(result.posts.items[0].reactions, 15);
  assert.equal(result.posts.items[0].comments, 3);
  assert.equal(result.posts.items[0].shares, 2);
  assert.ok(context.calls.filter(call => call.url.pathname.endsWith('/published_posts')).every(call => call.url.searchParams.get('limit') === '5'));
  const deniedViews = fixture({ intercept(url) {
    if (url.pathname === `/v27.0/${postId}/insights`) return json({ error: { code: 100 } }, 400);
  } });
  const posts = (await deniedViews.report(env, { range: '7d' })).posts.items;
  assert.equal(posts[0].views.value, null);
  assert.equal(posts[0].reactions, 15);
  const deniedCounts = fixture({ intercept(url) {
    if (url.pathname === `/v27.0/${postId}`) return json({ error: { code: 200 } }, 400);
  } });
  const onlyViews = (await deniedCounts.report(env, { range: '7d' })).posts.items;
  assert.equal(onlyViews[0].views.value, 321);
  assert.equal(onlyViews[0].reactions, null);
});

test('untrusted post IDs, foreign ownership, outside-window content and paging URLs cannot trigger arbitrary reads', async () => {
  for (const change of [
    data => { data.data[0].id = 'https://evil.example'; },
    data => { data.data[0].id = '111111_222222'; },
    data => { data.data[0].from.id = '111111'; },
    data => { data.data.push(data.data[0]); },
  ]) {
    const context = fixture({ transform(url, data) { if (url.pathname.endsWith('/published_posts')) change(data); } });
    const result = await context.report(env, { range: '7d' });
    assert.equal(result.posts.status, 'unavailable');
    assert.equal(result.summary.views.value, 70);
    assert.equal(context.calls.some(call => call.url.pathname.includes(postId)), false);
  }
  const old = fixture({ transform(url, data) { if (url.pathname.endsWith('/published_posts')) data.data[0].created_time = '2020-01-01T00:00:00+0000'; } });
  assert.deepEqual((await old.report(env, { range: '7d' })).posts.items, []);
  assert.equal(old.calls.some(call => call.url.pathname.includes(postId)), false);
});

test('separate video and Reels analytics explicitly remain unavailable without requesting write-capable permissions', async () => {
  const context = fixture();
  const result = await context.report(env, { range: '7d' });
  assert.deepEqual(result.videos, { status: 'unavailable', reason: 'additional_permission_required', items: [] });
  assert.deepEqual(result.reels, { status: 'unavailable', reason: 'read_endpoint_unverified', items: [] });
  assert.equal(context.calls.some(call => /\/(?:videos|video_reels|video_insights)$/.test(call.url.pathname)), false);
  assert.equal(context.calls.some(call => call.url.searchParams.has('scope')), false);
});

test('Graph numeric auth/permission/quota codes override HTTP status without exposing provider messages or tokens', async () => {
  for (const [code, expected, status] of [[190, 'reconnect_required', 401], [102, 'reconnect_required', 401], [200, 'permission_denied', 403], [10, 'permission_denied', 403], [80001, 'rate_limited', 429], [4, 'rate_limited', 429]]) {
    const context = fixture({ intercept() { return json({ error: { code, message: `private-upstream ${env.META_PAGE_ACCESS_TOKEN}`, fbtrace_id: 'private-trace' } }, 400, { 'Retry-After': '90' }); } });
    let thrown;
    try { await context.report(env, { range: '7d' }); } catch (error) { thrown = error; }
    assert.ok(failed(expected, status)(thrown));
    assert.equal(context.calls.length, 1);
    const visible = JSON.stringify({ error: thrown, logs: context.logs, message: thrown.message });
    assert.equal(visible.includes('private'), false);
    if (status === 429) {
      assert.equal(thrown.retryAfter, 90);
      await assert.rejects(() => context.report(env, { range: '90d' }), failed('rate_limited', 429));
      assert.equal(context.calls.length, 1, 'Per-credential throttle applies before another range makes a provider call');
    }
  }
});

test('a token revoked after identity verification becomes reconnect-required rather than partial authorized data', async () => {
  const context = fixture({ intercept(url) {
    if (url.pathname.endsWith('/insights') && url.searchParams.get('metric') === 'page_media_view') return json({ error: { code: 190 } }, 400);
  } });
  await assert.rejects(() => context.report(env, { range: '7d' }), failed('reconnect_required', 401));
});

test('report caching coalesces, isolates response copies, expires and enforces sixty-second manual refresh', async () => {
  const context = fixture();
  const [first, concurrent] = await Promise.all([context.report(env, { range: '7d' }), context.report(env, { range: '7d' })]);
  assert.deepEqual(first.summary, concurrent.summary);
  const initialCalls = context.calls.length;
  first.summary.views.value = 999;
  const cached = await context.report(env, { range: '7d' });
  assert.equal(cached.summary.views.value, 70);
  assert.equal(cached.cache.cached, true);
  assert.equal(context.calls.length, initialCalls);
  await assert.rejects(() => context.report(env, { range: '7d', refresh: true }), failed('refresh_limited', 429));
  context.clock.value += 60001;
  assert.equal((await context.report(env, { range: '7d', refresh: true })).cache.cached, false);
  context.clock.value += 15 * 60000 + 1;
  assert.equal((await context.report(env, { range: '7d' })).cache.cached, false);
  assert.equal(context.calls.length, initialCalls * 3);
  await context.report({ ...env, META_PAGE_ACCESS_TOKEN: 'rotated-private-meta-test-token' }, { range: '7d' });
  assert.equal(context.calls.length, initialCalls * 4);
});

test('UTC request-day rollover invalidates the date-window cache before its fifteen-minute TTL expires', async () => {
  const context = fixture({ noPosts: true });
  context.clock.value = Date.parse('2026-11-22T23:58:00Z');
  const first = await context.report(env, { range: '7d' });
  context.clock.value += 3 * 60000;
  const next = await context.report(env, { range: '7d' });
  assert.ok(Date.parse(first.cache.expiresAt) > context.clock.value);
  assert.equal(next.cache.cached, false);
  assert.equal(next.period.endDate, '2026-11-22');
});

test('outbound concurrency stays at three and transient provider failures have one bounded retry', async () => {
  let active = 0, maximum = 0, identityAttempts = 0;
  const context = fixture({ async intercept(url) {
    if (url.pathname.endsWith('/me') && identityAttempts++ === 0) return json({ error: { code: 2 } }, 500);
    active++;
    maximum = Math.max(maximum, active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
  } });
  assert.equal((await context.report(env, { range: '7d' })).summary.views.value, 70);
  assert.equal(identityAttempts, 2);
  assert.equal(maximum, 3);
});

test('malformed individual metric values cannot masquerade as valid counters or leak raw values', async () => {
  for (const change of [
    data => { data.data[0].values[0].value = -1; },
    data => { data.data[0].values[0].value = 1.5; },
    data => { data.data[0].values[0].value = 'private-counter'; },
    data => { data.data[0].values[0].value = Number.MAX_SAFE_INTEGER + 1; },
    data => { data.data[0].values.push({ ...data.data[0].values[0] }); },
    data => { data.data[0].values[1].end_time = '2026-11-15T16:00:00+0800'; },
    data => { data.data[0].values = Array.from({ length: 101 }, (_, index) => ({ value: 10, end_time: new Date(startTime + index * 86400000).toISOString() })); },
    data => { data.data[0].name = 'private-metric-name'; },
    data => { data.data[0].period = 'lifetime'; },
    data => { data.data[0].values[0].end_time = '2026-02-30T00:00:00Z'; },
  ]) {
    const context = fixture({ transform(url, data) { if (url.searchParams.get('metric') === 'page_media_view') change(data); } });
    const result = await context.report(env, { range: '7d' });
    assert.equal(result.summary.views.value, null);
    assert.equal(result.summary.views.reason, 'facebook_analytics_invalid_response');
    assert.equal(result.summary.engagement.value, 14);
    assert.equal(JSON.stringify(result).includes('private'), false);
  }
});

test('unsupported inputs and malformed/oversized/redirect provider responses fail safely', async () => {
  const context = fixture();
  for (const options of [{ range: '1d' }, { range: '__proto__' }, { range: {} }, { refresh: '1' }]) await assert.rejects(() => context.report(env, options), failed('invalid_range', 400));
  assert.equal(context.calls.length, 0);
  for (const response of [
    () => new Response('', { status: 302, headers: { Location: 'https://evil.example/?access_token=private' } }),
    () => new Response('{}', { headers: { 'Content-Type': 'text/html' } }),
    () => new Response('{private-invalid-json', { headers: { 'Content-Type': 'application/json' } }),
    () => json({ ignored: 'x'.repeat(524289) }),
  ]) {
    const invalid = fixture({ intercept: response });
    await assert.rejects(() => invalid.report(env), error => error.status === 502);
    assert.equal(invalid.calls.length, 1);
    assert.equal(invalid.logs.join('').includes('private'), false);
  }
});

test('the four-second request deadline covers stalled fetches and bodies, never inventing zero data', async t => {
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
    const pending = context.report(env);
    const rejection = assert.rejects(pending, failed('timeout', 504));
    await ready;
    t.mock.timers.tick(4000);
    await rejection;
    assert.equal(signal.aborted, true);
  }
});

test('Page earnings require independently verified server units and complete scalar buckets', async () => {
  const context = fixture({ transform(url, data) {
    if (['content_monetization_earnings', 'monetization_approximate_earnings'].includes(url.searchParams.get('metric'))) {
      for (const point of data.data[0].values) point.value = 100;
    }
  } });
  const unresolved = await context.report(env, { range: '7d' });
  assert.equal(unresolved.revenue.contentMonetizationEarnings.value, null);
  assert.equal(unresolved.revenueVerification.contentMonetizationEarnings.rawTotal, 700);
  const verified = await context.report({ ...env, META_CONTENT_MONETIZATION_UNIT: 'USD:100' }, { range: '7d' });
  assert.equal(verified.revenue.contentMonetizationEarnings.value, 7);
  assert.equal(verified.revenue.contentMonetizationEarnings.currency, 'USD');
  assert.equal(verified.revenue.approximateEarnings.value, null);
  const partial = fixture({ transform(url, data) {
    if (url.searchParams.get('metric') === 'content_monetization_earnings') data.data[0].values.pop();
  } });
  const incomplete = await partial.report({ ...env, META_CONTENT_MONETIZATION_UNIT: 'USD:100' }, { range: '7d' });
  assert.equal(incomplete.revenue.contentMonetizationEarnings.value, null);
  assert.equal(incomplete.revenueVerification.contentMonetizationEarnings, null);
});

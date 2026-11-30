import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInstagramAnalytics, instagramConfigurationStatus } from '../../../server/cms/instagram-analytics.mjs';

const pageId = '160133870515753', accountId = '17841471030277687', mediaId = '17912345678901234', storyId = '18012345678901234';
const env = { META_PAGE_ID: pageId, INSTAGRAM_ACCOUNT_ID: accountId, META_GRAPH_VERSION: 'v27.0', INSTAGRAM_ACCESS_TOKEN: 'private-instagram-user-token-not-exposed', META_PAGE_ACCESS_TOKEN: 'private-facebook-token-must-not-be-used' };
const startTime = Date.parse('2026-11-22T12:00:00Z');
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const failed = (suffix, status) => error => error.code === `instagram_analytics_${suffix}` && error.status === status;

function accountInsight(url) {
  const name = url.searchParams.get('metric'), period = url.searchParams.get('period');
  if (name.endsWith('_demographics')) return { data: [{ name, period, total_value: { breakdowns: [{
    dimension_keys: ['timeframe', 'country'], results: [{ dimension_values: ['THIS_MONTH', 'JO'], value: 100 }, { dimension_values: ['THIS_MONTH', 'AE'], value: 20 }],
  }] } }] };
  if (url.searchParams.get('metric_type') === 'time_series') {
    const since = Number(url.searchParams.get('since')) * 1000, until = Number(url.searchParams.get('until')) * 1000;
    const days = Math.round((until + 1000 - since) / 86400000);
    return { data: [{ name, period, values: Array.from({ length: days }, (_, index) => ({
      value: 5, end_time: new Date(since + (index + 1) * 86400000 + 8 * 3600000).toISOString().replace('.000Z', '+0000'),
    })) }] };
  }
  return { data: [{ name, period, total_value: { value: { views: 100, reach: 60, accounts_engaged: 30, total_interactions: 20 }[name] } }] };
}

function fixture({ intercept, transform, noMedia = false, noStories = false } = {}) {
  const calls = [], logs = [], clock = { value: startTime };
  const report = createInstagramAnalytics({
    now: () => clock.value, logger: { error(value) { logs.push(value); } },
    async fetchImpl(value, options) {
      const url = new URL(value);
      calls.push({ url, options });
      const response = await intercept?.(url, options, calls);
      if (response !== undefined) return response;
      let data;
      if (url.pathname === `/v27.0/${pageId}`) data = { id: pageId, instagram_business_account: { id: accountId } };
      else if (url.pathname === `/v27.0/${accountId}`) data = url.searchParams.get('fields') === 'id,followers_count'
        ? { id: accountId, followers_count: 500 } : { id: accountId, username: 'rayanfm.90.2', name: 'Rayan FM 90.2' };
      else if (url.pathname === `/v27.0/${accountId}/insights`) data = accountInsight(url);
      else if (url.pathname === `/v27.0/${accountId}/media`) data = { data: noMedia ? [] : [{
        id: mediaId, caption: 'Actual owned public media', media_type: 'VIDEO', media_product_type: 'REELS', timestamp: '2026-11-20T14:00:00+0000',
        owner: { id: accountId }, permalink: 'https://www.instagram.com/reel/owned-media/?access_token=private-url-token',
      }], paging: { next: 'https://evil.example/?access_token=private-pagination-token' } };
      else if (url.pathname === `/v27.0/${accountId}/stories`) data = { data: noStories ? [] : [{
        id: storyId, media_type: 'IMAGE', media_product_type: 'STORY', timestamp: '2026-11-22T10:00:00+0000',
        owner: { id: accountId }, permalink: 'https://www.instagram.com/stories/rayanfm.90.2/owned-story/',
      }] };
      else if (/^\/v27\.0\/\d+\/insights$/.test(url.pathname)) data = { data: url.searchParams.get('metric').split(',').map(name => ({
        name, period: 'lifetime', values: [{ value: { views: 321, reach: 200, total_interactions: 50, likes: 40, comments: 5, saved: 3, shares: 2 }[name] }],
      })) };
      else throw new Error('Fixture received an unexpected path');
      transform?.(url, data);
      return json(data);
    },
  });
  return { report, calls, logs, clock };
}

test('configuration requires a separate Instagram credential and pinned Page/account/version without leaking credentials', async () => {
  assert.deepEqual(instagramConfigurationStatus(env), { configured: true, pageId, accountId, graphVersion: 'v27.0' });
  const context = fixture();
  for (const badEnv of [{}, { ...env, META_PAGE_ID: '../other' }, { ...env, INSTAGRAM_ACCOUNT_ID: 123 }, { ...env, INSTAGRAM_ACCOUNT_ID: '0' },
    { ...env, META_GRAPH_VERSION: 'v26.0' }, { ...env, INSTAGRAM_ACCESS_TOKEN: undefined }, { ...env, INSTAGRAM_ACCESS_TOKEN: 'bad\r\ntoken' }]) {
    assert.deepEqual(instagramConfigurationStatus(badEnv), { configured: false, pageId: null, accountId: null, graphVersion: null });
    await assert.rejects(() => context.report(badEnv), failed('not_configured', 503));
  }
  assert.equal(context.calls.length, 0);
});

test('the Page link and professional account identity are verified before Insights through fixed read-only Graph URLs', async () => {
  const context = fixture(), result = await context.report(env, { range: '7d' });
  assert.equal(context.calls[0].url.pathname, `/v27.0/${pageId}`);
  assert.equal(context.calls[0].url.searchParams.get('fields'), 'id,instagram_business_account');
  assert.equal(context.calls[1].url.pathname, `/v27.0/${accountId}`);
  assert.equal(context.calls[1].url.searchParams.get('fields'), 'id,username,name');
  assert.deepEqual(result.account, { id: accountId, username: 'rayanfm.90.2', name: 'Rayan FM 90.2', accountType: 'PROFESSIONAL' });
  assert.deepEqual(result.page, { id: pageId });
  for (const { url, options } of context.calls) {
    assert.equal(url.origin, 'https://graph.facebook.com');
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'manual');
    assert.equal(options.headers.Authorization, `Bearer ${env.INSTAGRAM_ACCESS_TOKEN}`);
    assert.equal(options.headers.Cookie, undefined);
    assert.equal(url.searchParams.has('access_token'), false);
    assert.equal(url.href.includes('private'), false);
  }
  const body = JSON.stringify(result);
  for (const secret of [env.INSTAGRAM_ACCESS_TOKEN, env.META_PAGE_ACCESS_TOKEN, 'private-url-token', 'private-pagination-token']) assert.equal(body.includes(secret), false);
  assert.equal(result.media.items[0].url, 'https://www.instagram.com/reel/owned-media/');
  assert.equal(result.media.hasMore, true);
});

test('missing or different Page linkage and a different account identity fail before analytics or other-account data', async () => {
  for (const [change, suffix, status, calls] of [
    [data => { delete data.instagram_business_account; }, 'account_not_linked', 409, 1],
    [data => { data.id = '111111'; }, 'account_mismatch', 403, 1],
    [data => { data.instagram_business_account.id = '111111'; }, 'account_mismatch', 403, 1],
  ]) {
    const context = fixture({ transform(url, data) { if (url.pathname === `/v27.0/${pageId}`) change(data); } });
    await assert.rejects(() => context.report(env), failed(suffix, status));
    assert.equal(context.calls.length, calls);
  }
  const other = fixture({ transform(url, data) { if (url.pathname === `/v27.0/${accountId}`) data.id = '111111'; } });
  await assert.rejects(() => other.report(env), failed('account_mismatch', 403));
  assert.equal(other.calls.length, 2);
});

test('7/28-day account queries use inclusive completed UTC dates and preserve provider totals instead of summing unique buckets', async () => {
  for (const [range, days, startDate] of [['7d', 7, '2026-11-15'], ['28d', 28, '2026-10-25']]) {
    const context = fixture(), result = await context.report(env, { range });
    assert.deepEqual(result.period, { days, startDate, endDate: '2026-11-21', timeZone: 'UTC', providerTimeZone: null });
    const calls = context.calls.filter(({ url }) => url.pathname === `/v27.0/${accountId}/insights` && !url.searchParams.get('metric').endsWith('_demographics'));
    assert.equal(calls.length, 5);
    for (const { url } of calls) {
      assert.equal(Number(url.searchParams.get('since')) * 1000, Date.parse(`${startDate}T00:00:00Z`));
      assert.equal(Number(url.searchParams.get('until')) * 1000, Date.parse('2026-11-21T23:59:59Z'));
      assert.equal(url.searchParams.get('period'), 'day');
      assert.ok(Number(url.searchParams.get('until')) - Number(url.searchParams.get('since')) <= 2592000);
    }
    assert.equal(result.summary.followers.value, 500);
    assert.equal(result.summary.followers.period, 'current');
    assert.equal(result.summary.views.value, 100);
    assert.equal(result.summary.reach.value, 60);
    assert.equal(result.summary.accountsEngaged.value, 30);
    assert.equal(result.summary.interactions.value, 20);
    assert.equal(result.summary.reach.period, 'requested_window');
    assert.equal(result.summary.reach.asOf, null, 'No undocumented provider end timestamp is invented for total_value');
    assert.equal(result.daily.items.length, days);
    assert.equal(result.daily.items.at(-1).endTime, '2026-11-22T08:00:00+0000');
    assert.notEqual(result.summary.reach.value, result.daily.items.reduce((sum, row) => sum + row.reach, 0));
    assert.ok(calls.filter(({ url }) => url.searchParams.get('metric_type') === 'time_series').every(({ url }) => url.searchParams.get('metric') === 'reach'));
    assert.ok(calls.filter(({ url }) => url.searchParams.get('metric_type') === 'total_value').length === 4);
  }
});

test('90-day reports skip unsupported account windows while preserving independent account and content measurements', async () => {
  const context = fixture(), result = await context.report(env, { range: '90d' });
  assert.deepEqual(result.period, { days: 90, startDate: '2026-08-24', endDate: '2026-11-21', timeZone: 'UTC', providerTimeZone: null });
  for (const key of ['views', 'reach', 'accountsEngaged', 'interactions']) {
    assert.equal(result.summary[key].status, 'unavailable');
    assert.equal(result.summary[key].value, null);
    assert.equal(result.summary[key].reason, 'instagram_analytics_unsupported_range');
    assert.equal(result.summary[key].period, 'requested_window');
  }
  assert.deepEqual(result.daily, { status: 'unavailable', reason: 'instagram_analytics_unsupported_range', items: [] });
  assert.equal(result.summary.followers.value, 500);
  assert.equal(result.summary.followers.period, 'current');
  assert.equal(result.summary.profileViews.reason, 'read_metric_unverified');
  assert.equal(result.media.items[0].metrics.views.value, 321);
  assert.equal(result.stories.items[0].metrics.reach.value, 200);
  for (const section of Object.values(result.audience)) {
    assert.equal(section.status, 'available');
    assert.equal(section.timeframe, 'this_month');
    assert.equal(section.items[0].value, 100);
  }
  const insights = context.calls.filter(({ url }) => url.pathname === `/v27.0/${accountId}/insights`);
  assert.equal(insights.length, 3, 'Only the independent audience demographic requests remain');
  assert.ok(insights.every(({ url }) => url.searchParams.get('metric').endsWith('_demographics')
    && url.searchParams.get('timeframe') === 'this_month' && !url.searchParams.has('since') && !url.searchParams.has('until')));
  assert.equal(context.calls.some(({ url }) => url.searchParams.has('since') || url.searchParams.has('until')), false, 'No shorter account window is silently substituted');
  assert.deepEqual(context.logs, []);
});

test('empty or denied metrics remain independently unavailable while explicit zeros stay real zeros', async () => {
  const partial = fixture({ intercept(url) {
    if (url.searchParams.get('metric') === 'accounts_engaged') return json({ error: { code: 100, message: 'private-upstream-message' } }, 400);
  }, transform(url, data) {
    if (url.searchParams.get('metric') === 'views') data.data = [];
    if (url.searchParams.get('metric') === 'total_interactions') data.data[0].total_value.value = 0;
    if (url.searchParams.get('fields') === 'id,followers_count') data.followers_count = 0;
  } });
  const result = await partial.report(env, { range: '7d' });
  assert.equal(result.summary.views.value, null);
  assert.equal(result.summary.views.reason, 'no_data');
  assert.equal(result.summary.accountsEngaged.reason, 'instagram_analytics_metric_unavailable');
  assert.equal(result.summary.reach.value, 60);
  assert.equal(result.summary.interactions.value, 0);
  assert.equal(result.summary.interactions.status, 'available');
  assert.equal(result.summary.followers.value, 0);
  assert.equal(JSON.stringify(result).includes('private-upstream-message'), false);
});

test('stale profile metrics and monetization are explicitly unavailable and never requested', async () => {
  const context = fixture(), result = await context.report(env);
  assert.equal(result.summary.profileViews.reason, 'read_metric_unverified');
  assert.equal(result.summary.profileViews.value, null);
  assert.deepEqual(result.monetization, { status: 'unavailable', reason: 'not_supported' });
  assert.equal(context.calls.some(({ url }) => /profile_views|earnings|revenue|account_type|follower_count/.test(url.href.replace('followers_count', ''))), false);
});

test('daily reach preserves sorted timestamps and gaps without synthesizing or summing unique audience values', async () => {
  const context = fixture({ transform(url, data) {
    if (url.searchParams.get('metric_type') === 'time_series') { data.data[0].values.splice(2, 1); data.data[0].values.reverse(); }
  } });
  const result = await context.report(env, { range: '7d' });
  assert.equal(result.daily.items.length, 6);
  assert.equal(result.daily.items[0].endTime, '2026-11-16T08:00:00+0000');
  assert.equal(result.daily.items.at(-1).endTime, '2026-11-22T08:00:00+0000');
  assert.equal(result.summary.reach.value, 60);
  assert.equal(result.summary.accountsEngaged.value, 30);
  const empty = fixture({ transform(url, data) { if (url.searchParams.get('metric_type') === 'time_series') data.data = []; } });
  assert.deepEqual((await empty.report(env)).daily, { status: 'unavailable', reason: 'no_data', items: [] });
});

test('sampled owned media uses one bounded lifetime Insights batch and never labels readings as selected-period earnings or views', async () => {
  const context = fixture(), result = await context.report(env, { range: '7d' });
  assert.equal(result.media.scope, 'bounded_owned_media_sample');
  assert.equal(result.media.metricPeriod, 'lifetime');
  assert.equal(result.media.limit, 5);
  assert.equal(result.media.items[0].productType, 'REELS');
  for (const [key, value] of [['views', 321], ['reach', 200], ['interactions', 50], ['likes', 40], ['comments', 5], ['saves', 3], ['shares', 2]]) {
    assert.equal(result.media.items[0].metrics[key].value, value);
    assert.equal(result.media.items[0].metrics[key].period, 'lifetime');
  }
  const calls = context.calls.filter(({ url }) => url.pathname === `/v27.0/${mediaId}/insights`);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.searchParams.get('metric'), 'views,reach,total_interactions,likes,comments,saved,shares');
  for (const key of ['since', 'until', 'period', 'metric_type']) assert.equal(calls[0].url.searchParams.has(key), false);
  assert.ok(context.calls.filter(({ url }) => url.pathname.endsWith('/media')).every(({ url }) => url.searchParams.get('limit') === '5'));
});

test('a media batch failure stays on that item and malformed or omitted metrics are independently unavailable', async () => {
  const context = fixture({ transform(url, data) {
    if (url.pathname === `/v27.0/${mediaId}/insights`) {
      data.data.find(entry => entry.name === 'likes').values[0].value = -1;
      data.data = data.data.filter(entry => entry.name !== 'saved');
    }
  } });
  const result = await context.report(env, { range: '7d' }), metrics = result.media.items[0].metrics;
  assert.equal(metrics.views.value, 321);
  assert.equal(metrics.likes.reason, 'instagram_analytics_invalid_response');
  assert.equal(metrics.saves.reason, 'no_data');
  assert.equal(result.summary.views.value, 100);
  const denied = fixture({ intercept(url) { if (url.pathname === `/v27.0/${mediaId}/insights`) return json({ error: { code: 200 } }, 403); } });
  const deniedResult = await denied.report(env);
  assert.equal(deniedResult.media.items[0].metrics.views.reason, 'instagram_analytics_permission_denied');
  assert.equal(deniedResult.stories.items[0].metrics.views.value, 321);
  assert.equal(deniedResult.summary.views.value, 100);
});

test('five media items and five current stories stay within twenty-three read requests without following pagination', async () => {
  const context = fixture({ transform(url, data) {
    if (url.pathname.endsWith('/media') || url.pathname.endsWith('/stories')) {
      const original = data.data[0];
      data.data = Array.from({ length: 5 }, (_, index) => ({ ...original, id: (BigInt(original.id) + BigInt(index)).toString() }));
    }
  } });
  const result = await context.report(env);
  assert.equal(result.media.items.length, 5);
  assert.equal(result.stories.items.length, 5);
  assert.equal(context.calls.length, 23);
  const mediaRequests = context.calls.filter(({ url }) => url.pathname.endsWith('/insights') && url.pathname !== `/v27.0/${accountId}/insights`);
  assert.equal(mediaRequests.length, 10);
  assert.ok(mediaRequests.every(({ url }) => url.searchParams.get('metric').includes(',')));
  assert.ok(context.calls.every(({ url }) => url.origin === 'https://graph.facebook.com'));
});

test('stories are an independent current snapshot, not historical range totals, and unsupported story metrics stay unavailable', async () => {
  for (const range of ['7d', '28d', '90d']) {
    const context = fixture(), result = await context.report(env, { range });
    assert.equal(result.stories.scope, 'current_stories_snapshot');
    assert.equal(result.stories.metricPeriod, 'lifetime');
    assert.equal(result.stories.items.length, 1);
    assert.equal(result.stories.items[0].productType, 'STORY');
    for (const key of ['likes', 'comments', 'saves']) assert.equal(result.stories.items[0].metrics[key].reason, 'unsupported_media_type');
    const call = context.calls.find(({ url }) => url.pathname === `/v27.0/${storyId}/insights`);
    assert.equal(call.url.searchParams.get('metric'), 'views,reach,total_interactions,shares');
    assert.equal(call.url.searchParams.has('since'), false);
  }
  const expired = fixture({ transform(url, data) { if (url.pathname.endsWith('/stories')) data.data[0].timestamp = '2026-11-20T10:00:00+0000'; } });
  assert.deepEqual((await expired.report(env)).stories.items, []);
  assert.equal(expired.calls.some(({ url }) => url.pathname === `/v27.0/${storyId}/insights`), false);
});

test('untrusted media IDs, foreign ownership, unknown types and pagination URLs cannot trigger arbitrary reads', async () => {
  for (const change of [
    data => { data.data[0].id = 'https://evil.example'; }, data => { data.data[0].id = accountId; },
    data => { data.data[0].owner.id = '111111'; }, data => { delete data.data[0].owner; },
    data => { data.data[0].media_product_type = 'UNKNOWN'; }, data => { data.data.push(data.data[0]); },
  ]) {
    const context = fixture({ transform(url, data) { if (url.pathname.endsWith('/media')) change(data); } });
    const result = await context.report(env);
    assert.equal(result.media.status, 'unavailable');
    assert.equal(context.calls.some(({ url }) => url.pathname === `/v27.0/${mediaId}/insights`), false);
    assert.equal(context.calls.some(({ url }) => url.hostname !== 'graph.facebook.com'), false);
    assert.equal(result.summary.views.value, 100);
  }
  const old = fixture({ transform(url, data) { if (url.pathname.endsWith('/media')) data.data[0].timestamp = '2020-01-01T00:00:00Z'; } });
  assert.deepEqual((await old.report(env)).media.items, []);
  assert.equal(old.calls.some(({ url }) => url.pathname === `/v27.0/${mediaId}/insights`), false);
});

test('demographics preserve reported country values under their separate Meta timeframe with dimension-key lookup', async () => {
  const context = fixture({ transform(url, data) {
    if (url.searchParams.get('metric') === 'reached_audience_demographics') {
      const breakdown = data.data[0].total_value.breakdowns[0];
      breakdown.dimension_keys.reverse(); breakdown.results.forEach(row => row.dimension_values.reverse());
    }
  } });
  const result = await context.report(env, { range: '7d' });
  for (const section of Object.values(result.audience)) {
    assert.equal(section.timeframe, 'this_month');
    assert.equal(section.breakdown, 'country');
    assert.equal(section.period, 'lifetime');
    assert.deepEqual(section.items, [{ label: 'JO', value: 100 }, { label: 'AE', value: 20 }]);
    assert.equal(section.value, undefined, 'No demographic total or percentage denominator is invented');
  }
  const calls = context.calls.filter(({ url }) => url.searchParams.get('metric')?.endsWith('_demographics'));
  assert.equal(calls.length, 3);
  for (const { url } of calls) {
    assert.equal(url.searchParams.get('period'), 'lifetime');
    assert.equal(url.searchParams.get('metric_type'), 'total_value');
    assert.equal(url.searchParams.get('breakdown'), 'country');
    assert.equal(url.searchParams.get('timeframe'), 'this_month');
    for (const parameter of ['since', 'until']) assert.equal(url.searchParams.has(parameter), false);
  }
});

test('empty, suppressed or denied demographics do not become zero audience figures or break core reporting', async () => {
  const context = fixture({ intercept(url) {
    if (url.searchParams.get('metric') === 'engaged_audience_demographics') return json({ error: { code: 200 } }, 403);
  }, transform(url, data) {
    if (url.searchParams.get('metric') === 'follower_demographics') data.data = [];
    if (url.searchParams.get('metric') === 'reached_audience_demographics') data.data[0].total_value.breakdowns[0].results = [];
  } });
  const result = await context.report(env);
  assert.equal(result.audience.followers.reason, 'no_data_or_privacy_threshold');
  assert.equal(result.audience.reached.reason, 'no_data_or_privacy_threshold');
  assert.equal(result.audience.engaged.reason, 'instagram_analytics_permission_denied');
  assert.equal(result.summary.views.value, 100);
  for (const section of Object.values(result.audience)) assert.deepEqual(section.items, []);
});

test('Graph auth/permission/quota codes remain safe and take precedence over generic HTTP statuses', async () => {
  for (const [code, suffix, status] of [[190, 'reconnect_required', 401], [102, 'reconnect_required', 401], [10, 'permission_denied', 403], [200, 'permission_denied', 403], [4, 'rate_limited', 429], [80001, 'rate_limited', 429], [80002, 'rate_limited', 429]]) {
    const context = fixture({ intercept() { return json({ error: { code, message: `private-message ${env.INSTAGRAM_ACCESS_TOKEN}` } }, 400, { 'Retry-After': '90' }); } });
    let error;
    try { await context.report(env); } catch (caught) { error = caught; }
    assert.ok(failed(suffix, status)(error));
    assert.equal(context.calls.length, 1);
    assert.equal(JSON.stringify({ error, logs: context.logs, message: error.message }).includes('private'), false);
    if (status === 429) {
      assert.equal(error.retryAfter, 90);
      await assert.rejects(() => context.report(env, { range: '90d' }), failed('rate_limited', 429));
      assert.equal(context.calls.length, 1);
    }
  }
});

test('token revocation after linkage aborts reporting rather than returning a partial authorized report', async () => {
  const context = fixture({ intercept(url) { if (url.searchParams.get('metric') === 'views') return json({ error: { code: 190 } }, 400); } });
  await assert.rejects(() => context.report(env), failed('reconnect_required', 401));
});

test('reports coalesce and isolate cached copies, enforce refresh cooldown, expire and separate token rotations', async () => {
  const context = fixture();
  const [first, concurrent] = await Promise.all([context.report(env), context.report(env)]);
  assert.deepEqual(first.summary, concurrent.summary);
  const calls = context.calls.length;
  first.summary.views.value = 999;
  const cached = await context.report(env);
  assert.equal(cached.summary.views.value, 100);
  assert.equal(cached.cache.cached, true);
  assert.equal(context.calls.length, calls);
  await assert.rejects(() => context.report(env, { refresh: true }), failed('refresh_limited', 429));
  context.clock.value += 60001;
  assert.equal((await context.report(env, { refresh: true })).cache.cached, false);
  context.clock.value += 15 * 60000 + 1;
  assert.equal((await context.report(env)).cache.cached, false);
  assert.equal(context.calls.length, calls * 3);
  await context.report({ ...env, INSTAGRAM_ACCESS_TOKEN: 'rotated-private-instagram-user-token' });
  assert.equal(context.calls.length, calls * 4);
});

test('UTC request-day rollover invalidates the range cache even before its fifteen-minute expiry', async () => {
  const context = fixture({ noMedia: true, noStories: true });
  context.clock.value = Date.parse('2026-11-22T23:58:00Z');
  const first = await context.report(env);
  context.clock.value += 3 * 60000;
  const next = await context.report(env);
  assert.ok(Date.parse(first.cache.expiresAt) > context.clock.value);
  assert.equal(next.cache.cached, false);
  assert.equal(next.period.endDate, '2026-11-22');
});

test('provider concurrency stays at three and transient errors retry only once', async () => {
  let active = 0, maximum = 0, identityAttempts = 0;
  const context = fixture({ async intercept(url) {
    if (url.pathname === `/v27.0/${pageId}` && identityAttempts++ === 0) return json({ error: { code: 2 } }, 500);
    active++; maximum = Math.max(maximum, active);
    await new Promise(resolve => setImmediate(resolve)); active--;
  } });
  assert.equal((await context.report(env)).summary.views.value, 100);
  assert.equal(identityAttempts, 2);
  assert.equal(maximum, 3);
});

test('malformed counters, totals, daily timestamps and demographic dimensions cannot become fabricated analytics', async () => {
  for (const change of [
    data => { data.data[0].total_value.value = -1; }, data => { data.data[0].total_value.value = 1.5; },
    data => { data.data[0].total_value.value = 'private-value'; }, data => { data.data[0].total_value.value = Number.MAX_SAFE_INTEGER + 1; },
    data => { data.data[0].name = 'other_metric'; }, data => { data.data[0].period = 'lifetime'; },
  ]) {
    const context = fixture({ transform(url, data) { if (url.searchParams.get('metric') === 'views') change(data); } });
    const result = await context.report(env);
    assert.equal(result.summary.views.reason, 'instagram_analytics_invalid_response');
    assert.equal(result.summary.reach.value, 60);
    assert.equal(JSON.stringify(result).includes('private-value'), false);
  }
  for (const change of [
    data => { data.data[0].values.push(data.data[0].values[0]); },
    data => { data.data[0].values[0].end_time = '2026-02-30T00:00:00Z'; },
    data => { data.data[0].values = Array.from({ length: 101 }, (_, index) => ({ value: 5, end_time: new Date(startTime + index * 86400000).toISOString() })); },
  ]) {
    const context = fixture({ transform(url, data) { if (url.searchParams.get('metric_type') === 'time_series') change(data); } });
    assert.equal((await context.report(env)).daily.reason, 'instagram_analytics_invalid_response');
  }
  const badAudience = fixture({ transform(url, data) { if (url.searchParams.get('metric') === 'follower_demographics') data.data[0].total_value.breakdowns[0].results[0].dimension_values[0] = 'THIS_WEEK'; } });
  assert.equal((await badAudience.report(env)).audience.followers.reason, 'instagram_analytics_invalid_response');
});

test('invalid options and redirect, malformed, oversized or non-JSON responses fail without exposing provider content', async () => {
  const context = fixture();
  for (const options of [{ range: '1d' }, { range: '__proto__' }, { range: {} }, { refresh: 'yes' }]) await assert.rejects(() => context.report(env, options), failed('invalid_range', 400));
  assert.equal(context.calls.length, 0);
  for (const response of [
    () => new Response('', { status: 302, headers: { Location: 'https://evil.example/?access_token=private' } }),
    () => new Response('{}', { headers: { 'Content-Type': 'text/html' } }),
    () => new Response('{private-invalid-json', { headers: { 'Content-Type': 'application/json' } }),
    () => json({ ignored: 'x'.repeat(524289) }),
  ]) {
    const bad = fixture({ intercept: response });
    await assert.rejects(() => bad.report(env), error => error.status === 502);
    assert.equal(bad.calls.length, 1);
    assert.equal(bad.logs.join('').includes('private'), false);
  }
});

test('the four-second deadline aborts stalled requests and response bodies without returning zero analytics', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const stalledBody of [false, true]) {
    let started, signal;
    const ready = new Promise(resolve => { started = resolve; });
    const context = fixture({ intercept(_url, options) {
      signal = options.signal;
      if (!stalledBody) { started(); return new Promise(() => {}); }
      return new Response(new ReadableStream({ pull() { started(); return new Promise(() => {}); } }), { headers: { 'Content-Type': 'application/json' } });
    } });
    const rejection = assert.rejects(() => context.report(env), failed('timeout', 504));
    await ready; t.mock.timers.tick(4000); await rejection;
    assert.equal(signal.aborted, true);
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, exportPKCS8, jwtVerify } from 'jose';
import { createWebsiteAnalytics } from '../../../server/cms/analytics.mjs';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
const account = {
  type: 'service_account', client_email: 'website-dashboard@rayan-cms.iam.gserviceaccount.com',
  private_key_id: 'test-key-version', private_key: await exportPKCS8(privateKey), token_uri: TOKEN_URL,
};
const env = { GA4_PROPERTY_ID: '565274094', GA4_WEB_STREAM_ID: '16381416016', GA4_SERVICE_ACCOUNT_JSON: JSON.stringify(account) };
const startTime = Date.parse('2026-11-21T01:30:00Z');
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const failure = (code, status) => error => error.code === code && error.status === status;
const numbers = { activeUsers: '12', totalUsers: '14', screenPageViews: '33', sessions: '20', newUsers: '8', engagementRate: '0.6', averageSessionDuration: '42.25', eventCount: '50' };
const labels = { date: '20261119', pagePath: '/about/', country: 'Syria', sessionDefaultChannelGroup: 'Organic Search', eventName: 'page_view', sessionSourceMedium: 'youtube.com / referral', language: 'ar' };

function providerReport(request, { empty = false } = {}) {
  return {
    dimensionHeaders: request.dimensions,
    metricHeaders: request.metrics.map(metric => ({ ...metric, type: ['engagementRate', 'averageSessionDuration'].includes(metric.name) ? 'TYPE_FLOAT' : 'TYPE_INTEGER' })),
    ...(empty ? {} : { rows: [{
      dimensionValues: request.dimensions.map(item => ({ value: labels[item.name] })),
      metricValues: request.metrics.map(item => ({ value: numbers[item.name] })),
    }] }),
    rowCount: empty ? 0 : 1,
    metadata: { timeZone: 'America/Denver', currencyCode: 'USD' },
  };
}

function fixture({ empty = false, intercept, transform } = {}) {
  const clock = { value: startTime };
  const calls = [];
  const logs = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const changed = await intercept?.(url, init, calls);
    if (changed !== undefined) return changed;
    if (url === TOKEN_URL) return json({ access_token: 'test-access-token-kept-server-side', token_type: 'Bearer', expires_in: 3600 });
    const request = JSON.parse(init.body);
    const data = url.endsWith(':batchRunReports') ? { reports: request.requests.map(item => providerReport(item, { empty })) } : providerReport(request, { empty });
    transform?.(url, data, request);
    return json(data);
  };
  const report = createWebsiteAnalytics({ fetchImpl, now: () => clock.value, logger: { error(value) { logs.push(value); } } });
  return { report, calls, logs, clock };
}

test('Google assertions are genuinely signed, read-only, and exchanged only at the fixed token endpoint', async () => {
  const context = fixture();
  const result = await context.report(env, { range: '7d' });
  assert.equal(context.calls.length, 3);
  const token = context.calls.find(call => call.url === TOKEN_URL);
  assert.equal(token.init.method, 'POST');
  assert.equal(token.init.redirect, 'manual');
  assert.equal(token.init.credentials, 'omit');
  assert.ok(token.init.signal instanceof AbortSignal);
  const form = new URLSearchParams(token.init.body);
  assert.equal(form.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  const signed = await jwtVerify(form.get('assertion'), publicKey, {
    algorithms: ['RS256'], issuer: account.client_email, audience: TOKEN_URL, currentDate: new Date(startTime),
  });
  assert.equal(signed.payload.scope, 'https://www.googleapis.com/auth/analytics.readonly');
  assert.equal(signed.protectedHeader.kid, account.private_key_id);
  assert.equal(signed.payload.exp - signed.payload.iat, 3600);
  assert.equal(result.summary.activeUsers, 12);
  assert.equal(result.summary.engagementRate, 0.6);
  assert.equal(result.summary.averageSessionDuration, 42.25);
  assert.equal(result.cache.cached, false);
  assert.deepEqual(result.scope, { streamId: env.GA4_WEB_STREAM_ID });
  assert.deepEqual(result.period, { days: 7, startDate: '2026-11-13', endDate: '2026-11-19', timeZone: 'America/Denver' });
  assert.deepEqual(result.channels, [{ channel: 'Organic Search', sessions: 20 }]);
  assert.deepEqual(result.sources, [{ sourceMedium: 'youtube.com / referral', sessions: 20 }]);
  assert.ok(!JSON.stringify(result).includes('test-access-token'));
  assert.ok(!JSON.stringify(result).includes(account.client_email));
  assert.ok(!JSON.stringify(result).includes('PRIVATE KEY'));
});

test('all ranges use completed property days and every one of the eight reports is scoped to the website stream', async () => {
  for (const [range, days] of [['7d', 7], ['28d', 28], ['90d', 90]]) {
    const context = fixture();
    const result = await context.report(env, { range });
    const batches = context.calls.filter(call => call.url.endsWith(':batchRunReports'));
    assert.equal(batches.length, 2);
    assert.ok(batches.every(batch => batch.url === `https://analyticsdata.googleapis.com/v1beta/properties/${env.GA4_PROPERTY_ID}:batchRunReports`));
    const requests = batches.flatMap(batch => JSON.parse(batch.init.body).requests);
    assert.deepEqual(batches.map(batch => JSON.parse(batch.init.body).requests.length), [5, 3]);
    assert.deepEqual(requests.map(item => item.dimensions.map(dimension => dimension.name).join('+') || 'summary'),
      ['summary', 'date', 'pagePath', 'country', 'sessionDefaultChannelGroup', 'eventName', 'sessionSourceMedium', 'pagePath+language']);
    assert.deepEqual(requests.map(item => Number(item.limit)), [1, days, 10, 10, 20, 20, 20, 10]);
    for (const request of requests) {
      assert.deepEqual(request.dateRanges, [{ startDate: `${days}daysAgo`, endDate: 'yesterday' }]);
      assert.deepEqual(request.dimensionFilter, { filter: { fieldName: 'streamId', stringFilter: { matchType: 'EXACT', value: env.GA4_WEB_STREAM_ID } } });
    }
    assert.equal(result.period.days, days);
  }
});

test('valid empty Google reports produce genuine zero totals and empty lists, not an error or invented series', async () => {
  const context = fixture({ empty: true });
  const result = await context.report(env, { range: '28d' });
  assert.ok(Object.values(result.summary).every(value => value === 0));
  for (const key of ['daily', 'pages', 'countries', 'channels', 'events', 'sources', 'languages']) assert.deepEqual(result[key], []);
});

test('data-quality flags and sampling remain attached to the aggregate report', async () => {
  const context = fixture({ transform(url, data) {
    if (!url.endsWith(':batchRunReports') || data.reports.length !== 5) return;
    data.reports[3].metadata.subjectToThresholding = true;
    data.reports[2].metadata.dataLossFromOtherRow = true;
    data.reports[1].metadata.samplingMetadatas = [{ samplesReadCount: '500', samplingSpaceSize: '1000' }];
  } });
  const result = await context.report(env, { range: '90d' });
  assert.deepEqual(result.dataQuality, {
    subjectToThresholding: true, dataLossFromOtherRow: true,
    sampling: [{ report: 'daily', samplesReadCount: 500, samplingSpaceSize: 1000 }], currencyCode: 'USD',
  });
});

test('cached responses are isolated copies, expire after fifteen minutes, and respect manual refresh cooldowns', async () => {
  const context = fixture();
  const first = await context.report(env, { range: '7d' });
  first.summary.activeUsers = 999;
  const cached = await context.report(env, { range: '7d' });
  assert.equal(cached.summary.activeUsers, 12);
  assert.equal(cached.cache.cached, true);
  assert.equal(context.calls.length, 3);
  await assert.rejects(() => context.report(env, { range: '7d', refresh: true }), error => failure('analytics_refresh_limited', 429)(error) && error.retryAfter === 60);
  context.clock.value += 60001;
  assert.equal((await context.report(env, { range: '7d', refresh: true })).cache.cached, false);
  assert.equal(context.calls.length, 5, 'A refresh reuses the unexpired server token');
  context.clock.value += 15 * 60000 + 1;
  assert.equal((await context.report(env, { range: '7d' })).cache.cached, false);
  assert.equal(context.calls.length, 7);
  context.clock.value = startTime + 3600 * 1000;
  await context.report(env, { range: '7d' });
  assert.equal(context.calls.filter(call => call.url === TOKEN_URL).length, 2, 'Expired access tokens must be exchanged again');
});

test('cached reports reload after property midnight even while the fifteen-minute TTL is valid', async () => {
  const context = fixture();
  context.clock.value = Date.parse('2026-11-21T06:58:00Z'); // November 20, 23:58 in the property timezone.
  const first = await context.report(env, { range: '7d' });
  assert.equal(first.period.timeZone, 'America/Denver');
  assert.equal(first.period.endDate, '2026-11-19');
  context.clock.value += 30000;
  assert.equal((await context.report(env, { range: '7d' })).cache.cached, true);
  assert.equal(context.calls.length, 3);
  context.clock.value += 150000; // The UTC date is unchanged, but the property's date has advanced.
  assert.ok(Date.parse(first.cache.expiresAt) > context.clock.value);
  const next = await context.report(env, { range: '7d' });
  assert.equal(next.cache.cached, false);
  assert.equal(next.period.startDate, '2026-11-14');
  assert.equal(next.period.endDate, '2026-11-20');
  assert.equal(context.calls.length, 5, 'Midnight invalidation reuses the valid access token');
  assert.equal((await context.report(env, { range: '7d' })).cache.cached, true);
});

test('concurrent identical requests share one load, while streams and rotated credentials do not share report caches', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const context = fixture({ async intercept(url) { if (url !== TOKEN_URL) await gate; } });
  const one = context.report(env, { range: '28d' });
  const two = context.report(env, { range: '28d', refresh: true });
  release();
  assert.deepEqual(await one, await two);
  assert.equal(context.calls.length, 3);
  await context.report({ ...env, GA4_WEB_STREAM_ID: '16381416017' }, { range: '28d' });
  assert.equal(context.calls.length, 5, 'A different stream requires different report queries');
  await context.report({ ...env, GA4_SERVICE_ACCOUNT_JSON: JSON.stringify({ ...account, private_key_id: 'rotated-key-version' }) }, { range: '28d' });
  assert.equal(context.calls.length, 8, 'A rotated credential cannot reuse old reports or access tokens');
});

test('invalid ranges, property/stream IDs, credential JSON and untrusted token endpoints fail before sending credentials', async () => {
  for (const [badEnv, options, code] of [
    [env, { range: '1d' }, 'analytics_invalid_range'],
    [env, { range: { toString() { throw new Error('must not coerce'); } } }, 'analytics_invalid_range'],
    [env, { range: '7d', refresh: '1' }, 'analytics_invalid_range'],
    [{ ...env, GA4_PROPERTY_ID: 'G-MEASUREMENT' }, { range: '7d' }, 'analytics_not_configured'],
    [{ ...env, GA4_WEB_STREAM_ID: '' }, { range: '7d' }, 'analytics_not_configured'],
    [{ ...env, GA4_SERVICE_ACCOUNT_JSON: '' }, { range: '7d' }, 'analytics_not_configured'],
    [{ ...env, GA4_SERVICE_ACCOUNT_JSON: 'private-malformed-JSON' }, { range: '7d' }, 'analytics_credentials_invalid'],
    [{ ...env, GA4_SERVICE_ACCOUNT_JSON: JSON.stringify({ ...account, token_uri: 'https://attacker.example/token' }) }, { range: '7d' }, 'analytics_credentials_invalid'],
    [{ ...env, GA4_SERVICE_ACCOUNT_JSON: JSON.stringify({ ...account, private_key: '-----BEGIN PRIVATE KEY-----\nsecret-sentinel\n-----END PRIVATE KEY-----' }) }, { range: '7d' }, 'analytics_credentials_invalid'],
  ]) {
    const context = fixture();
    await assert.rejects(() => context.report(badEnv, options), failure(code, code === 'analytics_invalid_range' ? 400 : 503));
    assert.equal(context.calls.length, 0);
  }
});

test('property permission errors stay friendly and never expose Google response bodies or credentials', async () => {
  const context = fixture({ intercept(url) {
    if (url.endsWith(':batchRunReports')) return json({ error: { message: `private-provider-body ${account.private_key}` } }, 403);
  } });
  let rejected;
  try { await context.report(env, { range: '7d' }); } catch (error) { rejected = error; }
  assert.ok(failure('analytics_permission_denied', 403)(rejected));
  const visible = JSON.stringify({ message: rejected.message, logs: context.logs, error: rejected });
  assert.ok(!visible.includes('private-provider-body'));
  assert.ok(!visible.includes('PRIVATE KEY'));
  assert.ok(!visible.includes('test-access-token'));
});

test('long quota Retry-After responses stop promptly and throttle subsequent requests without sleeping', async () => {
  const context = fixture({ intercept(url) { if (url.endsWith(':batchRunReports')) return json({ error: 'private' }, 429, { 'Retry-After': '120' }); } });
  await assert.rejects(() => context.report(env, { range: '7d' }), error => failure('analytics_rate_limited', 429)(error) && error.retryAfter === 120);
  assert.equal(context.calls.filter(call => call.url.endsWith(':batchRunReports')).length, 2);
  const calls = context.calls.length;
  await assert.rejects(() => context.report(env, { range: '7d' }), error => failure('analytics_refresh_limited', 429)(error) && error.retryAfter === 120);
  assert.equal(context.calls.length, calls);
});

test('transient failures have a bounded retry, while malformed or unauthorized token responses do not become sessions', async () => {
  let attempts = 0;
  const context = fixture({ intercept(url, init) { if (url.endsWith(':batchRunReports') && JSON.parse(init.body).requests.length === 5 && attempts++ === 0) return json({ error: 'temporary' }, 503); } });
  assert.equal((await context.report(env, { range: '7d' })).summary.activeUsers, 12);
  assert.equal(attempts, 2);
  for (const response of [json({ error: 'private-token-rejection' }, 403), json({ access_token: 'bad', token_type: 'Bearer', expires_in: -1 })]) {
    const failed = fixture({ intercept(url) { if (url === TOKEN_URL) return response; } });
    await assert.rejects(() => failed.report(env, { range: '7d' }), failure('analytics_credentials_invalid', 503));
    assert.equal(failed.calls.length, 1);
  }
});

test('an unresponsive Google request is aborted within its deadline and returns a timeout without publishing zero data', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  let requestSignal;
  const context = fixture({ intercept(_url, init) {
    requestSignal = init.signal;
    started();
    return new Promise(() => {});
  } });
  const pending = context.report(env, { range: '7d' });
  const rejection = assert.rejects(pending, failure('analytics_timeout', 504));
  await ready;
  t.mock.timers.tick(5000);
  await rejection;
  assert.equal(requestSignal.aborted, true);
});

test('bad report shapes and unsafe numeric values cannot masquerade as successful aggregate statistics', async () => {
  const changes = [
    data => { data.reports.pop(); },
    data => { data.reports[0].metricHeaders[0].name = 'unrequestedMetric'; },
    data => { data.reports[0].rows[0].metricValues[0].value = '-1'; },
    data => { data.reports[0].rows[0].metricValues[0].value = '1.5'; },
    data => { data.reports[0].rows[0].metricValues[5].value = '1.5'; },
    data => { data.reports[0].rows[0].metricValues[6].value = 'Infinity'; },
    data => { data.reports[1].rows[0].dimensionValues[0].value = '20260230'; },
    data => { data.reports[1].metadata.timeZone = 'private-invalid-timezone'; },
    data => { data.reports[3].rows.push(data.reports[3].rows[0]); data.reports[3].rowCount = 2; },
    data => { delete data.reports[0].rows; data.reports[0].rowCount = 8; },
  ];
  for (const change of changes) {
    const context = fixture({ transform(url, data) { if (url.endsWith(':batchRunReports') && data.reports.length === 5) change(data); } });
    await assert.rejects(() => context.report(env, { range: '7d' }), failure('analytics_invalid_response', 502));
  }
});

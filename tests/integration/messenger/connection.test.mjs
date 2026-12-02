import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createMessengerConnectionCheck } from '../../../server/messenger/connection.mjs';

const pageId = '160133870515753',
  appId = '1195285190109115';
const env = {
  MESSENGER_PAGE_ID: pageId,
  MESSENGER_APP_ID: appId,
  MESSENGER_GRAPH_VERSION: 'v27.0',
  MESSENGER_PAGE_ACCESS_TOKEN: 'private-page-token-for-connection-fixture',
};
const now = () => Date.UTC(2026, 11, 3, 10);
const validApps = {
  data: [
    { id: '999888777', name: 'Other private application', subscribed_fields: ['feed'] },
    {
      id: appId,
      subscribed_fields: ['messages', 'messaging_postbacks', 'message_deliveries', 'message_reads'],
    },
  ],
};
function setup({
  page = { id: pageId, name: 'Private page display name' },
  apps = validApps,
  fetchImpl,
  timeoutMs = 100,
} = {}) {
  const calls = [];
  const check = createMessengerConnectionCheck({
    now,
    timeoutMs,
    fetchImpl:
      fetchImpl ||
      (async (url, options) => {
        calls.push({ url, options });
        return Response.json(url.includes('/me?') ? page : apps);
      }),
  });
  return { calls, check };
}

test('connection proof verifies the exact Page, own subscribed app and both required fields', async () => {
  const c = setup(),
    result = await c.check(env);
  assert.deepEqual(result, {
    pageVerified: true,
    appSubscribed: true,
    requiredFieldsSubscribed: true,
    graphVersion: 'v27.0',
    pageId,
    appId,
    checkedAt: '2026-12-03T10:00:00.000Z',
  });
  assert.deepEqual(
    c.calls.map((item) => item.url),
    [
      'https://graph.facebook.com/v27.0/me?fields=id',
      `https://graph.facebook.com/v27.0/${pageId}/subscribed_apps?fields=id,subscribed_fields&limit=100`,
    ],
  );
  for (const call of c.calls) {
    assert.equal(call.options.method, 'GET');
    assert.equal(call.options.redirect, 'manual');
    assert.deepEqual(call.options.headers, {
      Authorization: `Bearer ${env.MESSENGER_PAGE_ACCESS_TOKEN}`,
    });
    assert.equal(new URL(call.url).searchParams.has('access_token'), false);
  }
  const serialized = JSON.stringify(result);
  for (const value of [
    env.MESSENGER_PAGE_ACCESS_TOKEN,
    'Private page display name',
    'Other private application',
    '999888777',
  ])
    assert.equal(serialized.includes(value), false);
});

test('wrong Page identity fails closed before checking any app subscriptions', async () => {
  const c = setup({ page: { id: '999', name: 'Wrong private page' } }),
    result = await c.check(env);
  assert.equal(result.pageVerified, false);
  assert.equal(result.appSubscribed, false);
  assert.equal(result.error, 'messenger_connection_page_mismatch');
  assert.equal(c.calls.length, 1);
});

test('missing or malformed configuration performs no provider request', async () => {
  for (const input of [
    { ...env, MESSENGER_APP_ID: undefined },
    { ...env, MESSENGER_APP_ID: 'app;unsafe' },
    { ...env, MESSENGER_APP_ID: '999' },
    { ...env, MESSENGER_PAGE_ID: '999' },
    { ...env, MESSENGER_GRAPH_VERSION: 'v1.0' },
    { ...env, MESSENGER_PAGE_ACCESS_TOKEN: '' },
  ]) {
    const c = setup(),
      result = await c.check(input);
    assert.equal(result.error, 'messenger_connection_not_configured');
    assert.equal(c.calls.length, 0);
  }
});

test('token and permission failures reveal only safe codes, never raw provider diagnostics', async () => {
  for (const [status, code, expected] of [
    [401, 190, 'messenger_connection_reconnect_required'],
    [403, 200, 'messenger_connection_permission_denied'],
    [400, 10, 'messenger_connection_permission_denied'],
    [400, 190, 'messenger_connection_reconnect_required'],
    [429, 613, 'messenger_connection_rate_limited'],
    [503, 2, 'messenger_connection_unavailable'],
  ]) {
    const c = setup({
        fetchImpl: async () =>
          Response.json({ error: { code, message: env.MESSENGER_PAGE_ACCESS_TOKEN } }, { status }),
      }),
      result = await c.check(env);
    assert.equal(result.error, expected);
    assert.equal(result.pageVerified, false);
    assert.equal(JSON.stringify(result).includes(env.MESSENGER_PAGE_ACCESS_TOKEN), false);
  }
});

test('malformed Page and app payloads remain unverified', async () => {
  const missing = setup({ page: { name: 'not an identity' } });
  assert.equal((await missing.check(env)).error, 'messenger_connection_invalid_response');
  for (const apps of [
    {},
    { data: null },
    { data: [{ id: appId }] },
    { data: [{ id: appId, subscribed_fields: [123] }] },
  ]) {
    const c = setup({ apps }),
      result = await c.check(env);
    assert.equal(result.pageVerified, true);
    assert.equal(result.requiredFieldsSubscribed, false);
    assert.equal(result.error, 'messenger_connection_invalid_response');
  }
  const html = setup({ fetchImpl: async () => new Response('<html>not JSON</html>') });
  assert.equal((await html.check(env)).error, 'messenger_connection_invalid_response');
});

test('absent app and missing required fields are reported without following pagination URLs', async () => {
  const absent = setup({ apps: { data: [] } });
  assert.equal((await absent.check(env)).error, 'messenger_connection_app_not_subscribed');
  const paged = setup({
    apps: {
      data: [],
      paging: { next: `https://evil.example/?access_token=${env.MESSENGER_PAGE_ACCESS_TOKEN}` },
    },
  });
  const result = await paged.check(env);
  assert.equal(result.error, 'messenger_connection_subscription_unverified');
  assert.equal(result.appSubscribed, false);
  assert.equal(paged.calls.length, 2);
  assert.equal(JSON.stringify(result).includes('evil.example'), false);
  const incomplete = setup({ apps: { data: [{ id: appId, subscribed_fields: ['messages'] }] } });
  const fields = await incomplete.check(env);
  assert.equal(fields.appSubscribed, true);
  assert.equal(fields.requiredFieldsSubscribed, false);
  assert.equal(fields.error, 'messenger_connection_incomplete_subscriptions');
});

test('connection checks have an independent deadline even when fetch ignores cancellation', async () => {
  let abortedSignal;
  const c = setup({
    timeoutMs: 15,
    fetchImpl: (_url, options) => {
      abortedSignal = options.signal;
      return new Promise(() => {});
    },
  });
  const started = performance.now(),
    result = await c.check(env);
  assert.equal(result.error, 'messenger_connection_unavailable');
  assert.ok(performance.now() - started < 1000);
  assert.equal(abortedSignal.aborted, true);
});

test('the deadline includes stalled response bodies and bounds streamed bytes', async () => {
  let cancelled = false;
  const stalled = setup({
    timeoutMs: 15,
    fetchImpl: async () =>
      new Response(
        new ReadableStream({
          cancel() {
            cancelled = true;
          },
        }),
      ),
  });
  assert.equal((await stalled.check(env)).error, 'messenger_connection_unavailable');
  assert.equal(cancelled, true);
  const oversized = setup({ fetchImpl: async () => new Response(new Uint8Array(65537)) });
  assert.equal((await oversized.check(env)).error, 'messenger_connection_invalid_response');
});

test('redirects are never followed and expose no provider URL', async () => {
  const c = setup({
      fetchImpl: async () =>
        new Response(null, {
          status: 302,
          headers: { Location: 'https://untrusted.example/private' },
        }),
    }),
    result = await c.check(env);
  assert.equal(result.error, 'messenger_connection_unavailable');
  assert.equal(JSON.stringify(result).includes('untrusted'), false);
});

test('machine diagnostics identify provider rejection stage with bounded numeric fields only', async () => {
  for (const stage of ['page', 'subscriptions']) {
    let calls = 0;
    const c = setup({
      fetchImpl: async () => {
        calls++;
        if (stage === 'subscriptions' && calls === 1)
          return Response.json({ id: pageId, name: 'private' });
        return Response.json(
          {
            error: {
              code: 100,
              message: env.MESSENGER_PAGE_ACCESS_TOKEN,
              error_subcode: 12345,
              fbtrace_id: 'private-trace',
            },
          },
          { status: 400 },
        );
      },
    });
    const result = await c.check(env);
    assert.equal(result.error, 'messenger_connection_unavailable');
    assert.deepEqual(result.diagnostic, {
      stage,
      reason: 'provider_rejected',
      providerStatus: 400,
      providerCode: 100,
    });
    assert.equal(result.pageVerified, stage === 'subscriptions');
    const serialized = JSON.stringify(result);
    for (const value of [env.MESSENGER_PAGE_ACCESS_TOKEN, 'private-trace', '12345', 'private'])
      assert.equal(serialized.includes(value), false);
  }
});

test('machine diagnostics exclude malformed provider codes and distinguish network from deadline failures', async () => {
  for (const code of ['100', -1, 1e10, 1.5, null]) {
    const c = setup({
        fetchImpl: async () =>
          Response.json({ error: { code, message: 'private' } }, { status: 400 }),
      }),
      result = await c.check(env);
    assert.deepEqual(result.diagnostic, {
      stage: 'page',
      reason: 'provider_rejected',
      providerStatus: 400,
    });
  }
  const network = setup({
    fetchImpl: async () => {
      throw new Error(env.MESSENGER_PAGE_ACCESS_TOKEN);
    },
  });
  assert.deepEqual((await network.check(env)).diagnostic, { stage: 'page', reason: 'network' });
  const timeout = setup({ timeoutMs: 15, fetchImpl: () => new Promise(() => {}) });
  assert.deepEqual((await timeout.check(env)).diagnostic, { stage: 'page', reason: 'timeout' });
});

test('provider diagnostic hints use fixed allowlisted labels without returning provider text', async () => {
  for (const [message, expected] of [
    [
      `Requires pages_read_engagement. ${env.MESSENGER_PAGE_ACCESS_TOKEN}`,
      { requirement: 'pages_read_engagement' },
    ],
    ['Invalid appsecret_proof supplied; confidential details', { requirement: 'appsecret_proof' }],
    ['Requires Business Verification before continuing', { requirement: 'business_verification' }],
    ['Requires app_review approval', { requirement: 'app_review' }],
    ['Requires App Review approval', { requirement: 'app_review' }],
    [
      'Unsupported get request. Object private details',
      { providerReason: 'unsupported_get_request' },
    ],
    ['Unknown private permission private_permission_name', {}],
  ]) {
    const c = setup({
        fetchImpl: async () => Response.json({ error: { code: 100, message } }, { status: 400 }),
      }),
      result = await c.check(env);
    assert.deepEqual(result.diagnostic, {
      stage: 'page',
      reason: 'provider_rejected',
      providerStatus: 400,
      providerCode: 100,
      ...expected,
    });
    const serialized = JSON.stringify(result);
    assert.equal(serialized.includes(message), false);
    assert.equal(serialized.includes(env.MESSENGER_PAGE_ACCESS_TOKEN), false);
    assert.equal(serialized.includes('private details'), false);
    assert.equal(serialized.includes('private_permission_name'), false);
  }
});

test('a rejected code100 identity lookup permits independent fixed-Page subscription proof only', async () => {
  const calls = [];
  const c = setup({
      fetchImpl: async (url, options) => {
        calls.push({ url, options });
        if (url.includes('/me?'))
          return Response.json(
            { error: { code: 100, message: 'requires pages_read_engagement' } },
            { status: 400 },
          );
        return Response.json(validApps);
      },
    }),
    result = await c.check(env);
  assert.equal(result.pageVerified, false);
  assert.equal(result.appSubscribed, true);
  assert.equal(result.requiredFieldsSubscribed, true);
  assert.equal(result.error, 'messenger_connection_unavailable');
  assert.deepEqual(result.diagnostic, {
    stage: 'page',
    reason: 'provider_rejected',
    providerStatus: 400,
    providerCode: 100,
    requirement: 'pages_read_engagement',
  });
  assert.equal(calls.length, 2);
  assert.equal(
    calls[1].url,
    `https://graph.facebook.com/v27.0/${pageId}/subscribed_apps?fields=id,subscribed_fields&limit=100`,
  );
  for (const code of [10, 190, 200]) {
    let count = 0;
    const denied = setup({
      fetchImpl: async () => {
        count++;
        return Response.json({ error: { code, message: 'private' } }, { status: 400 });
      },
    });
    await denied.check(env);
    assert.equal(count, 1);
  }
});

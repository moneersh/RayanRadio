import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRadioSourceStatus, parseActiveBroadcastSource } from '../../../server/cms/radio-source.mjs';

const serviceInfo = (change = {}) => ({
  status: true,
  sourceStatus: true,
  broadcasting: { status: true, dj: 'Morning Show' },
  ...change,
});

test('classifies live DJ and AutoDJ only from an active MediaCP broadcast', () => {
  assert.equal(parseActiveBroadcastSource(serviceInfo()), 'live-dj');
  assert.equal(parseActiveBroadcastSource(serviceInfo({
    sourceStatus: false,
    broadcasting: { status: true, dj: '24/7 AUTODJ' },
  })), 'autodj');
  assert.equal(parseActiveBroadcastSource(serviceInfo({
    status: false,
    sourceStatus: false,
    broadcasting: { status: false, dj: 'Live DJ' },
  })), null);
  assert.equal(parseActiveBroadcastSource(serviceInfo({
    sourceStatus: false,
    broadcasting: { status: true, dj: 'Online DJ' },
  })), null);
  assert.equal(parseActiveBroadcastSource({ status: true, sourceStatus: true }), null);
});

test('reads only the fixed MediaCP service status with a server-side bearer key', async () => {
  const calls = [];
  const status = createRadioSourceStatus({
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return Response.json(serviceInfo());
    },
    logger: { error() { assert.fail('Unexpected source status error'); } },
  });
  assert.equal(await status({ MEDIACP_API_KEY: 'private-test-key' }), 'live-dj');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://broadcast.shoutstream.co.uk:2020/api/332/media-service/serviceInfo?extra=1');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer private-test-key');
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(calls[0].init.redirect, 'manual');
});

test('leaves source unknown without a valid key or when the provider is unavailable', async () => {
  const fetchImpl = async () => Response.json(serviceInfo());
  const status = createRadioSourceStatus({ fetchImpl, logger: { error() {} } });
  assert.equal(await status({}), null);
  assert.equal(await status({ MEDIACP_API_KEY: 'invalid\nkey' }), null);

  const failing = createRadioSourceStatus({
    fetchImpl: async () => new Response('Unauthorized', { status: 401 }),
    logger: { error() {} },
  });
  assert.equal(await failing({ MEDIACP_API_KEY: 'private-test-key' }), null);
});

test('caches a normalized source briefly and refreshes it afterward', async () => {
  let time = 0;
  let source = 'autodj';
  let calls = 0;
  const status = createRadioSourceStatus({
    now: () => time,
    fetchImpl: async () => {
      calls++;
      return Response.json(serviceInfo({
        sourceStatus: source === 'live-dj',
        broadcasting: { status: true, dj: source === 'autodj' ? '24/7 AutoDJ' : 'Morning Show' },
      }));
    },
    logger: { error() { assert.fail('Unexpected source status error'); } },
  });
  const env = { MEDIACP_API_KEY: 'private-test-key' };
  assert.equal(await status(env), 'autodj');
  source = 'live-dj';
  time = 14999;
  assert.equal(await status(env), 'autodj');
  time = 15000;
  assert.equal(await status(env), 'live-dj');
  assert.equal(calls, 2);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { createCmsWorker } from '../../../server/cms/worker.mjs';

const streamUrl = 'https://broadcast.shoutstream.co.uk/stream/8078';

test('permanent stream route redirects only to the configured public Shoutstream URL', async () => {
  const worker = createCmsWorker({ logger: { error() {} } });
  const response = await worker.fetch(new Request('https://rayanfm.net/stream'), {
    RADIO_STREAM_URL: streamUrl,
  });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), streamUrl);

  const query = await worker.fetch(new Request('https://rayanfm.net/stream?private=1'), {
    RADIO_STREAM_URL: streamUrl,
  });
  assert.equal(query.status, 400);
  const method = await worker.fetch(new Request('https://rayanfm.net/stream', { method: 'POST' }), {
    RADIO_STREAM_URL: streamUrl,
  });
  assert.equal(method.status, 405);
  const invalid = await worker.fetch(new Request('https://rayanfm.net/stream'), {
    RADIO_STREAM_URL: 'https://other.example/stream',
  });
  assert.equal(invalid.status, 503);
});

test('CMS route configuration and M3U playlist use the permanent public endpoints', () => {
  const configPath = new URL('../../../deployment/cms/wrangler.jsonc', import.meta.url);
  const config = ts.parseConfigFileTextToJson(configPath.pathname, readFileSync(configPath, 'utf8')).config;
  assert.ok(config.routes.some(route => route.pattern === 'rayanfm.net/stream*'));
  assert.ok(config.routes.some(route => route.pattern === 'rayanfm.net/radio.m3u'));
  assert.equal(config.vars.RADIO_STREAM_URL, streamUrl);

  const playlist = readFileSync(new URL('../../../public/radio.m3u', import.meta.url), 'utf8');
  assert.equal(playlist, '#EXTM3U\n#EXTINF:-1,Rayan FM 90.2\nhttps://rayanfm.net/stream\n');
});

test('M3U route returns a public playlist without the CMS admin fallback', async () => {
  const worker = createCmsWorker({ logger: { error() {} } });
  const response = await worker.fetch(new Request('https://rayanfm.net/radio.m3u'), {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'audio/x-mpegurl; charset=utf-8');
  assert.equal(await response.text(), '#EXTM3U\n#EXTINF:-1,Rayan FM 90.2\nhttps://rayanfm.net/stream\n');

  const head = await worker.fetch(new Request('https://rayanfm.net/radio.m3u', { method: 'HEAD' }), {});
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

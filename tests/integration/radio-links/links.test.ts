import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkShoutstreamLinks } from '../../../scripts/radio/check-links';
import { SHOUTSTREAM_LINKS } from '../../../src/features/radio/config/shoutstream';

const html = '<html><head><title>ShoutStream</title></head><body><h1>Rayan FM 90.2</h1><iframe src="/AudioPlayer/8078"></iframe></body></html>';

function provider(change?: (url: string) => Response | undefined) {
  let canceledAudio = false;
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    requests.push({ url, init });
    const changed = change?.(url);
    if (changed) return changed;
    if (url === SHOUTSTREAM_LINKS.stream || url === SHOUTSTREAM_LINKS.directStream) {
      return new Response(new ReadableStream({
        pull(controller) { controller.enqueue(new Uint8Array(1024).fill(255)); },
        cancel() { canceledAudio = true; },
      }), { headers: { 'content-type': 'audio/aacp' } });
    }
    if (url === SHOUTSTREAM_LINKS.metadata) {
      return new Response(JSON.stringify({ status: true, servername: 'Rayan FM' }), {
        headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
      });
    }
    if (url === SHOUTSTREAM_LINKS.referral) {
      return new Response(null, { status: 301, headers: { location: 'https://clients.shoutstream.co.uk/' } });
    }
    return new Response(html, { headers: { 'content-type': 'text/html' } });
  };
  return { fetcher, requests, audioCanceled: () => canceledAudio };
}

test('checks every public destination, follows the referral hop and cancels continuous audio', async () => {
  const fixture = provider();
  const result = await checkShoutstreamLinks(fixture.fetcher);
  assert.deepEqual(result.failures, []);
  assert.equal(result.checks.length, 6);
  assert.equal(fixture.audioCanceled(), true);
  assert.equal(fixture.requests.length, 7);
  for (const request of fixture.requests) {
    assert.equal(request.init?.method, 'GET');
    assert.equal(request.init?.credentials, 'omit');
    assert.equal(request.init?.redirect, 'manual');
    assert.ok(request.init?.signal instanceof AbortSignal);
  }
});

test('detects a successful HTTP response that contains an error page instead of audio', async () => {
  const fixture = provider(url => url === SHOUTSTREAM_LINKS.stream
    ? new Response(html, { headers: { 'content-type': 'text/html' } }) : undefined);
  const result = await checkShoutstreamLinks(fixture.fetcher);
  assert.deepEqual(result.failures.map(check => check.name), ['Live audio']);
});

test('detects a broken legacy direct route while the selected HTTPS service remains available', async () => {
  const fixture = provider(url => url === SHOUTSTREAM_LINKS.directStream
    ? new Response(html, { headers: { 'content-type': 'text/html' } }) : undefined);
  const result = await checkShoutstreamLinks(fixture.fetcher);
  assert.deepEqual(result.failures.map(check => check.name), ['Legacy direct audio']);
});

test('rejects offline metadata and metadata that a website browser cannot read', async () => {
  for (const [status, cors] of [[false, '*'], [true, 'https://other.example']] as const) {
    const fixture = provider(url => url === SHOUTSTREAM_LINKS.metadata
      ? new Response(JSON.stringify({ status, servername: 'Rayan FM' }), { headers: { 'access-control-allow-origin': cors } }) : undefined);
    const result = await checkShoutstreamLinks(fixture.fetcher);
    assert.deepEqual(result.failures.map(check => check.name), ['Track metadata']);
  }
});

test('does not follow referral redirects outside the provider or downgrade to HTTP', async () => {
  for (const location of ['https://other.example/', 'http://clients.shoutstream.co.uk/']) {
    const fixture = provider(url => url === SHOUTSTREAM_LINKS.referral
      ? new Response(null, { status: 302, headers: { location } }) : undefined);
    const result = await checkShoutstreamLinks(fixture.fetcher);
    assert.deepEqual(result.failures.map(check => check.name), ['Footer referral link']);
    assert.ok(!fixture.requests.some(request => request.url === location));
  }
});

test('bounds redirect loops and detects a missing station player without hiding other results', async () => {
  const fixture = provider(url => {
    if (url === SHOUTSTREAM_LINKS.referral) return new Response(null, { status: 301, headers: { location: SHOUTSTREAM_LINKS.referral } });
    if (url === SHOUTSTREAM_LINKS.player) return new Response(html.replace('AudioPlayer/8078', 'unavailable'), { headers: { 'content-type': 'text/html' } });
  });
  const result = await checkShoutstreamLinks(fixture.fetcher);
  assert.deepEqual(result.failures.map(check => check.name), ['ShoutStream listening page', 'Footer referral link']);
  assert.equal(result.checks.length, 6);
  assert.equal(fixture.requests.filter(request => request.url === SHOUTSTREAM_LINKS.referral).length, 4);
});

test('rejects oversized metadata rather than buffering an unbounded response', async () => {
  const fixture = provider(url => url === SHOUTSTREAM_LINKS.metadata ? new Response('x'.repeat(262145)) : undefined);
  const result = await checkShoutstreamLinks(fixture.fetcher);
  assert.deepEqual(result.failures.map(check => check.name), ['Track metadata']);
  assert.equal(result.failures[0].detail, 'Response is too large');
});

test('reports malformed metadata without printing its contents', async () => {
  const fixture = provider(url => url === SHOUTSTREAM_LINKS.metadata ? new Response('private-marker-not-for-logs') : undefined);
  const result = await checkShoutstreamLinks(fixture.fetcher);
  assert.equal(result.failures[0].detail, 'Metadata response is not valid JSON');
  assert.ok(!JSON.stringify(result).includes('private-marker'));
});

test('detects an unbranded soft error on the provider or referral page', async () => {
  const fixture = provider(url => (url === SHOUTSTREAM_LINKS.website || url === SHOUTSTREAM_LINKS.referral)
    ? new Response(`<html><body>${'Error '.repeat(30)}</body></html>`, { headers: { 'content-type': 'text/html' } }) : undefined);
  const result = await checkShoutstreamLinks(fixture.fetcher);
  assert.deepEqual(result.failures.map(check => check.name), ['Player provider link', 'Footer referral link']);
});

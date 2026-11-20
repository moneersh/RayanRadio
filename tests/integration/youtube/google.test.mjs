import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createYouTubeClient, durationSeconds, YouTubeError } from '../../../server/youtube/google.mjs';

const apiKey = 'fake-private-youtube-api-key';
const channelId = `UC${'a'.repeat(22)}`;
const uploadsId = `UU${'a'.repeat(22)}`;
const playlistId = `PL${'b'.repeat(32)}`;
const videoId = 'abcdefghijk';
const secondVideoId = 'lmnopqrstuv';
const channel = { id: channelId, snippet: { title: 'Rayan FM Radio', customUrl: '@RayanFMRadio' }, contentDetails: { relatedPlaylists: { uploads: uploadsId } } };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
function fixture(handle = () => json({ items: [] }), options = {}) {
  const calls = [];
  const client = createYouTubeClient({
    env: { YOUTUBE_API_KEY: apiKey },
    fetchImpl: async (url, init) => { calls.push({ url: new URL(url), init }); return handle(url, init); },
    ...options,
  });
  return { client, calls };
}
const safeError = (code, status) => error => {
  assert.ok(error instanceof YouTubeError);
  assert.equal(error.code, code);
  if (status !== undefined) assert.equal(error.status, status);
  for (const text of [error.message, error.stack, JSON.stringify(error)]) {
    assert.ok(!text.includes(apiKey));
    assert.ok(!text.includes('private upstream detail'));
  }
  return true;
};

test('YouTube client resolves only the station public handle using a server-side API-key header', async () => {
  let reserved = 0;
  const f = fixture(() => {
    assert.equal(reserved, 1);
    return json({ items: [channel] });
  }, { beforeRequest: async () => { reserved++; } });
  assert.deepEqual(await f.client.resolveChannel(), {
    id: channelId, handle: 'RayanFMRadio', title: 'Rayan FM Radio',
    uploadsPlaylistId: uploadsId, url: 'https://www.youtube.com/@RayanFMRadio',
  });
  const [{ url, init }] = f.calls;
  assert.equal(url.origin, 'https://www.googleapis.com');
  assert.equal(url.pathname, '/youtube/v3/channels');
  assert.equal(url.searchParams.get('forHandle'), 'RayanFMRadio');
  assert.equal(url.searchParams.get('part'), 'snippet,contentDetails');
  assert.equal(url.searchParams.get('maxResults'), '50');
  assert.ok(url.searchParams.get('fields').includes('relatedPlaylists(uploads)'));
  assert.equal(url.searchParams.has('key'), false);
  assert.equal(url.searchParams.has('mine'), false);
  assert.equal(url.toString().includes(apiKey), false);
  assert.equal(init.headers['X-Goog-Api-Key'], apiKey);
  assert.equal(init.headers.Authorization, undefined);
  assert.equal(init.method, 'GET');
  assert.equal(init.redirect, 'manual');
  assert.ok(init.signal instanceof AbortSignal);
});

test('YouTube client optionally pins the resolved channel ID and rejects another channel', async () => {
  const correct = fixture(() => json({ items: [channel] }), { env: { YOUTUBE_API_KEY: apiKey, YOUTUBE_CHANNEL_ID: channelId } });
  assert.equal((await correct.client.resolveChannel()).id, channelId);
  const mismatch = fixture(() => json({ items: [channel] }), { env: { YOUTUBE_API_KEY: apiKey, YOUTUBE_CHANNEL_ID: `UC${'z'.repeat(22)}` } });
  await assert.rejects(mismatch.client.resolveChannel(), safeError('youtube_channel_mismatch'));
  const invalid = fixture(() => assert.fail('Invalid configuration must not call Google'), { env: { YOUTUBE_API_KEY: apiKey, YOUTUBE_CHANNEL_ID: 'https://attacker.example' } });
  await assert.rejects(invalid.client.resolveChannel(), safeError('youtube_invalid_request', 400));
});

test('YouTube client pins the uploads playlist alongside the station channel and rejects invalid configuration before fetching', async () => {
  const correct = fixture(() => json({ items: [channel] }), {
    env: { YOUTUBE_API_KEY: apiKey, YOUTUBE_CHANNEL_ID: channelId, YOUTUBE_UPLOADS_PLAYLIST_ID: uploadsId },
  });
  assert.equal((await correct.client.resolveChannel()).uploadsPlaylistId, uploadsId);
  const mismatch = fixture(() => json({ items: [channel] }), {
    env: { YOUTUBE_API_KEY: apiKey, YOUTUBE_CHANNEL_ID: channelId, YOUTUBE_UPLOADS_PLAYLIST_ID: `UU${'z'.repeat(22)}` },
  });
  await assert.rejects(mismatch.client.resolveChannel(), error => {
    safeError('youtube_uploads_mismatch')(error);
    assert.equal(error.retryable, false);
    return true;
  });
  for (const value of ['https://attacker.example', 'bad\nplaylist', 'p', '', 123]) {
    const invalid = fixture(() => assert.fail('Invalid uploads configuration must not call Google'), {
      env: { YOUTUBE_API_KEY: apiKey, YOUTUBE_CHANNEL_ID: channelId, YOUTUBE_UPLOADS_PLAYLIST_ID: value },
    });
    await assert.rejects(invalid.client.resolveChannel(), safeError('youtube_invalid_request', 400));
    assert.equal(invalid.calls.length, 0);
  }
});

test('YouTube client preserves playlist pagination without fetching later pages implicitly', async () => {
  const item = { id: playlistId, snippet: { channelId, title: 'Radio Programs' }, status: { privacyStatus: 'public' } };
  const f = fixture(() => json({ items: [item], nextPageToken: 'next-page-token' }));
  assert.deepEqual(await f.client.playlistsPage(channelId, 'first-page-token'), { items: [item], nextPageToken: 'next-page-token' });
  const [call] = f.calls;
  assert.equal(call.url.pathname, '/youtube/v3/playlists');
  assert.equal(call.url.searchParams.get('channelId'), channelId);
  assert.equal(call.url.searchParams.get('pageToken'), 'first-page-token');
  assert.equal(call.url.searchParams.get('maxResults'), '50');
  assert.equal(f.calls.length, 1);
});

test('uploads and playlist members use public playlistItems pages with safe token encoding', async () => {
  const item = { id: 'playlist-item-1', contentDetails: { videoId }, status: { privacyStatus: 'public' } };
  let reservations = 0;
  const f = fixture(() => json({ items: [item] }), { beforeRequest: async () => { reservations++; } });
  assert.deepEqual(await f.client.uploadsPage(uploadsId), { items: [item], nextPageToken: null });
  assert.deepEqual(await f.client.playlistItemsPage(playlistId, 'a+/=token&key=ignored'), { items: [item], nextPageToken: null });
  assert.equal(reservations, 2);
  assert.ok(f.calls.every(call => call.url.pathname === '/youtube/v3/playlistItems' && call.url.searchParams.get('maxResults') === '50'));
  assert.equal(f.calls[0].url.searchParams.get('playlistId'), uploadsId);
  assert.equal(f.calls[0].url.searchParams.has('pageToken'), false);
  assert.equal(f.calls[1].url.searchParams.get('pageToken'), 'a+/=token&key=ignored');
  assert.equal(f.calls[1].url.searchParams.has('key'), false);
});

test('videos are requested in a single batch of at most fifty IDs without unsupported paging parameters', async () => {
  const ids = Array.from({ length: 50 }, (_, index) => `v${String(index).padStart(10, '0')}`);
  const items = ids.map(id => ({ id, snippet: { channelId }, contentDetails: { duration: 'PT1M' }, status: { privacyStatus: 'public', embeddable: true } }));
  const f = fixture(() => json({ items }));
  assert.deepEqual(await f.client.videos(ids), items);
  const [call] = f.calls;
  assert.equal(call.url.pathname, '/youtube/v3/videos');
  assert.deepEqual(call.url.searchParams.get('id').split(','), ids);
  assert.equal(call.url.searchParams.has('maxResults'), false);
  assert.equal(call.url.searchParams.has('pageToken'), false);
  assert.equal(call.url.searchParams.has('statistics'), false);
  assert.ok(call.url.searchParams.get('fields').includes('embeddable'));
  await assert.rejects(f.client.videos([...ids, videoId]), safeError('youtube_invalid_request', 400));
  assert.equal(f.calls.length, 1);
});

test('missing private or deleted video resources are allowed while unrequested or duplicate video IDs are rejected', async () => {
  const f = fixture(() => json({ items: [{ id: videoId }] }));
  assert.deepEqual(await f.client.videos([videoId, secondVideoId]), [{ id: videoId }]);
  for (const items of [[{ id: secondVideoId }], [{ id: videoId }, { id: videoId }]]) {
    const malformed = fixture(() => json({ items }));
    await assert.rejects(malformed.client.videos([videoId]), safeError('youtube_invalid_response'));
  }
});

test('invalid IDs and tokens never consume quota or make an external request', async () => {
  const f = fixture(() => assert.fail('Invalid arguments must not call Google'), { beforeRequest: async () => assert.fail('Invalid arguments must not reserve quota') });
  for (const invoke of [
    () => f.client.videos(['bad-id']), () => f.client.videos('abcdefghijk'),
    () => f.client.playlistsPage('not-a-channel'),
    () => f.client.playlistItemsPage('https://attacker.example/path'),
    () => f.client.uploadsPage(uploadsId, 'bad\ntoken'),
    () => f.client.playlistsPage(channelId, 'x'.repeat(2049)),
  ]) await assert.rejects(invoke(), safeError('youtube_invalid_request', 400));
  assert.deepEqual(await f.client.videos([]), []);
  assert.equal(f.calls.length, 0);
});

test('API-key configuration is required only when making a request', async () => {
  const f = fixture(() => assert.fail('Missing credentials must not reach Google'), { env: {} });
  assert.deepEqual(await f.client.videos([]), []);
  await assert.rejects(f.client.resolveChannel(), safeError('youtube_not_configured'));
  const injection = fixture(() => assert.fail('Invalid credentials must not reach Google'), { env: { YOUTUBE_API_KEY: 'key\r\nHeader: injected' } });
  await assert.rejects(injection.client.resolveChannel(), safeError('youtube_not_configured'));
  assert.equal(f.calls.length, 0);
});

test('durable quota reservations run before every actual fetch and redact reservation failures', async () => {
  for (const code of ['quota_exhausted', 'storage_unavailable', 'sync_paused', 'unexpected-secret']) {
    const f = fixture(() => assert.fail('A rejected quota reservation must not call Google'), {
      beforeRequest: async () => { throw Object.assign(new Error(`private upstream detail ${apiKey}`), { code }); },
    });
    await assert.rejects(f.client.videos([videoId]), safeError(code === 'unexpected-secret' ? 'youtube_budget_unavailable' : code));
    assert.equal(f.calls.length, 0);
  }
});

test('YouTube daily quota errors and transient HTTP failures expose only safe classification', async () => {
  for (const reason of ['quotaExceeded', 'dailyLimitExceeded']) {
    const f = fixture(() => json({ error: { message: `private upstream detail ${apiKey}`, errors: [{ reason }] } }, 403));
    await assert.rejects(f.client.videos([videoId]), safeError('quota_exhausted', 403));
  }
  for (const status of [400, 401, 403, 404, 408, 429, 500, 503]) {
    const f = fixture(() => json({ error: { message: `private upstream detail ${apiKey}` } }, status));
    await assert.rejects(f.client.videos([videoId]), error => {
      safeError(`youtube_http_${status}`, status)(error);
      assert.equal(error.retryable, [408, 429, 500, 503].includes(status));
      return true;
    });
  }
});

test('network failures, redirects and non-JSON upstream responses never expose credentials or upstream bodies', async () => {
  const network = fixture(() => { throw new Error(`private upstream detail ${apiKey}`); });
  await assert.rejects(network.client.videos([videoId]), safeError('youtube_network_error'));
  const redirected = fixture(() => new Response('', { status: 302, headers: { Location: `https://attacker.example/?key=${apiKey}` } }));
  await assert.rejects(redirected.client.videos([videoId]), safeError('youtube_http_302', 302));
  assert.equal(redirected.calls.length, 1);
  const invalidJson = fixture(() => new Response(`private upstream detail ${apiKey}`));
  await assert.rejects(invalidJson.client.videos([videoId]), safeError('youtube_invalid_response'));
});

test('YouTube client aborts an unresponsive external request within its configured deadline', async () => {
  const client = createYouTubeClient({ env: { YOUTUBE_API_KEY: apiKey }, timeoutMs: 5,
    fetchImpl: (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error(`private upstream detail ${apiKey}`)), { once: true });
    }),
  });
  const keepAlive = setTimeout(() => {}, 1000);
  try { await assert.rejects(client.videos([videoId]), safeError('youtube_network_error')); }
  finally { clearTimeout(keepAlive); }
});

test('malformed API pages cannot be mistaken for a completed empty catalog page', async () => {
  for (const data of [null, [], {}, { items: null }, { items: [{}] }, { items: [{ id: '' }] },
    { items: [], nextPageToken: {} }, { items: [], nextPageToken: 'x'.repeat(2049) },
    { items: Array.from({ length: 51 }, (_, index) => ({ id: `item-${index}` })) }]) {
    const f = fixture(() => json(data));
    await assert.rejects(f.client.uploadsPage(uploadsId), safeError('youtube_invalid_response'));
  }
  const missing = fixture(() => json({ items: [] }));
  await assert.rejects(missing.client.resolveChannel(), safeError('youtube_channel_not_found', 404));
  for (const value of [{ ...channel, id: 'bad-channel' }, { ...channel, snippet: {} }, { ...channel, contentDetails: { relatedPlaylists: { uploads: 123 } } }]) {
    const f = fixture(() => json({ items: [value] }));
    await assert.rejects(f.client.resolveChannel(), safeError('youtube_invalid_response'));
  }
});

test('ISO 8601 durations cover normal episodes, long recordings and zero-duration live entries', () => {
  for (const [value, seconds] of [['PT0S', 0], ['PT59S', 59], ['PT1M30S', 90], ['PT2H', 7200], ['P1D', 86400], ['P1DT2H3M4S', 93784], ['PT1M0.5S', 60.5]]) {
    assert.equal(durationSeconds(value), seconds, value);
  }
  for (const value of [null, undefined, 60, '', 'P', 'PT', 'P1DT', 'P1Y', 'P1M', 'P1W', '-PT1S', 'PT-1S', 'PT1S trailing', 'P99999999999999999999D']) {
    assert.equal(durationSeconds(value), null, String(value));
  }
});

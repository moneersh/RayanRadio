import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyYouTubeDeployment } from '../../../scripts/youtube/check-deployment.mjs';

const base = 'https://rayan-youtube-test.workers.dev';
const now = Date.parse('2026-11-17T18:00:00Z');
const syncedAt = new Date(now - 3600000).toISOString();
const channelId = `UC${'a'.repeat(22)}`;
const videoId = 'abcdefghijk';
const categoryId = `PL${'b'.repeat(32)}`;
const sample = () => ({
  health: { status: 'ok', channelId, hasCatalog: true, syncedAt, lastFullAt: syncedAt, activeSync: false, lastErrorCode: null },
  programs: { channel: { id: channelId, handle: 'RayanFMRadio', title: 'Rayan FM', url: 'https://www.youtube.com/@RayanFMRadio' },
    categories: [{ id: categoryId, title: 'Radio Programs', videoCount: 2 }], totalVideos: 2, syncedAt, status: 'ready' },
  videos: { videos: [{ id: videoId, title: 'Radio episode', description: 'Public station program.',
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`, publishedAt: '2026-10-01T12:00:00Z',
    durationSeconds: 1800, embeddable: true, liveBroadcastContent: 'none', watchUrl: `https://www.youtube.com/watch?v=${videoId}` }],
  nextCursor: 'opaque_cursor', syncedAt },
});

function fixture({ mutate = () => {}, respond } = {}) {
  const data = sample();
  mutate(data);
  const calls = [];
  const fetchImpl = async (input, init) => {
    const url = new URL(input);
    calls.push({ url, init });
    const route = url.pathname === '/api/health' ? 'health' : url.pathname === '/api/programs' ? 'programs' : url.pathname === '/api/videos' ? 'videos' : null;
    assert.ok(route, 'Checker must use only the public read endpoints');
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': route === 'health' ? 'no-store' : 'public, max-age=300', Vary: 'Origin' };
    if (init.headers.Origin) headers['Access-Control-Allow-Origin'] = init.headers.Origin;
    if (respond) {
      const response = respond({ route, url, init, data, headers });
      if (response) return response;
    }
    return new Response(JSON.stringify(data[route]), { headers });
  };
  return { data, calls, fetchImpl, verify: options => verifyYouTubeDeployment(base, { fetchImpl, now: () => now, ...options }) };
}

test('YouTube deployment check makes five cached GET checks with exact website CORS and no credentials or sync calls', async () => {
  const f = fixture();
  const result = await f.verify();
  assert.deepEqual(result, { origin: base, channelId, checks: 5, totalVideos: 2, categories: 1, syncedAt, warnings: [] });
  assert.deepEqual(f.calls.map(call => call.url.pathname), ['/api/health', '/api/programs', '/api/videos', '/api/programs', '/api/videos']);
  assert.deepEqual(f.calls.slice(1).map(call => call.init.headers.Origin), ['https://rayanfm.net', 'https://rayanfm.net', 'https://www.rayanfm.net', 'https://www.rayanfm.net']);
  for (const { url, init } of f.calls) {
    assert.equal(url.origin, base);
    assert.equal(init.method, 'GET');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);
    assert.deepEqual(Object.keys(init.headers).sort(), init.headers.Origin ? ['Accept', 'Origin'] : ['Accept']);
    assert.equal(url.search, url.pathname === '/api/videos' ? '?limit=1' : '');
  }
});

test('deployment origin validation rejects static Pages, private hosts, credentials, paths and query credentials before fetching', async () => {
  for (const value of [undefined, '', 'http://api.example.com', 'https://localhost', 'https://localhost.', 'https://127.0.0.1',
    'https://10.1.2.3', 'https://172.20.0.1', 'https://192.168.1.1', 'https://169.254.169.254', 'https://100.64.0.1',
    'https://198.18.0.1', 'https://203.0.113.1', 'https://[::1]', 'https://[::ffff:127.0.0.1]', 'https://[fc00::1]',
    'https://[2001:db8::1]', 'https://service.internal', 'https://service.local', 'https://api',
    'https://moneersh.github.io', 'https://moneersh.github.io/', 'https://user:private-password@api.example.com',
    'https://api.example.com/api', 'https://api.example.com/?key=private-key', 'https://api.example.com/#secret']) {
    await assert.rejects(verifyYouTubeDeployment(value, { fetchImpl: () => assert.fail('Invalid origins must not be fetched') }), error => {
      assert.ok(!error.message.includes('private-password') && !error.message.includes('private-key'));
      return /public HTTPS API origin/.test(error.message);
    });
  }
});

test('optional channel pinning is checked locally and never added to public endpoint queries', async () => {
  const f = fixture();
  assert.equal((await f.verify({ expectedChannelId: channelId })).channelId, channelId);
  assert.ok(f.calls.every(call => !call.url.searchParams.has('channelId')));
  await assert.rejects(f.verify({ expectedChannelId: `UC${'z'.repeat(22)}` }), /expected RayanFMRadio/);
  await assert.rejects(f.verify({ expectedChannelId: 'invalid' }), /valid YouTube channel ID/);
  const foreign = fixture({ mutate: data => { data.programs.channel.handle = 'AnotherRadio'; } });
  await assert.rejects(foreign.verify(), /expected RayanFMRadio/);
  const inconsistent = fixture({ mutate: data => { data.health.channelId = `UC${'z'.repeat(22)}`; } });
  await assert.rejects(inconsistent.verify(), /expected RayanFMRadio/);
});

test('initial empty cache is rejected but a completed zero-video catalog is valid', async () => {
  const initial = fixture({ mutate: data => { data.health.hasCatalog = false; data.health.syncedAt = null; } });
  await assert.rejects(initial.verify(), /first complete YouTube catalog/);
  assert.equal(initial.calls.length, 1);
  const empty = fixture({ mutate: data => {
    data.programs.totalVideos = 0; data.programs.categories = []; data.programs.status = 'empty';
    data.videos.videos = []; data.videos.nextCursor = null;
  } });
  assert.equal((await empty.verify()).totalVideos, 0);
});

test('published cache can remain available during an incremental sync or temporary safe background error', async () => {
  const f = fixture({ mutate: data => { data.programs.status = 'syncing'; data.health.activeSync = true; data.health.lastErrorCode = 'youtube_http_503'; } });
  assert.equal((await f.verify()).checks, 5);
});

test('health exposes public status only and must not leak credentials or raw upstream errors', async () => {
  for (const mutate of [
    data => { data.health.status = 'unavailable'; },
    data => { data.health.apiKey = 'fake-private-key'; },
    data => { data.health.lastErrorCode = 'private@example.com fake-secret'; },
    data => { data.health.channelId = 'not-a-channel'; },
    data => { data.health.activeSync = 'yes'; },
  ]) {
    const f = fixture({ mutate });
    await assert.rejects(f.verify(), error => !/fake-private-key|private@example.com|fake-secret/.test(error.message));
  }
});

test('catalogs older than twenty-six hours warn without failing, and thirty-day old data fails', async () => {
  for (const age of [27 * 3600000, 30 * 86400000]) {
    const old = new Date(now - age).toISOString();
    const f = fixture({ mutate: data => { data.health.syncedAt = old; data.programs.syncedAt = old; data.videos.syncedAt = old; } });
    if (age < 30 * 86400000) {
      const result = await f.verify();
      assert.equal(result.warnings.length, 1);
      assert.match(result.warnings[0], /26 hours/);
    } else await assert.rejects(f.verify(), /30 days old/);
  }
});

test('malformed timestamps and future synchronization timestamps fail safely', async () => {
  for (const mutate of [
    data => { data.programs.syncedAt = null; },
    data => { data.programs.syncedAt = 'yesterday'; },
    data => { data.programs.syncedAt = '2026-02-31T12:00:00Z'; },
    data => { data.health.lastFullAt = new Date(now + 1).toISOString(); },
    data => { data.videos.syncedAt = new Date(now + 1).toISOString(); },
    data => { data.videos.videos[0].publishedAt = '2026-02-31T12:00:00Z'; },
    data => { data.videos.videos[0].publishedAt = '1969-12-31T23:59:59Z'; },
  ]) await assert.rejects(fixture({ mutate }).verify(), /timestamp|sync time/);
});

test('public upcoming videos can have a valid future publication date without treating cache timestamps as future', async () => {
  const f = fixture({ mutate: data => {
    data.videos.videos[0].liveBroadcastContent = 'upcoming';
    data.videos.videos[0].publishedAt = new Date(now + 7 * 86400000).toISOString();
    data.videos.videos[0].durationSeconds = null;
  } });
  assert.equal((await f.verify()).totalVideos, 2);
});

test('static HTML, malformed JSON and non-success HTTP statuses fail without dumping response content', async () => {
  for (const response of [
    () => new Response('<html>private body</html>', { headers: { 'Content-Type': 'text/html' } }),
    () => new Response('not JSON private body', { headers: { 'Content-Type': 'application/json' } }),
    () => new Response('private body', { status: 404 }),
    () => new Response('{"error":"private body"}', { status: 503, headers: { 'Content-Type': 'application/json' } }),
    () => new Response('private body', { status: 403 }),
    () => new Response('', { status: 302, headers: { Location: 'https://private.example' } }),
  ]) {
    const f = fixture({ respond: () => response() });
    await assert.rejects(f.verify(), error => !error.message.includes('private body') && !error.message.includes('private.example'));
  }
});

test('network errors are redacted and do not expose request URLs or underlying details', async () => {
  await assert.rejects(verifyYouTubeDeployment(base, { fetchImpl: async () => { throw new Error('private token underlying detail'); } }), error => {
    assert.equal(error.message, 'GET /api/health could not be reached over HTTPS.');
    return true;
  });
});

test('CORS must match both exact website origins and vary by Origin', async () => {
  for (const change of [
    headers => { headers['Access-Control-Allow-Origin'] = '*'; },
    headers => { delete headers['Access-Control-Allow-Origin']; },
    headers => { headers['Access-Control-Allow-Origin'] = 'https://rayanfm.net.evil.example'; },
    headers => { delete headers.Vary; },
    headers => { headers.Vary = 'Accept-Encoding'; },
  ]) {
    const f = fixture({ respond: ({ route, data, headers }) => {
      if (route === 'health') return;
      change(headers);
      return new Response(JSON.stringify(data[route]), { headers });
    } });
    await assert.rejects(f.verify(), /exact website origin/);
  }
  const wwwDenied = fixture({ respond: ({ route, init, data, headers }) => {
    if (init.headers.Origin !== 'https://www.rayanfm.net') return;
    headers['Access-Control-Allow-Origin'] = 'https://rayanfm.net';
    return new Response(JSON.stringify(data[route]), { headers });
  } });
  await assert.rejects(wwwDenied.verify(), /exact website origin/);
});

test('published responses cannot advertise a cache lifetime greater than five minutes', async () => {
  const f = fixture({ respond: ({ route, data, headers }) => {
    if (route === 'health') return;
    headers['Cache-Control'] = 'public, max-age=300, s-maxage=3600';
    return new Response(JSON.stringify(data[route]), { headers });
  } });
  await assert.rejects(f.verify(), /300 seconds/);
});

test('category counts, video page size and pagination must agree with the published catalog', async () => {
  for (const mutate of [
    data => { data.programs.totalVideos = -1; },
    data => { data.programs.categories[0].videoCount = 3; },
    data => { data.programs.categories.push({ ...data.programs.categories[0] }); },
    data => { data.programs.status = 'empty'; },
    data => { data.videos.videos = []; },
    data => { data.videos.videos.push({ ...data.videos.videos[0] }); },
    data => { data.videos.nextCursor = null; },
    data => { data.videos.nextCursor = 'https://private.example/?token=bad'; },
    data => { data.programs.token = 'fake-secret'; },
  ]) await assert.rejects(fixture({ mutate }).verify(), error => !error.message.includes('fake-secret') && !error.message.includes('private.example'));
});

test('video metadata uses valid IDs, direct YouTube watch links and trusted HTTPS thumbnail paths', async () => {
  for (const mutate of [
    data => { data.videos.videos[0].id = 'bad-id'; },
    data => { data.videos.videos[0].watchUrl = 'https://attacker.example'; },
    data => { data.videos.videos[0].thumbnailUrl = `http://i.ytimg.com/vi/${videoId}/hqdefault.jpg`; },
    data => { data.videos.videos[0].thumbnailUrl = `https://i.ytimg.com.attacker.example/vi/${videoId}/hqdefault.jpg`; },
    data => { data.videos.videos[0].thumbnailUrl = `https://i1.ytimg.com/vi/${videoId}/hqdefault.jpg`; },
    data => { data.videos.videos[0].thumbnailUrl = `https://i.ytimg.com/vi/another-id1/hqdefault.jpg`; },
    data => { data.videos.videos[0].thumbnailUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg?token=bad`; },
    data => { data.videos.videos[0].durationSeconds = -1; },
    data => { data.videos.videos[0].embeddable = 'true'; },
    data => { data.videos.videos[0].liveBroadcastContent = 'invalid'; },
    data => { data.videos.videos[0].refreshToken = 'fake-secret'; },
  ]) await assert.rejects(fixture({ mutate }).verify(), /invalid public video metadata/);
  const noThumbnail = fixture({ mutate: data => { data.videos.videos[0].thumbnailUrl = null; data.videos.videos[0].durationSeconds = null; data.videos.videos[0].embeddable = false; } });
  assert.equal((await noThumbnail.verify()).totalVideos, 2);
});

test('invalid checker options are rejected before requests', async () => {
  const f = fixture();
  for (const options of [{ origins: [] }, { origins: ['*'] }, { origins: ['https://rayanfm.net/'] },
    { now: 1 }, { now: () => NaN }, { timeoutMs: 0 }, { timeoutMs: 60001 }, { timeoutMs: 1.5 }]) {
    await assert.rejects(f.verify(options));
  }
  assert.equal(f.calls.length, 0);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { YouTubeStore, DAY, RETENTION } from '../../../server/youtube/store.mjs';
import { createYouTubeSync } from '../../../server/youtube/sync.mjs';
import { YouTubeError } from '../../../server/youtube/google.mjs';
import { createYouTubeSyncAdmin } from '../../../server/youtube/sync-admin.mjs';

const channelId = `UC${'a'.repeat(22)}`;
const foreignChannel = `UC${'b'.repeat(22)}`;
const uploadsId = `UU${'a'.repeat(22)}`;
const id = index => `v${String(index).padStart(10,'0')}`;
const rawVideo = (index, overrides = {}) => ({
  id: id(index),snippet: { channelId,title: `Video ${index}`,description: `Description ${index}`,publishedAt: new Date(Date.UTC(2026,0,1,0,0,index)).toISOString(),
    thumbnails: { high: { url: `https://i.ytimg.com/vi/${id(index)}/hqdefault.jpg` } },liveBroadcastContent: 'none' },
  contentDetails: { duration: 'PT1M2S' },status: { privacyStatus: 'public',embeddable: true },...overrides,
});
const playlist = (playlistId, title = playlistId) => ({ id: playlistId,etag: 'unchanged-etag',snippet: { channelId,title },status: { privacyStatus: 'public' },contentDetails: { itemCount: 2 } });
const items = ids => ids.map(videoId => ({ id: `item-${videoId}`,contentDetails: { videoId } }));

function adapter(sqlite) {
  let chain = Promise.resolve();
  const executed = [];
  const schedule = fn => { const result = chain.then(fn);chain = result.catch(() => {});return result; };
  function execute(statement) {
    assert.ok(statement.values.length <= 100, `D1 bind limit: ${statement.values.length}`);
    executed.push(statement);
    const results = sqlite.prepare(statement.sql).all(...statement.values).map(row => ({ ...row }));
    return { results,meta: { changes: sqlite.prepare('SELECT changes() AS n').get().n },success: true };
  }
  function prepare(sql, values = []) { return { sql,values,bind(...args) { return prepare(sql,args); },
    first() { return schedule(() => execute(this).results[0] || null); },all() { return schedule(() => execute(this)); },run() { return schedule(() => execute(this)); } }; }
  return { prepare,executed,batch(statements) { return schedule(() => {
    sqlite.exec('BEGIN IMMEDIATE');
    try { const result = statements.map(execute);sqlite.exec('COMMIT');return result; }
    catch (error) { sqlite.exec('ROLLBACK');throw error; }
  }); } };
}

function fixture(t, { dailyQuota = 10000 } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../../../deployment/youtube/migrations/0001_youtube.sql',import.meta.url),'utf8'));
  sqlite.exec(readFileSync(new URL('../../../deployment/youtube/migrations/0002_sync_monitor.sql',import.meta.url),'utf8'));
  t.after(() => sqlite.close());
  const clock = { value: Date.parse('2026-11-17T12:00:00Z') };
  const now = () => clock.value;
  const db = adapter(sqlite);
  const store = new YouTubeStore(db,{ now,dailyQuota });
  const data = { uploads: [1,2,3],videos: new Map([1,2,3].map(index => [id(index),rawVideo(index)])),playlists: [playlist('PL-one'),playlist('PL-two')],
    memberships: new Map([['PL-one',[id(1),id(2)]],['PL-two',[id(2)]]]),fail: null,repeat: false };
  const calls = [];
  const logs = [];
  const googleFactory = ({ beforeRequest }) => {
    const call = async (kind, args, fn) => { await beforeRequest();calls.push([kind,...args]);if (data.fail === kind) throw data.failError || Object.assign(new Error('private API-key=response'),{ code: 'youtube_http_503' });return fn(); };
    const page = (list,token) => { const start = token ? Number(token) : 0;return { items: list.slice(start,start + 50),nextPageToken: start + 50 < list.length ? String(data.repeat ? start : start + 50) : null }; };
    return {
      resolveChannel: () => call('resolve',[],() => ({ id: channelId,title: 'Rayan FM',handle: 'RayanFMRadio',url: 'https://www.youtube.com/@RayanFMRadio',uploadsPlaylistId: uploadsId })),
      uploadsPage: (resource,token) => call('uploads',[resource,token],() => page(items(data.uploads.map(index => typeof index === 'number' ? id(index) : index)),token)),
      videos: ids => call('videos',[ids],() => ids.map(value => data.videos.get(value)).filter(Boolean)),
      playlistsPage: (resource,token) => call('playlists',[resource,token],() => page(data.playlists,token)),
      playlistItemsPage: (resource,token) => call('playlistItems',[resource,token],() => {
        const result = page(items(data.memberships.get(resource) || []),token);
        if (data.membershipCycle && resource === 'PL-one') result.nextPageToken = token === '100' ? '50' : token === '50' ? '100' : '50';
        return result;
      }),
    };
  };
  const service = () => createYouTubeSync({ store,env: {},googleFactory,now,logger: { error: line => logs.push(line) } });
  const f = { sqlite,db,store,clock,data,calls,logs,service,advance(ms) { clock.value += ms; },
    async drain(max = 1000) {
      for (let n = 0; n < max; n++) {
        const before = db.executed.length;
        const status = await service().processPending();
        assert.ok(db.executed.length - before <= 50, 'Each work unit must stay within Free D1 query limits');
        if (!await store.hasReady()) return status;
      }
      assert.fail('Sync did not finish within its bounded work units');
    } };
  return f;
}

test('admin monitor reports live jobs, catalog counts, quota and bounded error history; manual requests are deduplicated', async t => {
  const f = fixture(t);
  await f.drain();
  const initial = await f.store.monitor();
  assert.equal(initial.phase,'idle');
  assert.equal(initial.videoCount,3);
  assert.equal(initial.playlistCount,2);
  assert.ok(initial.quota.used > 0);
  assert.equal(initial.nextSyncAt, f.clock.value + 3600000);
  const wakes = [];
  const admin = createYouTubeSyncAdmin({ YOUTUBE_API_KEY: 'test-only-key', YOUTUBE_SYNC_QUEUE: { send: async value => wakes.push(value) } }, f.store);
  const calls = f.calls.length;
  await assert.rejects(createYouTubeSyncAdmin({},f.store).syncNow(), { code: 'youtube_not_configured' });
  const requests = await Promise.all([admin.syncNow(), admin.syncNow()]);
  assert.equal(requests.filter(result => result.outcome === 'accepted').length,1);
  assert.equal(wakes.length,1);
  assert.equal(f.calls.length,calls, 'Manual scheduling does not directly call Google');
  assert.equal((await admin.status()).phase,'queued');
  await f.service().processPending();
  const running = await admin.status();
  assert.equal(running.phase,'running');
  assert.ok(running.run.jobs.done > 0);
  assert.equal((await admin.syncNow()).outcome,'already_scheduled');
  f.data.fail = 'playlists';
  await f.drain();
  const failed = await admin.status();
  assert.equal(failed.lastError,'youtube_http_503');
  assert.equal(failed.errors[0].code,'youtube_http_503');
  assert.ok(!JSON.stringify(failed).includes('private API-key'));
  f.data.fail = null;
  f.advance(60000);
  await f.drain();
  assert.equal((await admin.status()).phase,'idle');
  assert.equal((await admin.status()).errors[0].code,'youtube_http_503');
  assert.equal((await admin.syncNow()).outcome,'cooldown');
  f.advance(300000);
  assert.equal((await admin.syncNow()).outcome,'accepted');
  f.advance(RETENTION + 1);
  await f.service().processPending();
  assert.equal((await admin.status()).errors.length,0);
});

test('manual sync cannot bypass the daily quota', async t => {
  const f = fixture(t);
  await f.drain();
  const { quota } = await f.store.monitor();
  f.sqlite.prepare('UPDATE youtube_quota SET units=? WHERE day=?').run(quota.limit,quota.day);
  const result = await f.store.requestSync();
  assert.equal(result.outcome,'quota_exhausted');
  assert.equal(result.status.phase,'idle');
});

test('bootstrap publishes only own public videos, supports overlapping categories and uncategorized videos', async t => {
  const f = fixture(t);
  f.data.uploads = [1,2,3,4,5,6];
  f.data.videos.set(id(2),rawVideo(2,{ status: { privacyStatus: 'public',embeddable: false } }));
  f.data.videos.set(id(4),rawVideo(4,{ snippet: { ...rawVideo(4).snippet,channelId: foreignChannel } }));
  f.data.videos.set(id(5),rawVideo(5,{ status: { privacyStatus: 'private',embeddable: true } }));
  f.data.videos.set(id(6),rawVideo(6,{ status: { privacyStatus: 'unlisted',embeddable: true } }));
  f.data.memberships.set('PL-one',[id(1),id(2),id(4),id(5)]);
  f.data.playlists.push({ ...playlist('PL-foreign'),snippet: { channelId: foreignChannel,title: 'Foreign' } },{ ...playlist('PL-private'),status: { privacyStatus: 'private' } });
  await f.drain();
  const programs = (await f.store.publicPrograms()).data;
  assert.equal(programs.status,'ready');assert.equal(programs.totalVideos,3);
  assert.deepEqual(programs.categories.map(row => [row.id,row.videoCount]),[['PL-one',2],['PL-two',1]]);
  const all = (await f.store.publicVideos()).data.videos;
  assert.deepEqual(all.map(row => row.id),[id(3),id(2),id(1)]);
  assert.equal(all[1].embeddable,false);assert.equal(all[1].durationSeconds,62);
  assert.equal((await f.store.publicVideos({ category: 'PL-two' })).data.videos[0].id,id(2));
  assert.ok(!JSON.stringify(programs).includes('private'));assert.ok(!JSON.stringify(all).includes('API-key'));
});

test('full synchronization follows every uploads, playlists and membership page with duplicate IDs deduplicated', async t => {
  const f = fixture(t);
  f.data.uploads = [...Array.from({ length: 101 },(_,i) => i + 1),1,2];
  f.data.videos = new Map(Array.from({ length: 101 },(_,i) => [id(i + 1),rawVideo(i + 1)]));
  f.data.playlists = Array.from({ length: 51 },(_,i) => playlist(`PL-${i}`));
  f.data.memberships = new Map(f.data.playlists.map(row => [row.id,[]]));
  f.data.memberships.set('PL-0',Array.from({ length: 101 },(_,i) => id(i + 1)));
  await f.drain();
  assert.equal((await f.store.publicPrograms()).data.totalVideos,101);
  assert.equal(f.calls.filter(row => row[0] === 'uploads').length,3);
  assert.equal(f.calls.filter(row => row[0] === 'playlists').length,2);
  assert.equal(f.calls.filter(row => row[0] === 'playlistItems' && row[1] === 'PL-0').length,3);
  const requested = f.calls.filter(row => row[0] === 'videos').flatMap(row => row[1]);
  assert.equal(requested.length,101);assert.equal(new Set(requested).size,101);
  assert.ok(f.calls.filter(row => row[0] === 'videos').every(row => row[1].length <= 50));
});

test('hourly reconciliation detects same-etag same-count membership replacement and preserves All Videos', async t => {
  const f = fixture(t);await f.drain();
  f.advance(3600001);
  f.data.playlists = [playlist('PL-one','Renamed')];
  f.data.memberships.set('PL-one',[id(2),id(3)]);
  f.data.uploads = [3]; // Incremental recent prefix must never remove older uploads.
  await f.drain();
  const programs = (await f.store.publicPrograms()).data;
  assert.equal(programs.totalVideos,3);
  assert.deepEqual(programs.categories,[{ id: 'PL-one',title: 'Renamed',videoCount: 2 }]);
  assert.deepEqual((await f.store.publicVideos({ category: 'PL-one' })).data.videos.map(row => row.id),[id(3),id(2)]);
  assert.equal(f.calls.filter(row => row[0] === 'resolve').length,1);
  f.data.memberships.set('PL-one',[id(3)]);
  f.advance(DAY);await f.drain();
  assert.equal((await f.store.publicPrograms()).data.totalVideos,1);
  assert.equal(f.calls.filter(row => row[0] === 'resolve').length,2);
});

test('partial Google failures preserve the published catalog and resume from durable checkpoints', async t => {
  const f = fixture(t);await f.drain();
  const before = (await f.store.publicPrograms()).data;
  f.advance(DAY);f.data.uploads = [1];f.data.playlists = [];f.data.fail = 'playlists';
  await f.drain();
  assert.equal((await f.store.publicPrograms()).data.totalVideos,3);
  assert.equal((await f.store.publicPrograms()).data.syncedAt,before.syncedAt);
  const resolveCalls = f.calls.filter(row => row[0] === 'resolve').length;
  f.data.fail = null;f.advance(60001);await f.drain();
  assert.equal((await f.store.publicPrograms()).data.totalVideos,1);
  assert.equal(f.calls.filter(row => row[0] === 'resolve').length,resolveCalls);
  assert.ok(f.logs.every(line => !line.includes('private') && !line.includes('API-key')));
});

test('longer playlist pagination cycles cannot publish a truncated catalog and resume safely after recovery', async t => {
  const f = fixture(t);await f.drain();
  f.advance(DAY);
  f.data.uploads = Array.from({ length: 101 },(_,i) => i + 1);
  f.data.videos = new Map(f.data.uploads.map(index => [id(index),rawVideo(index)]));
  f.data.memberships.set('PL-one',f.data.uploads.map(index => id(index)));
  f.data.membershipCycle = true;
  await f.drain();
  assert.equal((await f.store.health()).lastErrorCode,'youtube_repeated_page_token');
  assert.equal((await f.store.publicPrograms()).data.totalVideos,3);
  assert.equal((await f.store.health()).activeSync,false);
  f.data.membershipCycle = false;f.advance(300001);await f.drain();
  assert.equal((await f.store.publicPrograms()).data.totalVideos,101);
  assert.equal((await f.store.health()).lastErrorCode,null);
});

test('hourly uploads scan continues across a mixed known/new page until a completely known batch', async t => {
  const f = fixture(t);await f.drain();
  f.advance(3600001);
  f.data.uploads = [1,...Array.from({ length: 55 },(_,i) => i + 4),2,3];
  for (let index = 4;index <= 58;index++) f.data.videos.set(id(index),rawVideo(index));
  const before = f.calls.filter(row => row[0] === 'uploads').length;
  await f.drain();
  assert.equal((await f.store.publicPrograms()).data.totalVideos,58);
  assert.equal(f.calls.filter(row => row[0] === 'uploads').length - before,2);
});

test('expired leases fence stale work and duplicate wakeups do not repeat completed requests', async t => {
  const f = fixture(t);
  assert.equal(await f.store.acquire('old'),true);await f.store.start('old');
  const ready = await f.store.ready();const claimed = await f.store.claim(ready,'old');
  assert.equal(await f.store.acquire('loser'),false);
  f.advance(90001);assert.equal(await f.store.acquire('new'),true);
  assert.equal(await f.store.abortRun(claimed,'old','youtube_http_404'),false);
  assert.equal(await f.store.complete(claimed,'old'),false);
  assert.equal(await f.store.renew('old'),false);
  await f.store.release('old');assert.equal(await f.store.renew('new'),true);await f.store.release('new');
  await f.drain();const calls = f.calls.length;
  await f.service().processPending();await f.service().processPending();assert.equal(f.calls.length,calls);
});

test('30-day retention actually deletes published and failed staged API data even while Google remains unavailable', async t => {
  const f = fixture(t);await f.drain();
  f.advance(DAY);f.data.fail = 'playlists';await f.drain();
  assert.ok(f.sqlite.prepare('SELECT COUNT(*) AS n FROM youtube_stage_videos').get().n > 0);
  f.advance(RETENTION + 1);f.data.fail = 'resolve';await f.service().processPending();
  for (const table of ['youtube_videos','youtube_playlists','youtube_memberships','youtube_playlist_pages','youtube_stage_videos','youtube_stage_pages','youtube_seen_videos']) {
    assert.equal(f.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n,0,table);
  }
  assert.equal((await f.store.publicPrograms()).data.totalVideos,0);
  assert.equal((await f.store.publicPrograms()).data.channel.title,null);
});

test('catalog cache expiration includes the oldest channel metadata and never serves an expired title', async t => {
  const f = fixture(t);await f.drain();
  f.sqlite.prepare('UPDATE youtube_state SET channel_fetched_at=? WHERE id=1').run(f.clock.value - RETENTION + 1000);
  assert.equal((await f.store.publicPrograms()).expiresAt,f.clock.value + 1000);
  f.advance(1001);
  assert.equal((await f.store.publicPrograms()).data.channel.title,null);
  await f.service().processPending();
  assert.equal(f.sqlite.prepare('SELECT channel_title FROM youtube_state WHERE id=1').get().channel_title,null);
});

test('keyset cursors are stable across equal dates, filter-bound and invalidated distinctly on publication', async t => {
  const f = fixture(t);f.data.videos.set(id(2),rawVideo(2,{ snippet: { ...rawVideo(2).snippet,publishedAt: rawVideo(3).snippet.publishedAt } }));await f.drain();
  const first = await f.store.publicVideos({ limit: 1 });
  assert.equal(first.data.videos[0].id,id(3));assert.ok(first.data.nextCursor);
  const second = await f.store.publicVideos({ limit: 1,cursor: first.data.nextCursor });assert.equal(second.data.videos[0].id,id(2));
  await assert.rejects(f.store.publicVideos({ category: 'PL-one',cursor: first.data.nextCursor }),{ code: 'invalid_cursor',status: 400 });
  await assert.rejects(f.store.publicVideos({ cursor: 'garbage' }),{ code: 'invalid_cursor',status: 400 });
  f.advance(3600001);await f.drain();
  await assert.rejects(f.store.publicVideos({ cursor: first.data.nextCursor }),{ code: 'catalog_changed',status: 409 });
});

test('quota reservations cap requests durably and idle minute recovery makes no Google calls', async t => {
  const f = fixture(t,{ dailyQuota: 2 });await f.drain();
  assert.equal(f.calls.length,2);assert.equal(f.sqlite.prepare('SELECT units FROM youtube_quota').get().units,2);
  for (let i = 0;i < 3;i++) { f.advance(60000);await f.service().processPending(); }
  assert.equal(f.calls.length,2);
  assert.equal((await f.store.health()).lastErrorCode,'quota_exhausted');
  assert.equal((await f.store.health()).activeSync,true);
});

test('a playlist deleted during enumeration aborts only staging and a fresh scan removes its old category', async t => {
  const f = fixture(t);await f.drain();
  const before = (await f.store.publicPrograms()).data;
  const lastFull = (await f.store.health()).lastFullAt;
  f.advance(3600001);f.data.fail = 'playlistItems';f.data.failError = new YouTubeError('youtube_http_404',{ status: 404,retryable: false });
  await f.drain();
  assert.deepEqual((await f.store.publicPrograms()).data,before);
  assert.equal((await f.store.health()).lastFullAt,lastFull);
  assert.equal((await f.store.health()).activeSync,false);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM youtube_runs').get().n,0);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM youtube_stage_playlists').get().n,0);
  const calls = f.calls.length;f.advance(299999);await f.service().processPending();assert.equal(f.calls.length,calls);
  f.data.fail = null;f.data.playlists = [playlist('PL-two')];f.advance(2);await f.drain();
  assert.equal((await f.store.publicPrograms()).data.totalVideos,3);
  assert.deepEqual((await f.store.publicPrograms()).data.categories,[{ id: 'PL-two',title: 'PL-two',videoCount: 1 }]);
});

test('an invalid upstream pagination token abandons the old checkpoint and restarts after a bounded delay', async t => {
  const f = fixture(t);await f.drain();f.advance(3600001);
  f.data.fail = 'uploads';f.data.failError = new YouTubeError('youtube_http_400',{ status: 400,retryable: false });
  await f.drain();assert.equal((await f.store.health()).activeSync,false);
  assert.equal((await f.store.publicPrograms()).data.totalVideos,3);
  assert.equal((await f.store.health()).lastErrorCode,'youtube_http_400');
  f.data.fail = null;f.advance(300001);await f.drain();assert.equal((await f.store.health()).lastErrorCode,null);
});

for (const status of [429,503]) {
  test(`upstream HTTP ${status} preserves the durable run and resumes its checkpoint instead of restarting`, async t => {
    const f = fixture(t);await f.drain();f.advance(DAY);
    f.data.fail = 'playlists';f.data.failError = new YouTubeError(`youtube_http_${status}`,{ status,retryable: true });
    await f.drain();const run = (await f.store.state()).active_run_id;assert.ok(run);
    const resolve = f.calls.filter(row => row[0] === 'resolve').length;
    assert.equal((await f.store.publicPrograms()).data.totalVideos,3);
    f.data.fail = null;f.advance(60001);await f.drain();
    assert.equal((await f.store.state()).active_run_id,null);
    assert.equal(f.calls.filter(row => row[0] === 'resolve').length,resolve);
  });
}

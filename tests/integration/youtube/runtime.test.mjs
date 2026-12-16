import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync,mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { build } = require('esbuild');
const { Miniflare,convertV4MiniflareOptions } = require('miniflare');
const { unstable_splitSqlQuery } = require('wrangler');
const channel = `UC${'a'.repeat(22)}`;
const uploads = `UU${'a'.repeat(22)}`;
const video = index => ({ id: `v${String(index).padStart(10,'0')}`,snippet: { channelId: channel,title: `Video ${index}`,description: 'Mock YouTube description',
  publishedAt: `2026-11-17T00:00:0${index}Z`,liveBroadcastContent: 'none',thumbnails: { high: { url: `https://i.ytimg.com/vi/v${String(index).padStart(10,'0')}/hqdefault.jpg` } } },
  contentDetails: { duration: 'PT2M' },status: { privacyStatus: 'public',embeddable: index !== 2 } });

test('named private sync service schedules a durable request without exposing a public mutation', async t => {
  const bundle = await build({ entryPoints: ['server/youtube/entrypoint.mjs'],bundle: true,write: false,platform: 'neutral',external: ['cloudflare:workers','node:*'],format: 'esm',target: 'es2022',logLevel: 'silent' });
  const runtime = new Miniflare(convertV4MiniflareOptions({ cf: false,host: '127.0.0.1',port: 0,workers: [
    { name: 'caller',modules: true,compatibilityDate: '2026-11-17',
      serviceBindings: { ADMIN: { name: 'youtube',entrypoint: 'YouTubeSyncService' }, PUBLIC: 'youtube' },
      script: `export default { async fetch(request,env) {
        const path = new URL(request.url).pathname;
        if(path === '/monitor') return Response.json(await env.ADMIN.status());
        if(path === '/sync') return Response.json(await env.ADMIN.syncNow());
        return env.PUBLIC.fetch(new Request('https://youtube.example'+path,request));
      } };` },
    { name: 'youtube',modules: true,script: bundle.outputFiles[0].text,compatibilityDate: '2026-11-17',compatibilityFlags: ['nodejs_compat'],
      d1Databases: { YOUTUBE_DB: 'private-youtube-monitor-test' },bindings: { YOUTUBE_API_KEY: 'isolated-test-key' },
      outboundService: async () => { assert.fail('Monitoring and scheduling must not contact Google directly'); } },
  ] }));
  t.after(() => runtime.dispose());
  const db = await runtime.getD1Database('YOUTUBE_DB','youtube');
  for (const file of ['0001_youtube.sql','0002_sync_monitor.sql']) {
    await db.batch(unstable_splitSqlQuery(readFileSync(new URL('../../../deployment/youtube/migrations/' + file,import.meta.url),'utf8')).map(sql => db.prepare(sql)));
  }
  await db.prepare('UPDATE youtube_state SET next_sync_at=? WHERE id=1').bind(Date.now() + 3600000).run();
  const call = (path,method = 'GET') => runtime.dispatchFetch('https://caller.example'+path,{method});
  assert.equal((await (await call('/monitor')).json()).phase,'idle');
  assert.equal((await call('/api/admin/youtube-sync/refresh','POST')).status,404);
  assert.equal((await (await call('/sync','POST')).json()).outcome,'accepted');
  assert.equal((await (await call('/sync','POST')).json()).outcome,'already_scheduled');
  assert.equal((await (await call('/monitor')).json()).phase,'queued');
});

test('actual workerd D1 and Queue bootstrap the cached public API without client credentials or repeated idle Google requests', { timeout: 30000 }, async t => {
  const directory = mkdtempSync(path.join(tmpdir(),'rayan-youtube-runtime-'));
  const bundle = await build({ entryPoints: ['server/youtube/worker.mjs'],bundle: true,write: false,platform: 'neutral',external: ['node:*'],format: 'esm',target: 'es2022',logLevel: 'silent' });
  const requests = [];
  const runtime = new Miniflare(convertV4MiniflareOptions({
    name: 'youtube-runtime-test',modules: true,script: bundle.outputFiles[0].text,compatibilityDate: '2026-11-17',compatibilityFlags: ['nodejs_compat'],
    d1Databases: { YOUTUBE_DB: 'youtube-runtime-test' },d1Persist: directory,queueProducers: { YOUTUBE_SYNC_QUEUE: 'youtube-runtime-queue' },
    queueConsumers: { 'youtube-runtime-queue': { maxBatchSize: 1,maxBatchTimeout: 0,maxRetries: 1 } },
    cf: false,host: '127.0.0.1',port: 0,bindings: { YOUTUBE_API_KEY: 'mock-private-key',YOUTUBE_ALLOWED_ORIGINS: 'https://rayanfm.net,https://www.rayanfm.net' },
    outboundService: async request => {
      const url = new URL(request.url);requests.push(url.pathname);
      assert.equal(request.method,'GET');assert.equal(request.headers.get('X-Goog-Api-Key'),'mock-private-key');assert.ok(!url.searchParams.has('key'));
      const json = items => new Response(JSON.stringify({ items }),{ headers: { 'Content-Type': 'application/json' } });
      if (url.pathname === '/youtube/v3/channels') return json([{ id: channel,snippet: { title: 'Rayan FM',customUrl: '@RayanFMRadio' },contentDetails: { relatedPlaylists: { uploads } } }]);
      if (url.pathname === '/youtube/v3/playlists') return json([{ id: 'PL-runtime',snippet: { channelId: channel,title: 'Runtime program' },contentDetails: { itemCount: 2 },status: { privacyStatus: 'public' } }]);
      if (url.pathname === '/youtube/v3/playlistItems') return json([1,2].map(index => ({ id: `item-${index}`,contentDetails: { videoId: video(index).id } })));
      if (url.pathname === '/youtube/v3/videos') return json(url.searchParams.get('id').split(',').map(value => video(Number(value.slice(1)))));
      return new Response('{}',{ status: 503 });
    },
  }));
  t.after(async () => { await runtime.dispose();rmSync(directory,{ recursive: true,force: true }); });
  const db = await runtime.getD1Database('YOUTUBE_DB');
  const migration = readFileSync(new URL('../../../deployment/youtube/migrations/0001_youtube.sql',import.meta.url),'utf8');
  await db.batch(unstable_splitSqlQuery(migration).map(sql => db.prepare(sql)));
  await db.batch(unstable_splitSqlQuery(readFileSync(new URL('../../../deployment/youtube/migrations/0002_sync_monitor.sql',import.meta.url),'utf8')).map(sql => db.prepare(sql)));
  const initial = await runtime.dispatchFetch('https://api.example/api/programs',{ headers: { Origin: 'https://rayanfm.net' } });
  assert.equal(initial.status,200);assert.equal((await initial.json()).status,'syncing');assert.equal(requests.length,0);
  const worker = await runtime.getWorker();await worker.scheduled({ cron: '* * * * *' });
  let state;
  const deadline = Date.now() + 10000;
  do {
    state = await db.prepare('SELECT * FROM youtube_state WHERE id=1').first();
    if (state.synced_at && !state.active_run_id) break;
    await new Promise(resolve => setTimeout(resolve,25));
  } while (Date.now() < deadline);
  assert.ok(state.synced_at,JSON.stringify(state));assert.equal(state.last_error,null);assert.equal(state.active_run_id,null);
  const programsResponse = await runtime.dispatchFetch('https://api.example/api/programs',{ headers: { Origin: 'https://www.rayanfm.net' } });
  assert.equal(programsResponse.headers.get('Access-Control-Allow-Origin'),'https://www.rayanfm.net');
  assert.match(programsResponse.headers.get('Cache-Control'),/max-age=300/);
  const programs = await programsResponse.json();assert.equal(programs.totalVideos,2);assert.equal(programs.categories[0].videoCount,2);assert.equal(programs.status,'ready');
  const firstResponse = await runtime.dispatchFetch('https://api.example/api/videos?limit=1');const first = await firstResponse.json();
  assert.equal(first.videos[0].id,video(2).id);assert.equal(first.videos[0].embeddable,false);
  const next = await runtime.dispatchFetch(`https://api.example/api/videos?limit=1&cursor=${first.nextCursor}`);
  assert.equal((await next.json()).videos[0].id,video(1).id);
  const health = await (await runtime.dispatchFetch('https://api.example/api/health')).json();assert.equal(health.hasCatalog,true);assert.equal(health.activeSync,false);
  assert.ok(!JSON.stringify(programs).includes('mock-private-key'));assert.ok(!JSON.stringify(health).includes('mock-private-key'));
  const count = requests.length;await worker.scheduled({ cron: '* * * * *' });
  const queue = await runtime.getQueueProducer('YOUTUBE_SYNC_QUEUE');await queue.send({ type: 'youtube-sync' });await queue.send({ type: 'youtube-sync' });
  await new Promise(resolve => setTimeout(resolve,100));assert.equal(requests.length,count);
  assert.equal((await runtime.dispatchFetch('https://api.example/api/videos?key=mock-private-key')).status,400);
});

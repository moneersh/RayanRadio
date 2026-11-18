import { randomUUID } from 'node:crypto';
import { createYouTubeClient, durationSeconds, YouTubeError } from './google.mjs';
import { CatalogError, DAY } from './store.mjs';

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID = /^[A-Za-z0-9_-]{2,150}$/;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const invalid = () => new CatalogError('youtube_invalid_response');
function payloadOf(job) {
  try { const value = JSON.parse(job.payload);if (!object(value)) throw new Error();return value; }
  catch { throw new CatalogError('youtube_invalid_job'); }
}

function itemIds(items) {
  const result = [];
  for (const item of items) {
    const id = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
    if (typeof id !== 'string' || !VIDEO_ID.test(id)) throw invalid();
    result.push(id);
  }
  return [...new Set(result)];
}

export function normalizeVideo(item, channelId) {
  if (!object(item) || typeof item.id !== 'string' || !VIDEO_ID.test(item.id) || !object(item.snippet) || !object(item.status)) throw invalid();
  if (typeof item.snippet.channelId !== 'string' || !['public','unlisted','private'].includes(item.status.privacyStatus)) throw invalid();
  if (item.snippet.channelId !== channelId || item.status.privacyStatus !== 'public') return null;
  const published = Date.parse(item.snippet.publishedAt);
  if (!Number.isFinite(published) || published < 0 || typeof item.snippet.title !== 'string'
    || typeof item.snippet.description !== 'string' || typeof item.status.embeddable !== 'boolean'
    || !['none','live','upcoming'].includes(item.snippet.liveBroadcastContent)) throw invalid();
  let thumbnailUrl = null;
  for (const size of ['maxres','standard','high','medium','default']) {
    const candidate = item.snippet.thumbnails?.[size]?.url;
    if (!candidate) continue;
    try {
      const url = new URL(candidate);
      if (url.protocol === 'https:' && !url.username && !url.password && url.hostname === 'i.ytimg.com') { thumbnailUrl = url.href; break; }
    } catch { /* An untrusted image address is never passed through. */ }
  }
  return { id: item.id,title: item.snippet.title,description: item.snippet.description,thumbnailUrl,
    publishedAt: new Date(published).toISOString(),durationSeconds: durationSeconds(item.contentDetails?.duration),
    embeddable: item.status.embeddable,liveBroadcastContent: item.snippet.liveBroadcastContent,
    watchUrl: `https://www.youtube.com/watch?v=${item.id}` };
}

/** One bounded, read-only Google request per durable work unit. */
export function createYouTubeSync({ store, env = {}, googleFactory = options => createYouTubeClient(options), logger = console }) {
  async function nextPage(job, kind, resourceId, token, payload = {}) {
    if (!token) return null;
    const next = { kind,resourceId,pageToken: token,payload };
    // Tokens are opaque. Persisted dedupe keys detect both immediate repeats
    // and longer pagination cycles across restarts and Queue redelivery.
    if (token === job.page_token || await store.jobExists(job.run_id, next)) throw new CatalogError('youtube_repeated_page_token');
    return next;
  }
  async function detailsJob(job, ids) {
    const existing = await store.existing(ids, { runId: job.run_id, canonicalOnly: false });
    // Full runs need current metadata even for already published videos.
    const seen = job.mode === 'full' ? await store.seen(ids, job.run_id) : existing;
    const hydrate = ids.filter(id => !seen.has(id));
    return { jobs: hydrate.length ? [{ kind: 'videos',payload: { ids: hydrate } }] : [],seen: hydrate };
  }
  async function handle(job, owner, google) {
    const state = await store.state();
    if (env.YOUTUBE_CHANNEL_ID && state.channel_id && env.YOUTUBE_CHANNEL_ID !== state.channel_id) throw new CatalogError('youtube_channel_mismatch');
    if (env.YOUTUBE_UPLOADS_PLAYLIST_ID && state.uploads_playlist_id && env.YOUTUBE_UPLOADS_PLAYLIST_ID !== state.uploads_playlist_id) throw new CatalogError('youtube_uploads_mismatch');
    if (job.kind === 'resolve') {
      const channel = await google.resolveChannel();
      if (state.channel_id && state.channel_id !== channel.id) throw new CatalogError('youtube_channel_mismatch');
      return store.complete(job, owner, { channel,jobs: [{ kind: 'uploads',resourceId: channel.uploadsPlaylistId }] });
    }
    if (!state.channel_id || !state.uploads_playlist_id) throw new CatalogError('youtube_channel_unresolved');
    if (job.kind === 'uploads') {
      const page = await google.uploadsPage(job.resource_id, job.page_token || null);
      const ids = itemIds(page.items);
      const existing = await store.existing(ids, { canonicalOnly: true });
      const work = await detailsJob(job, ids, owner);
      const next = await nextPage(job, 'uploads', job.resource_id, page.nextPageToken);
      if (next && (job.mode === 'full' || ids.length === 0 || existing.size < ids.length)) work.jobs.push(next);
      else work.jobs.push({ kind: 'playlists',resourceId: state.channel_id });
      return store.complete(job, owner, work);
    }
    if (job.kind === 'videos') {
      const payload = payloadOf(job);
      if (!Array.isArray(payload.ids) || payload.ids.length < 1 || payload.ids.length > 50 || payload.ids.some(id => !VIDEO_ID.test(id))) throw new CatalogError('youtube_invalid_job');
      const items = await google.videos(payload.ids);
      const allowed = new Set(payload.ids);
      if (!Array.isArray(items) || items.some(item => !allowed.has(item.id))) throw invalid();
      const videos = items.map(item => normalizeVideo(item, state.channel_id)).filter(Boolean);
      return store.complete(job, owner, { videos });
    }
    if (job.kind === 'playlists') {
      const page = await google.playlistsPage(state.channel_id, job.page_token || null);
      const playlists = [];
      for (const item of page.items) {
        if (!object(item.snippet) || !object(item.status)) throw invalid();
        if (typeof item.snippet.channelId !== 'string' || !['public','unlisted','private'].includes(item.status.privacyStatus)) throw invalid();
        if (item.snippet.channelId !== state.channel_id || item.status.privacyStatus !== 'public') continue;
        if (!PLAYLIST_ID.test(item.id) || typeof item.snippet.title !== 'string') throw invalid();
        playlists.push({ id: item.id,title: item.snippet.title,fingerprint: JSON.stringify([item.etag || '',item.snippet.title,item.contentDetails?.itemCount ?? null]) });
      }
      const jobs = playlists.map(playlist => ({ kind: 'playlistItems',resourceId: playlist.id,payload: { page: 0 } }));
      const next = await nextPage(job, 'playlists',state.channel_id,page.nextPageToken);
      jobs.push(next || { kind: 'publish' });
      return store.complete(job, owner, { playlists,jobs });
    }
    if (job.kind === 'playlistItems') {
      const payload = payloadOf(job);
      if (!Number.isSafeInteger(payload.page) || payload.page < 0) throw new CatalogError('youtube_invalid_job');
      const page = await google.playlistItemsPage(job.resource_id,job.page_token || null);
      const ids = itemIds(page.items);
      const work = await detailsJob(job,ids,owner);
      const next = await nextPage(job,'playlistItems',job.resource_id,page.nextPageToken,{ page: payload.page + 1 });
      if (next) work.jobs.push(next);
      work.page = { index: payload.page,ids };
      return store.complete(job,owner,work);
    }
    if (job.kind === 'publish') return store.publish(job,owner);
    throw new CatalogError('youtube_invalid_job');
  }

  async function processPending() {
    const owner = randomUUID();
    let acquired = false;
    let job;
    try {
      acquired = await store.acquire(owner);
      if (!acquired) return 'busy';
      // Retention is independent of Google availability and synchronization.
      await store.purge(owner);
      await store.start(owner);
      const ready = await store.ready();
      if (!ready) return 'idle';
      job = await store.claim(ready,owner);
      if (!job) return 'retry';
      job.mode = ready.mode;
      const google = googleFactory({ env,beforeRequest: () => store.reserveQuota(owner) });
      if (!await store.renew(owner)) return 'retry';
      const complete = await handle(job,owner,google);
      if (!complete) return 'retry';
      return 'processed';
    } catch (error) {
      const code = typeof error?.code === 'string' && /^[a-z0-9_]{1,80}$/.test(error.code) ? error.code : 'youtube_sync_failed';
      if (job && acquired) {
        try {
          const permanentCheckpoint = ['youtube_repeated_page_token','youtube_invalid_job','youtube_channel_unresolved','youtube_channel_mismatch','youtube_uploads_mismatch'].includes(code);
          const transient = code === 'quota_exhausted' || code === 'youtube_network_error' || /^youtube_http_(?:429|5\d\d)$/.test(code);
          if (permanentCheckpoint || (error instanceof YouTubeError && error.retryable === false && !transient)) {
            const aborted = await store.abortRun(job,owner,code);
            logger.error(JSON.stringify({ event: 'youtube_sync_restarted',code }));
            return aborted ? 'processed' : 'retry';
          }
          const delay = code === 'quota_exhausted' ? DAY : Math.min(3600000,60000 * 2 ** Math.min(job.attempts - 1,6));
          await store.fail(job,owner,code,delay);
          logger.error(JSON.stringify({ event: 'youtube_sync_failed',code }));
          return 'processed';
        } catch { /* Cron recovers the fenced job after the lease expires. */ }
      }
      logger.error(JSON.stringify({ event: 'youtube_sync_failed',code }));
      return 'retry';
    } finally { if (acquired) { try { await store.release(owner); } catch { logger.error('{"event":"youtube_release_failed"}'); } } }
  }
  return { processPending };
}

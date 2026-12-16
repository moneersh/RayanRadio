import { CatalogError, YouTubeStore } from './store.mjs';

/** Called exclusively through the private CMS service binding. */
export function createYouTubeSyncAdmin(env, store = new YouTubeStore(env.YOUTUBE_DB), logger = console) {
  return {
    status: () => store.monitor(),
    async syncNow() {
      if (typeof env.YOUTUBE_API_KEY !== 'string' || !env.YOUTUBE_API_KEY.trim()) throw new CatalogError('youtube_not_configured');
      const result = await store.requestSync();
      if (result.outcome === 'accepted') {
        // The minute heartbeat also sees the persisted due time if Queue is unavailable.
        try { await env.YOUTUBE_SYNC_QUEUE.send({ type: 'youtube-sync' }); }
        catch { logger.error('{"event":"youtube_manual_wake_failed"}'); }
      }
      return result;
    },
  };
}

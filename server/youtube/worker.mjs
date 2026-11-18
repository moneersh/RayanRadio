import { YouTubeStore, CatalogError } from './store.mjs';
import { createYouTubeSync } from './sync.mjs';

function origins(env) {
  const values = (env.YOUTUBE_ALLOWED_ORIGINS || 'https://rayanfm.net,https://www.rayanfm.net').split(',').map(value => value.trim()).filter(Boolean);
  for (const value of values) {
    const url = new URL(value);
    if (url.origin !== value || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)))) throw new CatalogError('youtube_not_configured');
  }
  return new Set(values);
}
function configured(env, { key = false } = {}) {
  if (!env.YOUTUBE_DB || (key && (typeof env.YOUTUBE_API_KEY !== 'string' || !env.YOUTUBE_API_KEY.trim()))) throw new CatalogError('youtube_not_configured');
}
function query(url) {
  const allowed = new Set(['limit','category','cursor']);
  for (const key of url.searchParams.keys()) if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1) throw new CatalogError('invalid_query',400);
  const value = url.searchParams.get('limit');
  if (value !== null && (!/^[1-9][0-9]?$/.test(value) || Number(value) > 24)) throw new CatalogError('invalid_query',400);
  const category = url.searchParams.get('category') || '';
  const cursor = url.searchParams.get('cursor');
  if ((url.searchParams.has('category') && !/^[A-Za-z0-9_-]{1,150}$/.test(category))
    || (cursor !== null && !/^[A-Za-z0-9_-]{1,1024}$/.test(cursor))) throw new CatalogError('invalid_query',400);
  return { limit: value === null ? 18 : Number(value),category,cursor };
}

export function createYouTubeWorker({ storeFactory = env => new YouTubeStore(env.YOUTUBE_DB), serviceFactory = options => createYouTubeSync(options),logger = console,now = Date.now } = {}) {
  const runtime = env => { const store = storeFactory(env); return { store,service: serviceFactory({ store,env,logger,now }) }; };
  const hasQueue = env => typeof env.YOUTUBE_SYNC_QUEUE?.send === 'function';
  const wake = env => env.YOUTUBE_SYNC_QUEUE.send({ type: 'youtube-sync' });
  async function continueReady(contact,env) { if (hasQueue(env) && await contact.store.hasReady()) await wake(env); }
  return {
    async fetch(request,env) {
      const headers = new Headers({ 'X-Content-Type-Options': 'nosniff',Vary: 'Origin','Cache-Control': 'no-store' });
      const respond = (data,status = 200) => { headers.set('Content-Type','application/json; charset=utf-8'); return new Response(status === 204 ? null : JSON.stringify(data),{ status,headers }); };
      try {
        const url = new URL(request.url);
        const origin = request.headers.get('Origin');
        const allowed = origins(env);
        if (origin && !allowed.has(origin)) throw new CatalogError('origin_not_allowed',403);
        if (origin) headers.set('Access-Control-Allow-Origin',origin);
        const path = url.pathname;
        if (!['/api/programs','/api/videos','/api/health'].includes(path)) throw new CatalogError('not_found',404);
        if (request.method === 'OPTIONS') {
          if (!origin || request.headers.get('Access-Control-Request-Method') !== 'GET'
            || (request.headers.get('Access-Control-Request-Headers') || '').split(',').some(value => value.trim() && value.trim().toLowerCase() !== 'accept')) throw new CatalogError('preflight_not_allowed',403);
          headers.set('Access-Control-Allow-Methods','GET');headers.set('Access-Control-Allow-Headers','Accept');headers.set('Access-Control-Max-Age','300');
          return respond(null,204);
        }
        if (request.method !== 'GET') { headers.set('Allow','GET, OPTIONS'); throw new CatalogError('method_not_allowed',405); }
        configured(env,{ key: path === '/api/health' });
        const { store } = runtime(env);
        if (path !== '/api/videos' && url.search) throw new CatalogError('invalid_query',400);
        if (path === '/api/health') return respond(await store.health());
        const result = path === '/api/videos' ? await store.publicVideos(query(url)) : await store.publicPrograms();
        const age = Math.max(0,Math.min(300,Math.floor((result.expiresAt - now()) / 1000)));
        headers.set('Cache-Control',age ? `public, max-age=${age}, s-maxage=${age}, must-revalidate` : 'no-store');
        return respond(result.data);
      } catch (error) {
        if (error instanceof CatalogError) return respond({ error: error.code },error.status);
        logger.error('{"event":"youtube_api_failed"}');
        return respond({ error: 'service_unavailable' },503);
      }
    },
    async scheduled(_event,env) {
      configured(env);
      const contact = runtime(env);
      const status = await contact.service.processPending();
      if (status === 'retry') throw new Error('youtube_sync_failed');
      if (status === 'processed') { try { await continueReady(contact,env); } catch { logger.error('{"event":"youtube_queue_publish_failed"}'); } }
    },
    async queue(batch,env) {
      try {
        configured(env);
        if (!hasQueue(env)) throw new CatalogError('youtube_queue_not_configured');
        const contact = runtime(env);
        const status = await contact.service.processPending();
        if (status === 'busy' || status === 'retry') { batch.retryAll({ delaySeconds: 30 }); return; }
        if (!['idle','processed'].includes(status)) throw new CatalogError('youtube_sync_failed');
        if (status === 'processed') await continueReady(contact,env);
        batch.ackAll();
      } catch { logger.error('{"event":"youtube_queue_failed"}');batch.retryAll({ delaySeconds: 30 }); }
    },
  };
}
export default createYouTubeWorker();

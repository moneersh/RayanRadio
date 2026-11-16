import express from 'express';
import { isIP } from 'node:net';
import { ContactError } from './store.mjs';

export function createContactRouter({ service, origins, trustProxy = false, clientIpHeader = 'x-forwarded-for', logger = console }) {
  const router = express.Router();
  const allowed = new Set(origins);
  const ip = req => {
    const socketIp = req.socket.remoteAddress || 'unknown';
    if (!trustProxy) return socketIp;
    const forwarded = req.headers[clientIpHeader];
    if (typeof forwarded !== 'string') return socketIp;
    // Trust only a header rewritten by the configured, private edge proxy.
    // With X-Forwarded-For, use its last hop rather than a caller's prefix.
    const candidate = (clientIpHeader === 'x-forwarded-for' ? forwarded.split(',').at(-1) : forwarded)?.trim();
    return candidate && isIP(candidate) ? candidate : socketIp;
  };
  router.use((_req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    next();
  });
  router.use((req, res, next) => {
    if (req.headers.origin && !allowed.has(req.headers.origin)) return res.status(403).json({ error: 'origin_not_allowed' });
    if (req.headers.origin) {
      res.set('Access-Control-Allow-Origin', req.headers.origin);
      res.vary('Origin');
    }
    if (req.method === 'OPTIONS') {
      const method = req.path === '/' ? 'POST' : req.path === '/challenge' ? 'GET' : null;
      const headers = String(req.headers['access-control-request-headers'] || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
      if (!req.headers.origin || !method || req.headers['access-control-request-method'] !== method || headers.some(value => !['content-type', 'accept'].includes(value))) {
        return res.status(403).json({ error: 'preflight_not_allowed' });
      }
      return res.status(204).set({
        'Access-Control-Allow-Methods': method,
        'Access-Control-Allow-Headers': 'Content-Type, Accept',
        'Access-Control-Max-Age': '600',
      }).end();
    }
    if (req.method === 'POST' && (!req.headers.origin || !req.is('application/json'))) return res.status(415).json({ error: 'json_origin_required' });
    next();
  });
  router.get('/challenge', (req, res, next) => {
    try { res.json(service.challenge(ip(req))); } catch (error) { next(error); }
  });
  router.post('/', express.json({ limit: '24kb', strict: true }), (req, res, next) => {
    try {
      const result = service.accept(req.body, ip(req));
      res.status(result.duplicate ? 200 : 202).json({ success: true, reference: result.reference });
      void service.processPending();
    } catch (error) { next(error); }
  });
  router.use((req, res) => res.status(405).set('Allow', req.path === '/challenge' ? 'GET' : 'POST').json({ error: 'method_not_allowed' }));
  router.use((error, _req, res, _next) => {
    const status = error instanceof ContactError ? error.status : error.type === 'entity.too.large' ? 413 : error.type === 'entity.parse.failed' ? 400 : ['charset.unsupported', 'encoding.unsupported'].includes(error.type) ? 415 : 503;
    if (status === 429) res.set('Retry-After', '3600');
    if (status === 503) logger.error(JSON.stringify({ event: 'contact_intake_failed' }));
    res.status(status).json({ error: error instanceof ContactError ? error.code : status === 400 ? 'invalid_json' : status === 413 ? 'request_too_large' : 'service_unavailable' });
  });
  return router;
}

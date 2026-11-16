import express from 'express';
import { ContactError } from './store.mjs';

export function createContactRouter({ service, origins, trustProxy = false, logger = console }) {
  const router = express.Router();
  const allowed = new Set(origins);
  const ip = req => trustProxy
    ? (req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown')
    : (req.socket.remoteAddress || 'unknown');
  router.use((_req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    next();
  });
  router.use((req, res, next) => {
    if (req.headers.origin && !allowed.has(req.headers.origin)) return res.status(403).json({ error: 'origin_not_allowed' });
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

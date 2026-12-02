import { CmsError } from './errors.mjs';

const emptyStatus = {
  configured: false, sendEnabled: false, pageId: '160133870515753', graphVersion: 'v27.0', dailySendLimit: null, stats: null,
  limitations: ['The custom Messenger service is awaiting deployment and a separate Meta messaging connection.'],
};

/** Browser requests pass through the existing CMS identity and CSRF checks. */
export function createMessengerAdminProxy({ timeoutMs = 15000 } = {}) {
  return async (env, request, { actor } = {}) => {
    const url = new URL(request.url);
    const path = url.pathname.slice('/api/admin/messenger'.length);
    if (!env.MESSENGER_SERVICE?.fetch || typeof env.MESSENGER_ADMIN_SECRET !== 'string' || env.MESSENGER_ADMIN_SECRET.length < 32) {
      if (request.method === 'GET' && path === '/status' && !url.search) return emptyStatus;
      throw new CmsError('messenger_not_configured', 503);
    }
    const headers = new Headers({ Authorization: `Bearer ${env.MESSENGER_ADMIN_SECRET}`, Accept: 'application/json' });
    if (actor) headers.set('X-Messenger-Actor', actor);
    if (request.headers.has('Content-Type')) headers.set('Content-Type', request.headers.get('Content-Type'));
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await env.MESSENGER_SERVICE.fetch(new Request(`https://messenger.internal/internal/admin${path}${url.search}`, {
        method: request.method, headers, body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
        signal: controller.signal, redirect: 'manual', duplex: 'half',
      }));
      if (!response.headers.get('Content-Type')?.includes('application/json')) throw new CmsError('messenger_unavailable');
      let data;
      try { data = await response.json(); } catch { throw new CmsError('messenger_unavailable'); }
      if (!response.ok) {
        const safe = /^messenger_[a-z0-9_]+$/.test(data?.error || '') ? data.error : 'messenger_unavailable';
        throw new CmsError(safe, response.status >= 400 && response.status <= 599 ? response.status : 503);
      }
      return data;
    } catch (error) { if (error instanceof CmsError) throw error; throw new CmsError('messenger_unavailable'); }
    finally { clearTimeout(timeout); }
  };
}

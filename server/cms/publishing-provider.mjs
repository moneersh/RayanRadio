import { CmsError } from './errors.mjs';

const PAGE_ID = '160133870515753';
const INSTAGRAM_ID = '17841471030277687';
const GRAPH_VERSION = 'v27.0';
const REQUEST_MS = 5000;
const MAX_RESPONSE_BYTES = 65536;
const MAX_CONTAINER_ATTEMPTS = 8;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const numericId = value => typeof value === 'string' && /^[1-9]\d{0,29}$/.test(value);
const failure = (code, status = 502) => new CmsError(`publishing_${code}`, status);
const uncertain = () => Object.assign(failure('delivery_uncertain'), { ambiguous: true });

function credential(value) {
  return typeof value === 'string' && value.length >= 8 && value.length <= 8192 && /^[\x21-\x7e]+$/.test(value);
}

function configuration(env, channel) {
  const common = object(env) && env.META_PAGE_ID === PAGE_ID && env.META_GRAPH_VERSION === GRAPH_VERSION;
  if (channel === 'facebook' && common && env.META_PUBLISHING_APPROVED === 'true'
    && credential(env.META_PUBLISHING_PAGE_ACCESS_TOKEN)) return { token: env.META_PUBLISHING_PAGE_ACCESS_TOKEN };
  if (channel === 'instagram' && common && env.INSTAGRAM_ACCOUNT_ID === INSTAGRAM_ID
    && env.INSTAGRAM_PUBLISHING_APPROVED === 'true' && credential(env.INSTAGRAM_PUBLISHING_ACCESS_TOKEN)) {
    return { token: env.INSTAGRAM_PUBLISHING_ACCESS_TOKEN };
  }
  throw failure('channel_not_configured', 503);
}

function imageUrl(value, channel) {
  if (!value && channel !== 'instagram') return '';
  if (typeof value !== 'string' || value.length > 300) throw failure('image_invalid', 400);
  try {
    const url = new URL(value);
    const extension = channel === 'instagram' ? '(?:jpg|jpeg)' : '(?:jpg|jpeg|png|webp)';
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash
      || !['rayanfm.net', 'www.rayanfm.net', 'admin.rayanfm.net'].includes(url.hostname)
      || !new RegExp(`^/media/[A-Za-z0-9_-]{1,100}\\.${extension}$`).test(url.pathname)) throw failure('image_invalid', 400);
    return url.href;
  } catch { throw failure('image_invalid', 400); }
}

function websiteUrl(post) {
  if (!object(post) || typeof post.slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post.slug) || post.slug.length > 100) {
    throw failure('slug_invalid', 400);
  }
  return `https://rayanfm.net/news/${post.slug}/`;
}

function caption(post, channel) {
  const explicit = channel === 'facebook' ? post.facebookCaption : post.instagramCaption;
  const value = typeof explicit === 'string' && explicit.trim() ? explicit.trim()
    : [post.title, post.summary || post.body].filter(Boolean).join('\n\n');
  if (typeof value !== 'string' || !value.trim() || value.length > (channel === 'facebook' ? 5000 : 2200)
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) throw failure('caption_invalid', 400);
  return value;
}

function rejection(data, status, writing) {
  // Only explicit, documented rejection categories are safe to retry manually.
  // A transport failure, 5xx, malformed body or unknown write outcome must not be replayed.
  if (writing && status >= 500) return uncertain();
  const code = object(data?.error) && Number.isSafeInteger(data.error.code) ? data.error.code : null;
  if ([190, 102].includes(code)) return failure('reconnect_required', 403);
  if ([4, 17, 32, 341, 613, 80001, 80002].includes(code)) return failure('rate_limited', 429);
  if (code === 10 || code >= 200 && code <= 299) return failure('permission_denied', 403);
  if ([100, 2500].includes(code)) return failure('content_rejected', 400);
  return writing ? uncertain() : failure('provider_unavailable');
}

async function jsonBody(response) {
  if (!response.body || response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new Error('invalid_response');
  const length = response.headers.get('Content-Length');
  if (length && (!/^\d+$/.test(length) || Number(length) > MAX_RESPONSE_BYTES)) {
    void response.body.cancel().catch(() => {});
    throw new Error('invalid_response');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0, value = '';
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        void reader.cancel().catch(() => {});
        throw new Error('invalid_response');
      }
      value += decoder.decode(next.value, { stream: true });
    }
    const data = JSON.parse(value + decoder.decode());
    if (!object(data)) throw new Error('invalid_response');
    return data;
  } finally { reader.releaseLock(); }
}

function instagramUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port
      || !['instagram.com', 'www.instagram.com'].includes(url.hostname)
      || !/^\/(?:p|reel)\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) return null;
    return url.origin + url.pathname;
  } catch { return null; }
}

/** Publishing has separate credentials and opt-in flags; analytics access grants no publishing rights. */
export function createPublishingProvider({ fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  async function request(config, path, parameters = {}, writing = false) {
    const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`);
    if (!writing) url.search = new URLSearchParams(parameters).toString();
    const controller = new AbortController();
    let timer;
    try {
      const operation = (async () => {
        const response = await fetchImpl(url, {
          method: writing ? 'POST' : 'GET',
          headers: {
            Authorization: `Bearer ${config.token}`, Accept: 'application/json',
            ...(writing ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
          },
          ...(writing ? { body: new URLSearchParams(parameters).toString() } : {}),
          credentials: 'omit', redirect: 'manual', signal: controller.signal,
        });
        if (response.status >= 300 && response.status < 400) {
          void response.body?.cancel().catch(() => {});
          throw writing ? uncertain() : failure('provider_unavailable');
        }
        const data = await jsonBody(response);
        if (!response.ok || object(data.error)) throw rejection(data, response.status, writing);
        return data;
      })();
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(writing ? uncertain() : failure('provider_unavailable')); }, REQUEST_MS);
      });
      return await Promise.race([operation, deadline]);
    } catch (error) {
      if (error instanceof CmsError) throw error;
      throw writing ? uncertain() : failure('provider_unavailable');
    } finally { clearTimeout(timer); }
  }

  async function facebook(config, post, delivery) {
    const media = imageUrl(post.imageUrl, 'facebook');
    const message = caption(post, 'facebook');
    const identity = await request(config, 'me', { fields: 'id,name' });
    if (identity.id !== PAGE_ID) throw failure('page_mismatch', 403);
    const parameters = media ? { url: media, caption: message, published: 'true' } : {
      message, ...(post.channels?.includes('website') ? { link: websiteUrl(post) } : {}), published: 'true',
    };
    const result = await request(config, `${PAGE_ID}/${media ? 'photos' : 'feed'}`, parameters, true);
    const externalId = result.post_id || result.id;
    if (!(numericId(externalId) || typeof externalId === 'string' && new RegExp(`^${PAGE_ID}_[1-9]\\d{0,29}$`).test(externalId))) throw uncertain();
    return { status: 'published', externalId, publicUrl: `https://www.facebook.com/${externalId}`, containerId: delivery.containerId || null };
  }

  async function instagram(config, post, delivery) {
    const media = imageUrl(post.imageUrl, 'instagram');
    const message = caption(post, 'instagram');
    const page = await request(config, PAGE_ID, { fields: 'instagram_business_account' });
    if (page.id !== PAGE_ID || page.instagram_business_account?.id !== INSTAGRAM_ID) throw failure('instagram_account_mismatch', 403);
    const account = await request(config, INSTAGRAM_ID, { fields: 'id,username' });
    if (account.id !== INSTAGRAM_ID) throw failure('instagram_account_mismatch', 403);
    if (!delivery.containerId) {
      const container = await request(config, `${INSTAGRAM_ID}/media`, { image_url: media, caption: message }, true);
      if (!numericId(container.id)) throw uncertain();
      // The caller persists this ID before a later invocation can publish it.
      return { status: 'waiting', containerId: container.id, delaySeconds: 60 };
    }
    if (!numericId(delivery.containerId)) throw failure('container_invalid', 400);
    const container = await request(config, delivery.containerId, { fields: 'status_code' });
    if (container.id !== delivery.containerId) throw failure('container_invalid', 502);
    if (container.status_code === 'IN_PROGRESS') {
      if (!Number.isSafeInteger(delivery.attempts) || delivery.attempts >= MAX_CONTAINER_ATTEMPTS) throw failure('container_not_ready', 409);
      return { status: 'waiting', containerId: delivery.containerId, delaySeconds: 60 };
    }
    if (['ERROR', 'EXPIRED'].includes(container.status_code)) throw failure('container_rejected', 400);
    if (container.status_code === 'PUBLISHED') throw uncertain();
    if (container.status_code !== 'FINISHED') throw failure('container_invalid', 502);
    const published = await request(config, `${INSTAGRAM_ID}/media_publish`, { creation_id: delivery.containerId }, true);
    if (!numericId(published.id)) throw uncertain();
    let publicUrl = null;
    try {
      const mediaData = await request(config, published.id, { fields: 'id,permalink' });
      if (mediaData.id === published.id) publicUrl = instagramUrl(mediaData.permalink);
    } catch { /* A confirmed media ID must never be retried because its permalink read failed. */ }
    return { status: 'published', externalId: published.id, publicUrl, containerId: delivery.containerId };
  }

  function status(env = {}) {
    const configured = channel => { try { configuration(env, channel); return true; } catch { return false; } };
    return {
      enabled: env.CMS_PUBLISHING_ENABLED === 'true',
      channels: { website: { configured: true }, facebook: { configured: configured('facebook') }, instagram: { configured: configured('instagram') } },
    };
  }

  return {
    status,
    async deliver(env, post, delivery) {
      if (!object(env) || env.CMS_PUBLISHING_ENABLED !== 'true') throw failure('disabled', 503);
      if (!object(delivery) || !['website', 'facebook', 'instagram'].includes(delivery.channel)) throw failure('channel_invalid', 400);
      if (delivery.channel === 'website') return { status: 'published', externalId: post.id, publicUrl: websiteUrl(post), containerId: null };
      const config = configuration(env, delivery.channel);
      // Access checks and writes stay in the same invocation; no cached authorization evidence.
      const startedAt = now();
      if (!Number.isFinite(startedAt)) throw failure('provider_unavailable');
      return delivery.channel === 'facebook' ? facebook(config, post, delivery) : instagram(config, post, delivery);
    },
  };
}

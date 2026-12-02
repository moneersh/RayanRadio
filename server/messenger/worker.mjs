import { MessengerStore } from './store.mjs';
import { createMessengerDelivery } from './delivery.mjs';
import { createMessengerConnectionCheck } from './connection.mjs';
import { createConversation } from './conversation.mjs';
import { configurationStatus, PAGE_ID, rules } from './config.mjs';
import { MessengerError } from './errors.mjs';
import { equalSecret, verifyChallenge, verifySignature, readLimitedBody, parseJson, normalizeEvents } from './webhook.mjs';

const idPattern = /^[A-Za-z0-9_-]{1,100}$/;
const webhookRejectionStatuses = Object.freeze({
  messenger_invalid_query: 400,
  messenger_not_configured: 503,
  messenger_json_required: 415,
  messenger_content_encoding_not_supported: 415,
  messenger_request_too_large: 413,
  messenger_body_required: 400,
  messenger_signature_invalid: 403,
  messenger_invalid_json: 400,
  messenger_invalid_webhook: 400,
  messenger_page_mismatch: 403,
  messenger_too_many_events: 413,
});
function classifyPageEnvelope(body) {
  const ids = Array.isArray(body?.entry) && body.entry.length && body.entry.length <= 100 ? body.entry.map(entry => ['string', 'number'].includes(typeof entry?.id) ? String(entry.id) : '') : null;
  if (!ids || ids.some(id => !/^(?:0|[1-9]\d{0,29})$/.test(id))) return 'invalid';
  if (ids.every(id => id === '0')) return 'fixture_zero';
  if (ids.every(id => id === PAGE_ID)) return 'intended_page';
  return 'other_page';
}
const limitationText = [
  'Ordinary replies and approved campaigns use a qualifying interaction within 24 hours.',
  'Topic selection is separate from paid Meta marketing permission. Paid sends are not implemented.',
  'The new app needs its own Page access and routing; the existing analytics token is not used.',
];
function object(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value); }
function only(input, keys) { if (!object(input) || Object.keys(input).some(key => !keys.includes(key))) throw new MessengerError('invalid_input', 400); }
function revision(input) { if (!Number.isSafeInteger(input) || input < 1) throw new MessengerError('revision_required', 400); return input; }

async function jsonBody(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new MessengerError('json_required', 415);
  return parseJson(await readLimitedBody(request, 16 * 1024));
}

export function createMessengerWorker({
  storeFactory = env => new MessengerStore(env.MESSENGER_DB, { pageId: PAGE_ID, erasureSecret: env.MESSENGER_ADMIN_SECRET }),
  conversationFactory = store => createConversation({ store }),
  deliveryFactory = store => createMessengerDelivery({ store }), now = Date.now, logger = console,
  connectionCheck = createMessengerConnectionCheck(),
} = {}) {
  async function wake(env, messages) {
    if (!messages.length || !env.MESSENGER_QUEUE?.send) return;
    try {
      if (env.MESSENGER_QUEUE.sendBatch) await env.MESSENGER_QUEUE.sendBatch(messages.map(body => ({ body, contentType: 'json' })));
      else for (const body of messages) await env.MESSENGER_QUEUE.send(body);
    } catch { logger.error(JSON.stringify({ event: 'messenger_queue_wakeup_deferred' })); }
    // D1 is authoritative. A failed wake-up is recovered by the next cron.
  }
  async function recover(env) {
    if (!env.MESSENGER_DB) return;
    const store = storeFactory(env);
    await store.recoverStaleLeases();
    if (env.MESSENGER_SEND_ENABLED === 'true') await store.prepareDueCampaigns({ limit: 1, audienceLimit: 20 });
    const inbox = await store.pendingInboxIds(5);
    const outbox = env.MESSENGER_SEND_ENABLED === 'true' ? await store.pendingOutboxIds(5) : [];
    await wake(env, [...inbox.map(id => ({ type: 'inbox', id })), ...outbox.map(id => ({ type: 'outbox', id }))]);
    await store.purge();
  }
  async function admin(request, env, url, store) {
    if (typeof env.MESSENGER_ADMIN_SECRET !== 'string' || env.MESSENGER_ADMIN_SECRET.length < 32
      || !equalSecret(request.headers.get('Authorization'), `Bearer ${env.MESSENGER_ADMIN_SECRET}`)) throw new MessengerError('internal_access_denied', 403);
    const path = url.pathname.slice('/internal/admin'.length);
    if (path === '/connection') {
      if (request.method !== 'GET') throw new MessengerError('method_not_allowed', 405);
      if (url.search) throw new MessengerError('invalid_query', 400);
      return connectionCheck(env);
    }
    if (path === '/status' && request.method === 'GET') {
      if (url.search) throw new MessengerError('invalid_query', 400);
      const status = configurationStatus(env);
      const stats = await store.overview();
      if (Array.isArray(stats.topics)) stats.topics = Object.fromEntries(stats.topics.map(topic => [topic.id, topic.count]));
      return { ...status, stats, limitations: limitationText };
    }
    if (path === '/contacts' && request.method === 'GET') {
      if ([...url.searchParams.keys()].some(key => !['limit', 'cursor'].includes(key) || url.searchParams.getAll(key).length !== 1)) throw new MessengerError('invalid_query', 400);
      const limit = url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : 50;
      const offset = url.searchParams.has('cursor') ? Number(url.searchParams.get('cursor')) : 0;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000) throw new MessengerError('invalid_query', 400);
      const result = await store.listContacts({ limit, offset });
      const contacts = result.contacts || result;
      return { contacts, nextCursor: contacts.length === limit ? String(offset + limit) : null };
    }
    if (url.search) throw new MessengerError('invalid_query', 400);
    if (request.method === 'GET') {
      if (path === '/campaigns') return { campaigns: await store.listCampaigns() };
      if (path === '/templates') return { templates: await store.listTemplates() };
      if (path === '/rules') return rules();
      if (path === '/audit') return { events: (await store.listAudit()).map(event => ({ ...event, subjectId: event.subjectId ?? event.resourceId })) };
    }
    const actor = request.headers.get('X-Messenger-Actor');
    if (actor !== 'rayanfm90.2@gmail.com') throw new MessengerError('internal_actor_invalid', 403);
    if (path === '/campaigns' && request.method === 'POST') {
      const input = await jsonBody(request);
      only(input, ['name', 'topic', 'text', 'url', 'scheduledAt']);
      if (input.scheduledAt != null && input.scheduledAt !== '') {
        const scheduledAt = Date.parse(input.scheduledAt);
        if (!Number.isFinite(scheduledAt) || scheduledAt < now() - 60000 || scheduledAt > now() + 30 * 86400000) throw new MessengerError('invalid_schedule', 400);
      }
      return store.draftCampaign({ ...input, scheduledAt: input.scheduledAt || null }, actor);
    }
    const campaign = /^\/campaigns\/([A-Za-z0-9_-]{1,100})\/(preview|approve|pause|resume|cancel)$/.exec(path);
    if (campaign && request.method === 'POST') {
      const input = await jsonBody(request);
      only(input, campaign[2] === 'approve' ? ['expectedRevision'] : []);
      if (campaign[2] === 'preview') {
        const preview = await store.previewCampaign(campaign[1]);
        return { ...preview, eligibleCount: preview.eligibleCount ?? preview.eligible, excludedCount: preview.excludedCount ?? preview.excluded, windowHours: 24 };
      }
      if (campaign[2] === 'approve') return store.approveCampaign(campaign[1], { expectedRevision: revision(input.expectedRevision) }, actor);
      return store.updateCampaignStatus(campaign[1], campaign[2], actor);
    }
    const template = /^\/templates\/([A-Za-z0-9_-]{1,100})$/.exec(path);
    if (template && request.method === 'PUT') {
      const input = await jsonBody(request);
      only(input, ['text', 'expectedRevision']);
      if (typeof input.text !== 'string' || !input.text.trim() || input.text.length > 1800 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(input.text)) throw new MessengerError('invalid_template', 400);
      return store.updateTemplate(template[1], { text: input.text, expectedRevision: revision(input.expectedRevision) }, actor);
    }
    const contactId = path.startsWith('/contacts/') ? path.slice('/contacts/'.length) : '';
    if (contactId && idPattern.test(contactId) && request.method === 'DELETE') return store.deleteContact(contactId, actor);
    throw new MessengerError('not_found', 404);
  }
  return {
    async fetch(request, env, context) {
      const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };
      const respond = (data, status = 200) => new Response(JSON.stringify(data), { status, headers });
      let webhookPost = false;
      let pageEnvelope;
      try {
        const url = new URL(request.url);
        webhookPost = url.pathname === '/webhooks/messenger' && request.method === 'POST';
        if (url.pathname === '/health' && request.method === 'GET' && !url.search) {
          const { sendEnabled, readiness } = configurationStatus(env);
          return respond({ ok: true, service: 'rayan-fm-messenger', sendEnabled, readiness });
        }
        if (url.pathname === '/webhooks/messenger') {
          if (request.method === 'GET') return new Response(verifyChallenge(env, url), { headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } });
          if (request.method !== 'POST') throw new MessengerError('method_not_allowed', 405);
          if (url.search) throw new MessengerError('invalid_query', 400);
          if (env.MESSENGER_PAGE_ID !== PAGE_ID || !env.MESSENGER_DB) throw new MessengerError('not_configured');
          if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new MessengerError('json_required', 415);
          const bytes = await readLimitedBody(request);
          await verifySignature(bytes, request.headers.get('X-Hub-Signature-256'), env.MESSENGER_APP_SECRET);
          const payload = parseJson(bytes);
          pageEnvelope = classifyPageEnvelope(payload);
          const events = await normalizeEvents(payload, { now: now() });
          if (events.length) {
            const result = await storeFactory(env).createInboxEvents(events);
            const task = wake(env, result.createdIds.map(id => ({ type: 'inbox', id })));
            if (context?.waitUntil) context.waitUntil(task); else await task;
          }
          return respond({ received: true });
        }
        if (url.pathname.startsWith('/internal/admin/')) {
          // Authenticate before constructing/reading the database.
          if (typeof env.MESSENGER_ADMIN_SECRET !== 'string' || env.MESSENGER_ADMIN_SECRET.length < 32
            || !equalSecret(request.headers.get('Authorization'), `Bearer ${env.MESSENGER_ADMIN_SECRET}`)) throw new MessengerError('internal_access_denied', 403);
          if (!env.MESSENGER_DB) throw new MessengerError('storage_not_configured');
          return respond(await admin(request, env, url, storeFactory(env)));
        }
        throw new MessengerError('not_found', 404);
      } catch (error) {
        if (webhookPost && error instanceof MessengerError && webhookRejectionStatuses[error.code] === error.status) {
          logger.error(JSON.stringify({ event: 'messenger_webhook_rejected', code: error.code, status: error.status, ...(pageEnvelope ? { pageEnvelope } : {}) }));
        }
        if (/^messenger_[a-z0-9_]+$/.test(error?.code || '') && Number.isInteger(error.status) && error.status >= 400 && error.status <= 599) return respond({ error: error.code }, error.status);
        logger.error(JSON.stringify({ event: 'messenger_request_failed' }));
        return respond({ error: 'messenger_unavailable' }, 503);
      }
    },
    async queue(batch, env) {
      if (!env.MESSENGER_DB) throw new MessengerError('storage_not_configured');
      const store = storeFactory(env);
      for (const queued of batch.messages) {
        const value = queued.body;
        if (!object(value) || !['inbox', 'outbox'].includes(value.type) || typeof value.id !== 'string' || !idPattern.test(value.id) || Object.keys(value).some(key => !['id', 'type'].includes(key))) { queued.ack(); continue; }
        try {
          if (value.type === 'inbox') {
            const event = await store.claimInboxEvent(value.id);
            if (event) {
              const outbox = await conversationFactory(store).process(event);
              await store.completeInboxEvent(value.id);
              if (outbox?.id && env.MESSENGER_SEND_ENABLED === 'true') await wake(env, [{ type: 'outbox', id: outbox.id }]);
            }
          } else await deliveryFactory(store).deliverOutbox(value.id, env);
          queued.ack();
        } catch {
          logger.error(JSON.stringify({ event: 'messenger_job_deferred' }));
          queued.retry({ delaySeconds: 30 });
        }
      }
    },
    async scheduled(_controller, env, context) {
      const task = recover(env).catch(() => { logger.error(JSON.stringify({ event: 'messenger_recovery_deferred' })); });
      if (context?.waitUntil) context.waitUntil(task); else await task;
    },
  };
}

export default createMessengerWorker();

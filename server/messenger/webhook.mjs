import { MessengerError } from './errors.mjs';
import { PAGE_ID, SUBSCRIBE_KEYWORDS, UNSUBSCRIBE_KEYWORDS, TOPICS } from './config.mjs';

const encoder = new TextEncoder();
export function equalSecret(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  let difference = left.length ^ right.length;
  for (let index = 0; index < Math.max(left.length, right.length); index++) difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  return difference === 0;
}

export function normalizeKeyword(value) {
  return typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase() : '';
}

export function verifyChallenge(env, url) {
  if (env.MESSENGER_PAGE_ID !== PAGE_ID || typeof env.MESSENGER_VERIFY_TOKEN !== 'string' || env.MESSENGER_VERIFY_TOKEN.length < 16) throw new MessengerError('not_configured');
  const query = url.searchParams;
  if (query.get('hub.mode') !== 'subscribe' || !equalSecret(query.get('hub.verify_token'), env.MESSENGER_VERIFY_TOKEN)
    || query.getAll('hub.mode').length !== 1 || query.getAll('hub.verify_token').length !== 1
    || query.getAll('hub.challenge').length !== 1 || !/^\d{1,200}$/.test(query.get('hub.challenge') || '')) throw new MessengerError('webhook_verification_failed', 403);
  return query.get('hub.challenge');
}

export async function readLimitedBody(request, limit = 256 * 1024) {
  if (request.headers.has('Content-Encoding')) throw new MessengerError('content_encoding_not_supported', 415);
  const declared = request.headers.get('Content-Length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > limit)) throw new MessengerError('request_too_large', 413);
  if (!request.body) throw new MessengerError('body_required', 400);
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); throw new MessengerError('request_too_large', 413); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

export function parseJson(bytes) {
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new MessengerError('invalid_json', 400); }
}

export async function verifySignature(bytes, signature, secret) {
  if (typeof secret !== 'string' || secret.length < 16) throw new MessengerError('not_configured');
  if (!/^sha256=[a-f0-9]{64}$/i.test(signature || '')) throw new MessengerError('signature_invalid', 403);
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const expected = Uint8Array.from(signature.slice(7).match(/../g), part => Number.parseInt(part, 16));
  if (!await crypto.subtle.verify('HMAC', key, expected, bytes)) throw new MessengerError('signature_invalid', 403);
}

async function eventId(pageId, psid, kind, timestamp, providerId, value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify([pageId, psid, kind, providerId || timestamp, providerId ? '' : value])));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Only user messages/postbacks open the MVP's conservative 24-hour window. */
export async function normalizeEvents(body, { now = Date.now(), pageId = PAGE_ID } = {}) {
  if (!body || body.object !== 'page' || !Array.isArray(body.entry) || body.entry.length > 100) throw new MessengerError('invalid_webhook', 400);
  const result = [];
  for (const entry of body.entry) {
    if (String(entry.id) !== pageId) throw new MessengerError('page_mismatch', 403);
    if (!Array.isArray(entry.messaging)) continue; // Feed/standby events do not establish Messenger consent.
    if (result.length + entry.messaging.length > 100) throw new MessengerError('too_many_events', 413);
    for (const item of entry.messaging) {
      if (item.message?.is_echo || item.delivery || item.read || item.message?.app_id) continue;
      const psid = item.sender?.id;
      if (!/^[1-9]\d{0,29}$/.test(psid || '') || String(item.recipient?.id) !== pageId) continue;
      const timestamp = item.timestamp;
      if (!Number.isSafeInteger(timestamp) || timestamp <= 0 || timestamp > now + 60_000) continue;
      let kind, text = '', payload = '', providerId;
      if (item.postback && typeof item.postback.payload === 'string' && item.postback.payload.length <= 500) {
        kind = 'postback'; payload = item.postback.payload;
        providerId = typeof item.postback.mid === 'string' && item.postback.mid.length <= 300 ? item.postback.mid : undefined;
      } else if (item.message && typeof item.message.mid === 'string' && item.message.mid.length <= 300) {
        kind = 'message'; providerId = item.message.mid;
        text = typeof item.message.text === 'string' ? item.message.text.slice(0, 2000) : '';
        payload = typeof item.message.quick_reply?.payload === 'string' ? item.message.quick_reply.payload.slice(0, 500) : '';
      } else continue;
      const unsubscribe = payload === 'RAYAN:UNSUBSCRIBE:v1' || UNSUBSCRIBE_KEYWORDS.includes(normalizeKeyword(text));
      const id = await eventId(pageId, psid, kind, timestamp, providerId, payload || text);
      const recognizedText = [...SUBSCRIBE_KEYWORDS, ...UNSUBSCRIBE_KEYWORDS, ...Object.values(TOPICS).map(normalizeKeyword), 'القائمة', 'تفضيلات', 'menu'].includes(normalizeKeyword(text));
      const recognizedPayload = payload === 'GET_STARTED'
        || /^RAYAN:(?:START|MENU|UNSUBSCRIBE|PREFERENCES|WEBSITE):v1$/.test(payload)
        || /^RAYAN:(?:TOPIC|CONFIRM|REMOVE):(?:breaking_news|episodes|live|weekly):v1$/.test(payload);
      result.push({ id, pageId, psid, eventAt: Math.min(timestamp, now), kind, text: recognizedText ? text : '', payload: recognizedPayload ? payload : '', unsubscribe });
    }
  }
  return result;
}

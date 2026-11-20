import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { ContactError } from './errors.mjs';

export const CATEGORIES = ['general', 'career', 'support'];
const control = /[\u0000-\u001f\u007f]/;

export function validateSubmission(body, at = Date.now()) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ContactError(400, 'invalid_fields');
  const input = {};
  for (const [key, min, max] of [['name', 2, 120], ['email', 3, 254], ['phone', 0, 40], ['message', 10, 5000]]) {
    if (key === 'phone' && body[key] === undefined) { input[key] = ''; continue; }
    if (typeof body[key] !== 'string') throw new ContactError(400, 'invalid_fields');
    input[key] = body[key].trim();
    if (input[key].length < min || input[key].length > max || (key !== 'message' && control.test(input[key]))) throw new ContactError(400, 'invalid_fields');
  }
  input.email = input.email.toLowerCase();
  const [local, domain = ''] = input.email.split('@');
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/i.test(input.email)
    || local.length > 64 || domain.split('.').some(label => label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label))
    || input.email.includes('..') || input.email.startsWith('.') || input.email.includes('.@')
    || !CATEGORIES.includes(body.category)
    || (input.phone && !/^[+\d\s().-]{5,40}$/.test(input.phone))
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(input.message)
    || (body.website !== undefined && body.website !== '')
    || typeof body.submissionId !== 'string' || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(body.submissionId)) throw new ContactError(400, 'invalid_fields');
  if (body.birthday !== undefined) {
    const birthday = body.birthday;
    if (!birthday || typeof birthday !== 'object' || Array.isArray(birthday)
      || !Number.isInteger(birthday.day) || !Number.isInteger(birthday.month)
      || birthday.month < 1 || birthday.month > 12 || birthday.day < 1
      || (birthday.year !== undefined && (!Number.isInteger(birthday.year) || birthday.year < 1 || birthday.year > 9999))) {
      throw new ContactError(400, 'invalid_fields');
    }
    // A yearless February 29 is valid. Never invent a birth year for it.
    const year = birthday.year ?? 2000;
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const today = new Date(at);
    const birthDate = birthday.year * 10000 + birthday.month * 100 + birthday.day;
    const currentDate = today.getUTCFullYear() * 10000 + (today.getUTCMonth() + 1) * 100 + today.getUTCDate();
    if (birthday.day > days[birthday.month - 1] || (birthday.year !== undefined && birthDate > currentDate)) {
      throw new ContactError(400, 'invalid_fields');
    }
    input.birthday = { day: birthday.day, month: birthday.month, ...(birthday.year !== undefined ? { year: birthday.year } : {}) };
  }
  return { category: body.category, ...input };
}

export function createContactService({ store, google, secret, now = Date.now, logger = console }) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('CONTACT_CHALLENGE_SECRET must contain at least 32 characters');
  const hash = value => createHmac('sha256', secret).update(value).digest('hex');
  const owner = randomUUID();
  let running = null;
  let stopping = false;
  const challengeRates = new Map();

  function challenge(ip) {
    const ipHash = hash(ip);
    const at = now();
    const previous = challengeRates.get(ipHash);
    const rate = previous && previous.expires > at ? previous : { count: 0, expires: at + 3600000 };
    if (++rate.count > 30) throw new ContactError(429, 'rate_limited');
    challengeRates.set(ipHash, rate);
    for (const [key, value] of challengeRates) if (value.expires <= at) challengeRates.delete(key);
    if (challengeRates.size > 10000) throw new ContactError(429, 'rate_limited');
    const payload = Buffer.from(JSON.stringify({ at, ip: ipHash, nonce: randomBytes(24).toString('hex') })).toString('base64url');
    return { token: `${payload}.${hash(payload)}` };
  }

  function checkChallenge(token, ip) {
    if (typeof token !== 'string' || token.length > 1024) throw new ContactError(400, 'invalid_challenge');
    const [payload, signature, extra] = token.split('.');
    const expected = hash(payload || '');
    if (extra || !signature || !/^[a-f\d]{64}$/.test(signature) || !timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) throw new ContactError(400, 'invalid_challenge');
    let decoded;
    try { decoded = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { throw new ContactError(400, 'invalid_challenge'); }
    if (decoded.ip !== hash(ip) || !Number.isFinite(decoded.at) || now() - decoded.at < 2000 || now() - decoded.at > 3600000 || typeof decoded.nonce !== 'string') throw new ContactError(400, 'invalid_challenge');
    return decoded.nonce;
  }

  function accept(body, ip) {
    const input = validateSubmission(body, now());
    const payloadHash = hash(JSON.stringify(input));
    const replay = store.replay(body.submissionId, payloadHash);
    if (replay) return replay;
    const challengeNonce = checkChallenge(body.challengeToken, ip);
    return store.accept(input, { submissionId: body.submissionId, payloadHash, ipHash: hash(ip), challengeNonce });
  }

  async function work() {
    if (stopping || !store.acquireWorker(owner)) return;
    let leaseValid = true;
    const heartbeat = setInterval(() => {
      try { leaseValid = store.renewWorker(owner); } catch { leaseValid = false; }
    }, 15000);
    heartbeat.unref();
    try {
      for (const row of store.ready()) {
        const inquiry = { ...row, createdAt: new Date(row.created_at).toISOString() };
        for (const [kind, method] of [['staff', 'notifyStaff'], ['confirmation', 'confirmCustomer'], ['contact', 'ensureContact']]) {
          if (stopping || !leaseValid) return;
          const action = store.beginAction(row.reference, kind);
          if (!action) continue;
          let result;
          try {
            const existingId = kind === 'contact' ? store.contactId(inquiry.email) : null;
            // Saved IDs are hints: the contact may have been deleted or its
            // email changed since a previous inquiry. Google verifies reuse.
            result = kind === 'contact' ? await google.ensureContact(inquiry, existingId) : await google[method](inquiry);
          } catch (error) {
            const status = kind !== 'contact' && error.ambiguous ? 'review' : 'failed';
            const code = typeof error.code === 'string' && /^[a-z\d_]{1,80}$/i.test(error.code) ? error.code : 'processing_failed';
            store.finishAction(row.reference, kind, { status, error: code, delay: Math.min(86400000, 30000 * 2 ** Math.min(action.attempts - 1, 12)) });
            logger.error(JSON.stringify({ event: 'contact_action_failed', reference: row.reference, kind, status, code }));
            continue;
          }
          // If this durable update fails, leave processing intact. A restarted
          // worker places mail into review instead of sending it a second time.
          store.finishAction(row.reference, kind, { status: 'done', resultId: result?.id || result?.resourceName || null });
        }
      }
    } finally {
      clearInterval(heartbeat);
      store.releaseWorker(owner);
    }
  }

  function processPending() {
    if (!running) running = work().catch(() => logger.error(JSON.stringify({ event: 'contact_worker_failed' }))).finally(() => { running = null; });
    return running;
  }
  return { challenge, accept, processPending, async close() { stopping = true; await running; store.close(); } };
}

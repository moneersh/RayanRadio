import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { ContactError } from './errors.mjs';
import { validateSubmission } from './service.mjs';

/** Durable intake and bounded queue/cron processing for Workers with nodejs_compat. */
export function createWorkerContactService({ store, google, secret, now = Date.now, logger = console, maxActions = 1 }) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('CONTACT_CHALLENGE_SECRET must contain at least 32 characters');
  if (!Number.isInteger(maxActions) || maxActions < 1 || maxActions > 3) throw new Error('maxActions must be an integer between 1 and 3');
  const hash = value => createHmac('sha256', secret).update(value).digest('hex');

  async function challenge(ip) {
    const ipHash = hash(ip);
    // D1 owns the issuance limit across isolates and Worker restarts.
    await store.consumeChallengeRate(ipHash);
    const payload = Buffer.from(JSON.stringify({ at: now(), ip: ipHash, nonce: randomBytes(24).toString('hex') })).toString('base64url');
    return { token: `${payload}.${hash(payload)}` };
  }

  function checkChallenge(token, ip) {
    if (typeof token !== 'string' || token.length > 1024) throw new ContactError(400, 'invalid_challenge');
    const [payload, signature, extra] = token.split('.');
    const expected = hash(payload || '');
    if (extra || !signature || !/^[a-f\d]{64}$/.test(signature) || !timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) throw new ContactError(400, 'invalid_challenge');
    let decoded;
    try { decoded = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { throw new ContactError(400, 'invalid_challenge'); }
    if (!decoded || typeof decoded !== 'object' || decoded.ip !== hash(ip) || !Number.isFinite(decoded.at)
      || now() - decoded.at < 2000 || now() - decoded.at > 3600000 || typeof decoded.nonce !== 'string') throw new ContactError(400, 'invalid_challenge');
    return decoded.nonce;
  }

  async function accept(body, ip) {
    const input = validateSubmission(body, now());
    const payloadHash = hash(JSON.stringify(input));
    // Recover saved references before checking token age/use or intake limits.
    const replay = await store.replay(body.submissionId, payloadHash);
    if (replay) return replay;
    const challengeNonce = checkChallenge(body.challengeToken, ip);
    return store.accept(input, { submissionId: body.submissionId, payloadHash, ipHash: hash(ip), challengeNonce });
  }

  async function processPending() {
    // Each invocation needs its own owner: queue and cron invocations can run
    // inside the same isolate as well as in entirely different isolates.
    const owner = randomUUID();
    let acquired = false;
    try {
      acquired = await store.acquireWorker(owner);
      if (!acquired) return 'busy';
      const [row] = await store.ready();
      if (!row) return 'idle';
      const inquiry = { ...row, createdAt: new Date(row.created_at).toISOString() };
      let finished = 0;
      for (const [kind, method] of [['staff', 'notifyStaff'], ['confirmation', 'confirmCustomer'], ['contact', 'ensureContact']]) {
        if (!await store.renewWorker(owner)) return 'retry';
        const action = await store.beginAction(row.reference, kind, owner);
        if (!action) continue;
        let outcome;
        try {
          const existingId = kind === 'contact' ? await store.contactId(inquiry.email) : null;
          // A durable ID can outlive the actual Google contact. Verification
          // must succeed before this inquiry's contact action is complete.
          const result = kind === 'contact' ? await google.ensureContact(inquiry, existingId) : await google[method](inquiry);
          outcome = { status: 'done', resultId: result?.id || result?.resourceName || null };
        } catch (error) {
          const status = kind !== 'contact' && error?.ambiguous === true ? 'review' : 'failed';
          const code = typeof error?.code === 'string' && /^[a-z\d_]{1,80}$/i.test(error.code) ? error.code : 'processing_failed';
          outcome = { status, error: code, delay: Math.min(86400000, 30000 * 2 ** Math.min(action.attempts - 1, 12)) };
        }
        // Google calls are externally bounded to fit inside the global lease.
        // Recheck ownership after the await and fence the durable write too.
        if (!await store.renewWorker(owner)) return 'retry';
        if (!await store.finishAction(row.reference, kind, outcome, owner)) return 'retry';
        if (outcome.status !== 'done') logger.error(JSON.stringify({ event: 'contact_action_failed', reference: row.reference, kind, status: outcome.status, code: outcome.error }));
        if (++finished >= maxActions) return 'processed';
      }
      // A confirmation quota may have deferred the selected row. Allow the
      // dispatcher to check for other ready work without spinning on that row.
      return 'processed';
    } catch {
      // If a durable update failed after sending mail, retain processing state
      // for interrupted-send reconciliation instead of automatically resending.
      logger.error(JSON.stringify({ event: 'contact_worker_failed' }));
      return 'retry';
    } finally {
      if (acquired) {
        try { await store.releaseWorker(owner); }
        catch { logger.error(JSON.stringify({ event: 'contact_worker_release_failed' })); }
      }
    }
  }

  return { challenge, accept, processPending };
}

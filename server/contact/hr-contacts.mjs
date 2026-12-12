import { createGoogleClient } from './google.mjs';
import { deliveryErrorCode, providerDeliveryCode } from '../../shared/hr-delivery.mjs';

const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff' };
const result = (status, code = null) => Response.json(status === 200 ? { success: true } : { error: 'hr_contacts_unavailable' }, {
  status, headers: { ...headers, ...(status === 503 ? { 'Retry-After': '60' } : {}), ...(code ? { 'X-HR-Error-Code': deliveryErrorCode(code) } : {}) },
});
const digest = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))).map(byte => byte.toString(16).padStart(2, '0')).join('');
const name = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 120 && !/[\u0000-\u001f\u007f]/.test(value);
const resource = value => typeof value === 'string' && /^people\/[A-Za-z0-9_-]+$/.test(value);

async function contactInput(request) {
  if (request.method !== 'POST' || new URL(request.url).pathname !== '/' || new URL(request.url).search
    || request.headers.get('Content-Type')?.split(';')[0] !== 'application/json' || request.headers.has('Content-Encoding')) throw Error('invalid_input');
  const reader = request.body?.getReader();
  if (!reader) throw Error('invalid_input');
  let size = 0, raw = '';
  const decoder = new TextDecoder('utf-8', { fatal: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8192) throw Error('invalid_input');
      raw += decoder.decode(value, { stream: true });
    }
  } finally { void reader.cancel().catch(() => {}); }
  const input = JSON.parse(raw + decoder.decode());
  if (!input || Array.isArray(input) || Object.keys(input).some(key => !['sync_id', 'first_name', 'last_name', 'email', 'phone'].includes(key))
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.sync_id || '') || !name(input.first_name) || !name(input.last_name)
    || typeof input.email !== 'string' || input.email.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(input.email)
    || typeof input.phone !== 'string' || input.phone.length > 80 || /[\u0000-\u001f\u007f]/.test(input.phone)) throw Error('invalid_input');
  return input;
}

/** Private account-owned binding only; the public contact API never routes here. */
export function createHrContactsHandler({ now = Date.now, timeoutMs = 12000,
  googleFactory = (env, signal) => createGoogleClient({ env, timeoutMs: 5000, fetchImpl: (url, init) => fetch(url, {
    ...init, redirect: 'manual', signal: AbortSignal.any([init.signal, signal].filter(Boolean)),
  }) }),
} = {}) {
  return async (request, env) => {
    let input;
    try { input = await contactInput(request); } catch { return result(400); }
    if (!env.CONTACT_DB || !/^[A-Za-z0-9_-]{1,100}$/.test(env.HR_APPLICANT_GROUP_ID || '')) return result(503, 'hr_contacts_unavailable');
    const query = (sql, ...args) => env.CONTACT_DB.prepare(sql).bind(...args);
    const stamp = now(), token = crypto.randomUUID(), group = `contactGroups/${env.HR_APPLICANT_GROUP_ID}`;
    let ownerHeld = false, ownerResolved = false, stage = 'group', timer;
    const controller = new AbortController();
    let emailHash;
    try {
      const canonical = JSON.stringify(Object.fromEntries(Object.keys(input).sort().map(key => [key, input[key]])));
      const fingerprint = await digest(canonical);
      emailHash = await digest(input.email.toLowerCase());
      await query("INSERT OR IGNORE INTO hr_contact_receipts(id,fingerprint,status,created_at,updated_at) VALUES(?,?,'pending',?,?)", input.sync_id, fingerprint, stamp, stamp).run();
      let receipt = await query('SELECT * FROM hr_contact_receipts WHERE id=?', input.sync_id).first();
      if (!receipt || receipt.fingerprint !== fingerprint) return result(409, 'hr_contact_conflict');
      if (receipt.status === 'synced') return result(200);
      if (receipt.status === 'ambiguous') return result(409, 'hr_contacts_ambiguous');
      if (receipt.status === 'syncing' && receipt.lease_until < stamp) {
        await query("UPDATE hr_contact_receipts SET status=CASE WHEN resource_name IS NULL THEN 'ambiguous' ELSE 'pending' END,last_error=CASE WHEN resource_name IS NULL THEN 'hr_contacts_ambiguous' ELSE 'hr_contacts_unavailable' END,lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND status='syncing' AND lease_until<?", stamp, input.sync_id, stamp).run();
        receipt = await query('SELECT * FROM hr_contact_receipts WHERE id=?', input.sync_id).first();
      }
      if (receipt.status === 'ambiguous') return result(409, 'hr_contacts_ambiguous');
      if (receipt.status !== 'pending' || receipt.next_attempt_at > stamp) return result(503, 'hr_contacts_busy');
      const claimed = await query("UPDATE hr_contact_receipts SET status='syncing',lease_token=?,lease_until=?,attempts=attempts+1,updated_at=? WHERE id=? AND status='pending' AND next_attempt_at<=? RETURNING id", token, stamp + 20000, stamp, input.sync_id, stamp).first();
      if (!claimed) return result(503, 'hr_contacts_busy');
      const google = googleFactory(env, controller.signal);
      const active = () => { if (controller.signal.aborted) throw Object.assign(Error('timeout'), { code: 'google_operation_timeout', ambiguous: !ownerResolved && ['resolve', 'persist_owner'].includes(stage) }); };
      try {
        await Promise.race([(async () => {
          // Validate the exact owner-confirmed label before any contact mutation.
          await google.validateApplicantGroup(group);
          active();
          await query("INSERT OR IGNORE INTO hr_contact_owners(email_hash,state,created_at,updated_at) VALUES(?,'ready',?,?)", emailHash, now(), now()).run();
          await query("UPDATE hr_contact_owners SET state=CASE WHEN resource_name IS NULL THEN 'ambiguous' ELSE 'ready' END,lease_token=NULL,lease_until=NULL,updated_at=? WHERE email_hash=? AND lease_token IS NOT NULL AND lease_until<?", now(), emailHash, now()).run();
          const owner = await query('SELECT * FROM hr_contact_owners WHERE email_hash=?', emailHash).first();
          if (!owner || owner.state === 'ambiguous') throw Object.assign(Error('reconcile'), { code: 'hr_contacts_ambiguous', ambiguous: true });
          const locked = await query("UPDATE hr_contact_owners SET lease_token=?,lease_until=?,updated_at=? WHERE email_hash=? AND state='ready' AND lease_token IS NULL RETURNING resource_name", token, now() + 20000, now(), emailHash).first();
          if (!locked) throw Object.assign(Error('busy'), { code: 'hr_contacts_busy' });
          ownerHeld = true;
          const known = locked.resource_name || receipt.resource_name || null;
          ownerResolved = Boolean(known);
          stage = 'resolve';
          active();
          const person = await google.resolveApplicantContact({ first_name: input.first_name, last_name: input.last_name, email: input.email, phone: input.phone }, known);
          if (!resource(person?.resourceName)) throw Object.assign(Error('invalid_contact'), { code: 'google_missing_contact_id', ambiguous: !ownerResolved });
          active();
          stage = 'persist_owner';
          const saved = await query("UPDATE hr_contact_owners SET resource_name=?,updated_at=? WHERE email_hash=? AND lease_token=? AND state='ready' RETURNING resource_name", person.resourceName, now(), emailHash, token).first();
          if (!saved) throw Object.assign(Error('lost_owner'), { code: 'hr_contacts_unavailable', ambiguous: !ownerResolved });
          ownerResolved = true;
          stage = 'persist_receipt';
          active();
          const checkpoint = await query("UPDATE hr_contact_receipts SET resource_name=?,updated_at=? WHERE id=? AND status='syncing' AND lease_token=? RETURNING id", person.resourceName, now(), input.sync_id, token).first();
          if (!checkpoint) throw Object.assign(Error('lost_receipt'), { code: 'hr_contacts_unavailable' });
          active();
          stage = 'label';
          await google.labelApplicantContact(person.resourceName, group);
          active();
          const finished = await query("UPDATE hr_contact_receipts SET status='synced',last_error=NULL,lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND status='syncing' AND lease_token=? RETURNING id", now(), input.sync_id, token).first();
          if (!finished) throw Object.assign(Error('receipt_unavailable'), { code: 'hr_contacts_unavailable' });
        })(), new Promise((_, reject) => {
          timer = setTimeout(() => { const error = Object.assign(Error('timeout'), { code: 'google_operation_timeout', ambiguous: !ownerResolved && ['resolve', 'persist_owner'].includes(stage) }); controller.abort(error); reject(error); }, timeoutMs);
        })]);
        return result(200);
      } catch (error) {
        const uncertain = !ownerResolved && (error?.ambiguous === true || stage === 'persist_owner');
        const code = uncertain || error?.code === 'hr_contacts_ambiguous' ? 'hr_contacts_ambiguous' : providerDeliveryCode(error);
        await query("UPDATE hr_contact_receipts SET status=?,last_error=?,lease_token=NULL,lease_until=NULL,next_attempt_at=?,updated_at=? WHERE id=? AND status='syncing' AND lease_token=?", code === 'hr_contacts_ambiguous' ? 'ambiguous' : 'pending', code, now() + 60000, now(), input.sync_id, token).run();
        if (ownerHeld) await query("UPDATE hr_contact_owners SET state=?,lease_token=NULL,lease_until=NULL,updated_at=? WHERE email_hash=? AND lease_token=?", code === 'hr_contacts_ambiguous' ? 'ambiguous' : 'ready', now(), emailHash, token).run();
        ownerHeld = false;
        return result(code === 'hr_contacts_ambiguous' ? 409 : 503, code);
      }
    } catch { return result(503, 'hr_contacts_unavailable'); }
    finally {
      clearTimeout(timer);
      controller.abort();
      if (ownerHeld) {
        try { await query("UPDATE hr_contact_owners SET state=CASE WHEN ?=0 AND resource_name IS NULL THEN 'ambiguous' ELSE state END,lease_token=NULL,lease_until=NULL,updated_at=? WHERE email_hash=? AND lease_token=?", Number(ownerResolved), now(), emailHash, token).run(); } catch { /* Expired leases recover conservatively. */ }
      }
    }
  };
}

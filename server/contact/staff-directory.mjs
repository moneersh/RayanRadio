import { CONTACT_SENDER, createGoogleClient } from './google.mjs';
import { createHrEmailHandler } from './hr-email.mjs';
import { providerDeliveryCode } from '../../shared/hr-delivery.mjs';
import { normalizeStaffProfile } from '../../shared/newsroom-staff.mjs';

const events = new Set(['staff_submission_received', 'staff_submission_owner']);
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const resource = value => typeof value === 'string' && /^people\/[A-Za-z0-9_-]+$/.test(value);
const groupResource = value => typeof value === 'string' && /^contactGroups\/[A-Za-z0-9_-]{1,100}$/.test(value);
const digest = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))).map(byte => byte.toString(16).padStart(2, '0')).join('');
const canonical = value => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);
const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff' };
const codes = new Set(['staff_contacts_unavailable', 'staff_contacts_busy', 'staff_contacts_ambiguous', 'staff_contact_conflict',
  'staff_email_unavailable', 'staff_email_ambiguous', 'staff_email_conflict', 'google_staff_group_mismatch', 'google_multiple_contact_matches', 'google_invalid_staff_contact']);
const codeFor = error => codes.has(error?.code) ? error.code : providerDeliveryCode(error);
const result = (status, code = null) => Response.json(status === 200 ? { success: true } : { error: 'staff_directory_unavailable' }, {
  status, headers: { ...headers, ...(status === 503 ? { 'Retry-After': '60' } : {}), ...(code ? { 'X-Staff-Error-Code': code } : {}) },
});
const operationError = (code, ambiguous = false) => Object.assign(Error(code), { code, ambiguous });

async function readInput(request) {
  const url = new URL(request.url);
  if (request.method !== 'POST' || !['/contact', '/submission-email'].includes(url.pathname) || url.search
    || request.headers.get('Content-Type')?.split(';')[0] !== 'application/json' || request.headers.has('Content-Encoding')) throw Error('invalid_request');
  const reader = request.body?.getReader();
  if (!reader) throw Error('invalid_request');
  const chunks = []; let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.byteLength; if (size > 32768) throw Error('invalid_request'); chunks.push(value);
    }
  } finally { void reader.cancel().catch(() => {}); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('invalid_request');
  const profile = normalizeStaffProfile(Object.fromEntries(['email','firstName','lastName','phone','socialLinks'].map(key => [key, input[key]])));
  if (!profile) throw Error('invalid_request');
  const kind = url.pathname === '/contact' ? 'contact' : 'email';
  const allowed = kind === 'contact' ? ['syncId','profileRevision','email','firstName','lastName','phone','socialLinks']
    : ['notificationId','kind','to','submissionId','submittedAt','email','firstName','lastName','phone','socialLinks','locale'];
  if (Object.keys(input).some(key => !allowed.includes(key))) throw Error('invalid_request');
  if (kind === 'contact') {
    if (!uuid(input.syncId) || !Number.isSafeInteger(input.profileRevision) || input.profileRevision < 1) throw Error('invalid_request');
    return { kind, input: { syncId: input.syncId, profileRevision: input.profileRevision, ...profile } };
  }
  if (!uuid(input.notificationId) || !events.has(input.kind) || typeof input.to !== 'string'
    || input.to.toLowerCase() !== (input.kind === 'staff_submission_owner' ? CONTACT_SENDER : profile.email)
    || typeof input.submissionId !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(input.submissionId)
    || typeof input.submittedAt !== 'string' || !Number.isFinite(Date.parse(input.submittedAt)) || new Date(input.submittedAt).toISOString() !== input.submittedAt
    || input.locale !== undefined && !['ar', 'en'].includes(input.locale)) throw Error('invalid_request');
  return { kind, input: { ...input, ...profile, to: input.to.toLowerCase(), locale: input.locale || 'ar' } };
}

/** Plain-text templates are generated here; callers cannot supply arbitrary mail. */
export function staffSubmissionEmail(input) {
  const ar = input.locale === 'ar', owner = input.kind === 'staff_submission_owner';
  const subject = owner ? ar ? 'بيانات موظف جديدة للمراجعة' : 'A staff profile is ready for review'
    : ar ? 'استلمنا بياناتك في الريان' : 'Rayan FM received your staff details';
  const text = owner ? [subject, `${ar ? 'الاسم' : 'Name'}: ${input.firstName} ${input.lastName}`,
    `${ar ? 'البريد الإلكتروني' : 'Email'}: ${input.email}`, `${ar ? 'الهاتف' : 'Phone'}: ${input.phone || '—'}`,
    `${ar ? 'وقت الإرسال' : 'Submitted'}: ${input.submittedAt}`,
    ...Object.entries(input.socialLinks).filter(([, value]) => value).map(([platform, value]) => `${platform}: ${value.slice(0, 600)}${value.length > 600 ? '…' : ''}`),
    ar ? 'راجع البيانات والروابط الكاملة في إدارة المستخدمين. الإرسال لا يمنح صلاحية دخول إلى المنصة.'
      : 'Review the full details and links in User management. Submission does not grant platform access.',
    'https://admin.rayanfm.net/#/newsroom/users']
    : [subject, ar ? 'شكراً لك. استلمنا بياناتك وسيقوم مالك المنصة بمراجعتها.' : 'Thank you. Your staff details were received for the platform owner to review.',
      ar ? 'هذه الرسالة تؤكد الاستلام فقط ولا تمنح دوراً أو صلاحية دخول إلى المنصة.' : 'This confirms receipt only and does not assign a role or grant platform access.',
      `${ar ? 'رقم الإرسال' : 'Submission reference'}: ${input.submissionId}`, 'https://rayanfm.net/'];
  return { notification_id: input.notificationId, event: input.kind, to: input.to, locale: input.locale,
    subject: `Rayan FM | ${subject}`, text: text.join('\n\n') };
}

/** Private account-owned service binding; never selected by public HTTP. */
export function createStaffDirectoryHandler({ now = Date.now, timeoutMs = 12000,
  googleFactory = (env, signal) => createGoogleClient({ env, timeoutMs: 5000, fetchImpl: (url, init) => fetch(url, {
    ...init, redirect: 'manual', signal: AbortSignal.any([init.signal, signal].filter(Boolean)),
  }) }), mailerFactory,
} = {}) {
  const emailHandler = createHrEmailHandler({ now, events, ...(mailerFactory ? { mailerFactory } : {}) });
  return async (request, env) => {
    let parsed;
    try { parsed = await readInput(request); } catch { return result(400); }
    const { input } = parsed;
    if (parsed.kind === 'email') {
      const response = await emailHandler(new Request('https://staff-email.internal/', { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(staffSubmissionEmail(input)) }), env);
      await response.body?.cancel();
      if (response.status === 200) return result(200);
      const code = response.headers.get('X-HR-Error-Code');
      if (code === 'hr_notification_ambiguous') return result(409, 'staff_email_ambiguous');
      if (response.status === 409) return result(409, 'staff_email_conflict');
      return result(response.status === 400 ? 400 : 503, 'staff_email_unavailable');
    }
    if (!env.CONTACT_DB?.prepare) return result(503, 'staff_contacts_unavailable');
    const query = (sql, ...args) => env.CONTACT_DB.prepare(sql).bind(...args);
    const stamp = now(), token = crypto.randomUUID(), emailHash = await digest(input.email);
    const profile = Object.fromEntries(['email','firstName','lastName','phone','socialLinks'].map(key => [key, input[key]]));
    const profileFingerprint = await digest(canonical(profile)), fingerprint = await digest(canonical(input));
    let accountHeld = false, ownerHeld = false, ownerResolved = false, stage = 'group', timer;
    const controller = new AbortController();
    try {
      await query("INSERT OR IGNORE INTO staff_directory_receipts(id,fingerprint,status,created_at,updated_at) VALUES(?,?,'pending',?,?)", input.syncId, fingerprint, stamp, stamp).run();
      let receipt = await query('SELECT * FROM staff_directory_receipts WHERE id=?', input.syncId).first();
      if (!receipt || receipt.fingerprint !== fingerprint) return result(409, 'staff_contact_conflict');
      if (receipt.status === 'synced') return result(200);
      if (receipt.status === 'syncing' && receipt.lease_until < stamp) {
        await query("UPDATE staff_directory_receipts SET status=CASE WHEN resource_name IS NULL THEN 'ambiguous' ELSE 'pending' END,last_error=CASE WHEN resource_name IS NULL THEN 'staff_contacts_ambiguous' ELSE 'staff_contacts_unavailable' END,lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND status='syncing' AND lease_until<?", stamp, input.syncId, stamp).run();
        receipt = await query('SELECT * FROM staff_directory_receipts WHERE id=?', input.syncId).first();
      }
      if (receipt.status === 'ambiguous') return result(409, 'staff_contacts_ambiguous');
      if (receipt.status !== 'pending' || receipt.next_attempt_at > stamp) return result(503, 'staff_contacts_busy');
      const claimed = await query("UPDATE staff_directory_receipts SET status='syncing',attempts=attempts+1,lease_token=?,lease_until=?,updated_at=? WHERE id=? AND status='pending' AND next_attempt_at<=? RETURNING id", token, stamp + 30000, stamp, input.syncId, stamp).first();
      if (!claimed) return result(503, 'staff_contacts_busy');
      try {
        await Promise.race([(async () => {
          const active = () => { if (controller.signal.aborted) throw operationError('google_operation_timeout', !ownerResolved && ['resolve', 'persist_owner'].includes(stage)); };
          await query('UPDATE staff_google_state SET lease_token=NULL,lease_until=NULL WHERE id=1 AND lease_until<?', now()).run();
          const account = await query('UPDATE staff_google_state SET lease_token=?,lease_until=?,updated_at=? WHERE id=1 AND lease_token IS NULL RETURNING group_resource_name', token, now() + 30000, now()).first();
          if (!account) throw operationError('staff_contacts_busy');
          accountHeld = true; active();
          await query(`INSERT INTO staff_directory_versions(email_hash,revision,fingerprint,updated_at) VALUES(?,?,?,?)
            ON CONFLICT(email_hash) DO UPDATE SET revision=excluded.revision,fingerprint=excluded.fingerprint,updated_at=excluded.updated_at WHERE excluded.revision>staff_directory_versions.revision`, emailHash, input.profileRevision, profileFingerprint, now()).run();
          const version = await query('SELECT * FROM staff_directory_versions WHERE email_hash=?', emailHash).first();
          if (!version || version.revision === input.profileRevision && version.fingerprint !== profileFingerprint) throw operationError('staff_contact_conflict');
          if (version.revision > input.profileRevision || version.synced_revision === input.profileRevision) {
            await query("UPDATE staff_directory_receipts SET status='synced',lease_token=NULL,lease_until=NULL,last_error=NULL,updated_at=? WHERE id=? AND lease_token=?", now(), input.syncId, token).run();
            return;
          }
          const google = googleFactory(env, controller.signal);
          const group = await google.ensureStaffGroup(account.group_resource_name || null); active();
          if (!groupResource(group?.resourceName)) throw operationError('google_staff_group_mismatch');
          const savedGroup = await query('UPDATE staff_google_state SET group_resource_name=?,updated_at=? WHERE id=1 AND lease_token=? RETURNING id', group.resourceName, now(), token).first();
          if (!savedGroup) throw operationError('staff_contacts_unavailable');
          // Share canonical email ownership with recruitment: concurrent products
          // cannot both resolve a missing email and create duplicate people.
          await query("INSERT OR IGNORE INTO hr_contact_owners(email_hash,state,created_at,updated_at) VALUES(?,'ready',?,?)", emailHash, now(), now()).run();
          await query("UPDATE hr_contact_owners SET state=CASE WHEN resource_name IS NULL THEN 'ambiguous' ELSE 'ready' END,lease_token=NULL,lease_until=NULL,updated_at=? WHERE email_hash=? AND lease_token IS NOT NULL AND lease_until<?", now(), emailHash, now()).run();
          const owner = await query('SELECT * FROM hr_contact_owners WHERE email_hash=?', emailHash).first();
          if (!owner || owner.state === 'ambiguous') throw operationError('staff_contacts_ambiguous', true);
          const locked = await query("UPDATE hr_contact_owners SET lease_token=?,lease_until=?,updated_at=? WHERE email_hash=? AND state='ready' AND lease_token IS NULL RETURNING resource_name", token, now() + 30000, now(), emailHash).first();
          if (!locked) throw operationError('staff_contacts_busy');
          ownerHeld = true; ownerResolved = Boolean(locked.resource_name || receipt.resource_name); stage = 'resolve'; active();
          const person = await google.resolveStaffContact(profile, locked.resource_name || receipt.resource_name || null); active();
          if (!resource(person?.resourceName)) throw operationError('staff_contacts_ambiguous', !ownerResolved);
          stage = 'persist_owner';
          const saved = await query("UPDATE hr_contact_owners SET resource_name=?,updated_at=? WHERE email_hash=? AND lease_token=? AND state='ready' RETURNING resource_name", person.resourceName, now(), emailHash, token).first();
          if (!saved) throw operationError('staff_contacts_unavailable', !ownerResolved);
          ownerResolved = true; stage = 'persist_receipt'; active();
          const checkpoint = await query("UPDATE staff_directory_receipts SET resource_name=?,updated_at=? WHERE id=? AND status='syncing' AND lease_token=? RETURNING id", person.resourceName, now(), input.syncId, token).first();
          if (!checkpoint) throw operationError('staff_contacts_unavailable');
          stage = 'label'; active(); await google.labelStaffContact(person.resourceName, group.resourceName); active();
          const committed = await query('UPDATE staff_directory_versions SET synced_revision=?,updated_at=? WHERE email_hash=? AND revision=? AND fingerprint=? RETURNING email_hash', input.profileRevision, now(), emailHash, input.profileRevision, profileFingerprint).first();
          if (!committed) throw operationError('staff_contacts_unavailable');
          const finished = await query("UPDATE staff_directory_receipts SET status='synced',last_error=NULL,lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND status='syncing' AND lease_token=? RETURNING id", now(), input.syncId, token).first();
          if (!finished) throw operationError('staff_contacts_unavailable');
        })(), new Promise((_, reject) => { timer = setTimeout(() => {
          const error = operationError('google_operation_timeout', !ownerResolved && ['resolve', 'persist_owner'].includes(stage)); controller.abort(error); reject(error);
        }, timeoutMs); })]);
        return result(200);
      } catch (error) {
        const ambiguous = error?.code === 'staff_contacts_ambiguous' || !ownerResolved && (error?.ambiguous || stage === 'persist_owner');
        const code = ambiguous ? 'staff_contacts_ambiguous' : codeFor(error);
        await query("UPDATE staff_directory_receipts SET status=?,last_error=?,lease_token=NULL,lease_until=NULL,next_attempt_at=?,updated_at=? WHERE id=? AND status='syncing' AND lease_token=?", ambiguous ? 'ambiguous' : 'pending', code, now() + 60000, now(), input.syncId, token).run();
        if (ownerHeld) {
          await query('UPDATE hr_contact_owners SET state=?,lease_token=NULL,lease_until=NULL,updated_at=? WHERE email_hash=? AND lease_token=?', ambiguous ? 'ambiguous' : 'ready', now(), emailHash, token).run(); ownerHeld = false;
        }
        return result(ambiguous || code === 'staff_contact_conflict' ? 409 : 503, code);
      }
    } catch { return result(503, 'staff_contacts_unavailable'); }
    finally {
      clearTimeout(timer); controller.abort();
      if (ownerHeld) {
        try { await query("UPDATE hr_contact_owners SET state=CASE WHEN ?=0 AND resource_name IS NULL THEN 'ambiguous' ELSE state END,lease_token=NULL,lease_until=NULL,updated_at=? WHERE email_hash=? AND lease_token=?", Number(ownerResolved), now(), emailHash, token).run(); } catch { /* Expired leases recover conservatively. */ }
      }
      if (accountHeld) {
        try { await query('UPDATE staff_google_state SET lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=1 AND lease_token=?', now(), token).run(); } catch { /* An expired account lease can be reclaimed. */ }
      }
    }
  };
}

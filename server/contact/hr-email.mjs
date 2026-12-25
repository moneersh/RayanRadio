import { createGoogleClient } from './google.mjs';
import { deliveryErrorCode, providerDeliveryCode } from '../../shared/hr-delivery.mjs';
const EVENTS = new Set(['application_received', 'new_application', 'application_assigned', 'interview_scheduled', 'offer_sent', 'rejected', 'deadline_approaching']);
const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff' };
const result = (status, success = false, code = null) => Response.json(success ? { success: true } : { error: 'hr_notification_unavailable' }, { status, headers: { ...headers, ...(status === 503 ? { 'Retry-After': '60' } : {}), ...(code ? { 'X-HR-Error-Code': deliveryErrorCode(code) } : {}) } });
async function notificationInput(request, events = EVENTS) {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/' || new URL(request.url).search
        || request.headers.get('Content-Type')?.split(';')[0] !== 'application/json' || request.headers.has('Content-Encoding'))
        throw Error('invalid_request');
    const reader = request.body?.getReader();
    if (!reader)
        throw Error('invalid_request');
    const chunks = [];
    let size = 0;
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done)
                break;
            size += value.byteLength;
            if (size > 48 * 1024)
                throw Error('invalid_request');
            chunks.push(value);
        }
    }
    finally {
        void reader.cancel().catch(() => { });
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!value || Array.isArray(value) || Object.keys(value).some(key => !['notification_id', 'event', 'to', 'locale', 'subject', 'text'].includes(key))
        || !/^[0-9a-f-]{36}$/i.test(value.notification_id || '') || !events.has(value.event) || !['ar', 'en'].includes(value.locale)
        || typeof value.to !== 'string' || value.to.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value.to)
        || typeof value.subject !== 'string' || !value.subject || value.subject.length > 300 || /[\r\n\0]/.test(value.subject)
        || typeof value.text !== 'string' || !value.text || value.text.length > 12000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value.text))
        throw Error('invalid_request');
    return value;
}
/** Invoked only by the named, private service entrypoint, never public HTTP. */
export function createHrEmailHandler({ now = Date.now, events = EVENTS, mailerFactory = env => createGoogleClient({ env,
    fetchImpl: (url, init) => fetch(url, { ...init, redirect: 'manual' }), timeoutMs: 12000 }) } = {}) {
    return async (request, env) => {
        let input;
        try {
            input = await notificationInput(request, events);
        }
        catch {
            return result(400);
        }
        try {
            if (!env.CONTACT_DB)
                return result(503);
            const stamp = now();
            const canonical = JSON.stringify(Object.fromEntries(Object.keys(input).sort().map(key => [key, input[key]])));
            const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical)))).map(byte => byte.toString(16).padStart(2, '0')).join('');
            const query = (sql, ...args) => env.CONTACT_DB.prepare(sql).bind(...args);
            await query("INSERT OR IGNORE INTO hr_notification_receipts(id,fingerprint,status,created_at,updated_at) VALUES(?,?,'pending',?,?)", input.notification_id, fingerprint, stamp, stamp).run();
            const receipt = await query('SELECT * FROM hr_notification_receipts WHERE id=?', input.notification_id).first();
            if (!receipt || receipt.fingerprint !== fingerprint)
                return result(409);
            if (receipt.status === 'sent')
                return result(200, true);
            // A successful send with a lost response cannot safely be repeated. Keep
            // its durable receipt for an operator to reconcile against Gmail.
            if (receipt.status === 'sending' && receipt.updated_at < stamp - 60000) {
                await query("UPDATE hr_notification_receipts SET status='ambiguous',last_error='hr_notification_ambiguous',updated_at=? WHERE id=? AND status='sending'", stamp, input.notification_id).run();
                return result(503, false, 'hr_notification_ambiguous');
            }
            if (receipt.status === 'ambiguous') return result(503, false, 'hr_notification_ambiguous');
            if (receipt.status !== 'pending' || receipt.next_attempt_at > stamp)
                return result(503, false, receipt.last_error);
            const claimed = await query("UPDATE hr_notification_receipts SET status='sending',attempts=attempts+1,updated_at=? WHERE id=? AND status='pending' AND next_attempt_at<=? RETURNING id", stamp, input.notification_id, stamp).first();
            if (!claimed)
                return result(503);
            let providerConfirmed = false;
            try {
                const sent = await mailerFactory(env).sendRecruitment({ ...input, created_at: new Date(receipt.created_at).toISOString() });
                if (!sent?.id || typeof sent.id !== 'string' || sent.id.length > 200)
                    throw Object.assign(Error('uncertain_delivery'), { ambiguous: true });
                providerConfirmed = true;
                await query("UPDATE hr_notification_receipts SET status='sent',provider_id=?,last_error=NULL,updated_at=? WHERE id=? AND status='sending'", sent.id, now(), input.notification_id).run();
                return result(200, true);
            }
            catch (error) {
                const ambiguous = error?.ambiguous || providerConfirmed;
                const code = ambiguous ? 'hr_notification_ambiguous' : providerDeliveryCode(error);
                await query('UPDATE hr_notification_receipts SET status=?,last_error=?,next_attempt_at=?,updated_at=? WHERE id=? AND status=\'sending\'', ambiguous ? 'ambiguous' : 'pending', code, now() + 60000, now(), input.notification_id).run();
                return result(503, false, code);
            }
        }
        catch {
            return result(503);
        }
    };
}

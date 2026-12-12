import { CmsError } from '../errors.mjs';
import { sha256 } from './validation.mjs';
import { deliveryErrorCode } from '../../../shared/hr-delivery.mjs';
const day = 86400000;
async function boundedFetch(binding, request, timeoutMs = 8000) { let timer, reader; const controller = new AbortController(); const timed = new Request(request, { signal: controller.signal }); try {
    return await Promise.race([(async () => { const response = await binding.fetch(timed); if (response.status !== 200 || !/^application\/json(?:;|$)/i.test(response.headers.get('Content-Type') || '') || !response.body)
            throw Object.assign(Error('delivery_unavailable'), { code: deliveryErrorCode(response.headers.get('X-HR-Error-Code')) }); reader = response.body.getReader(); const decoder = new TextDecoder('utf-8', { fatal: true }); let size = 0, raw = ''; for (;;) {
            const { done, value } = await reader.read();
            if (done)
                break;
            size += value.byteLength;
            if (size > 16000)
                throw Error();
            raw += decoder.decode(value, { stream: true });
        } return JSON.parse(raw + decoder.decode()); })(), new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(Error('timeout')); }, timeoutMs); })]);
}
finally {
    clearTimeout(timer);
    controller.abort();
    if (reader)
        void reader.cancel().catch(() => { });
} }
export function notificationPayload(row) { const data = JSON.parse(row.content_json), ar = row.locale === 'ar', reference = data.reference || ''; const cms = `https://admin.rayanfm.net/#/opportunities/applications/${encodeURIComponent(data.application_id || row.application_id || '')}`; const subjects = { application_received: ar ? 'تم استلام طلبك لدى إذاعة الريان' : 'Application received — Rayan FM', new_application: 'New recruitment application — Rayan FM', application_assigned: 'Application assigned for review — Rayan FM', interview_scheduled: ar ? 'دعوة مقابلة — إذاعة الريان' : 'Interview invitation — Rayan FM', offer_sent: ar ? 'عرض توظيف — إذاعة الريان' : 'Employment offer — Rayan FM', rejected: ar ? 'تحديث طلب التوظيف — إذاعة الريان' : 'Recruitment application update — Rayan FM', deadline_approaching: 'Opportunity deadline approaching — Rayan FM' }; let body = ''; switch (row.event) {
    case 'application_received':
        body = ar ? `مرحباً ${data.first_name || ''}،\n\nتم استلام طلبك لفرصة ${data.position || ''}.\nرقم الطلب: ${reference}\n\nسيراجع فريق التوظيف طلبك وسيتواصل معك إذا تم اختيارك للمرحلة التالية.\n\nالموارد البشرية — إذاعة الريان` : `Dear ${data.first_name || 'applicant'},\n\nWe received your application for ${data.position || 'the opportunity'}.\nApplication reference: ${reference}\n\nOur recruitment team will review it and contact you if you are selected for the next stage.\n\nHuman Resources — Rayan FM`;
        break;
    case 'new_application':
    case 'application_assigned':
        body = `${row.event === 'new_application' ? 'A new application is ready for review.' : 'An application has been assigned to you.'}\nReference: ${reference}\nPosition: ${data.position || ''}\nOpen the authenticated CMS: ${cms}`;
        break;
    case 'interview_scheduled':
        body = ar ? `موعد المقابلة: ${data.interview_at}\n${data.interview_details}\n\nرقم الطلب: ${reference}\nإذاعة الريان` : `Interview scheduled: ${data.interview_at}\n${data.interview_details}\n\nApplication reference: ${reference}\nRayan FM`;
        break;
    case 'offer_sent':
        body = `${data.offer_details}\n\n${ar ? 'رقم الطلب' : 'Application reference'}: ${reference}\nRayan FM`;
        break;
    case 'rejected':
        body = ar ? `شكراً لاهتمامك بالانضمام إلى إذاعة الريان. بعد مراجعة طلبك، نأسف لإبلاغك بعدم الانتقال إلى المرحلة التالية لهذه الفرصة. نتمنى لك التوفيق.\n\nرقم الطلب: ${reference}` : `Thank you for your interest in joining Rayan FM. After reviewing your application, we will not be proceeding to the next stage for this opportunity. We wish you success.\n\nApplication reference: ${reference}`;
        break;
    case 'deadline_approaching':
        body = `Applications for ${data.position} close at ${data.deadline}.\nReview the opportunity in the authenticated CMS: https://admin.rayanfm.net/#/opportunities`;
        break;
    default: throw Error('unknown_notification');
} return { notification_id: row.id, event: row.event, to: row.recipient, locale: row.locale, subject: subjects[row.event], text: body }; }
export async function deleteApplicationDocuments(store, env, id) { if (!env.HR_FILES)
    return false; const job = await store.sql('SELECT * FROM hr_deletion_jobs WHERE application_id=?', id).first(); if (!job)
    return false; const files = await store.sql('SELECT storage_key FROM application_files WHERE application_id=?', id).all(); try {
    for (const file of files.results)
        await env.HR_FILES.delete(file.storage_key);
    await store.db.batch([store.audit(job.requested_by, 'application_deleted', 'application', id), store.sql('DELETE FROM applications WHERE id=? AND deletion_pending=1', id)]);
    return true;
}
catch {
    await store.sql('UPDATE hr_deletion_jobs SET attempts=attempts+1,next_attempt_at=? WHERE application_id=?', new Date(store.now() + Math.min(day, 60000 * 2 ** Math.min(job.attempts, 10))).toISOString(), id).run();
    return false;
} }
async function scanDocuments(store, env) { if (typeof env.HR_SCANNER?.fetch !== 'function' || !env.HR_FILES)
    return 0; const now = store.stamp(); const files = await store.sql("SELECT f.* FROM application_files f JOIN applications a ON a.id=f.application_id WHERE a.deletion_pending=0 AND f.scan_status IN('pending','failed') AND f.next_scan_at<=? AND (f.scan_lease_until IS NULL OR f.scan_lease_until<?) ORDER BY f.next_scan_at LIMIT 1", now, now).all(); let done = 0; for (const file of files.results) {
    const lease = new Date(store.now() + 120000).toISOString();
    const claim = await store.sql("UPDATE application_files SET scan_lease_until=?,scan_attempts=scan_attempts+1 WHERE id=? AND scan_status IN('pending','failed') AND (scan_lease_until IS NULL OR scan_lease_until<?) RETURNING id", lease, file.id, now).first();
    if (!claim)
        continue;
    try {
        const object = await env.HR_FILES.get(file.storage_key);
        if (!object || object.size !== file.file_size)
            throw Error();
        const data = await boundedFetch(env.HR_SCANNER, new Request('https://hr-scanner.internal/scan', { method: 'POST', headers: { 'Content-Type': file.mime_type, 'X-File-SHA256': file.checksum_sha256, 'X-File-ID': file.id }, body: object.body, redirect: 'manual', duplex: 'half' }));
        if (!['clean', 'infected'].includes(data.status) || data.sha256 !== file.checksum_sha256)
            throw Error();
        await store.sql('UPDATE application_files SET scan_status=?,scanned_at=?,scan_lease_until=NULL WHERE id=? AND scan_lease_until=?', data.status, store.stamp(), file.id, lease).run();
        await store.audit('private_scanner', `resume_scan_${data.status}`, 'application', file.application_id).run();
        done++;
    }
    catch {
        await store.sql("UPDATE application_files SET scan_status='failed',scan_lease_until=NULL,next_scan_at=? WHERE id=? AND scan_lease_until=?", new Date(store.now() + Math.min(day, 60000 * 2 ** Math.min(file.scan_attempts, 10))).toISOString(), file.id, lease).run();
    }
} return done; }
async function deliverOutbox(store, env, contacts = false) {
    const binding = contacts ? env.HR_CONTACTS : env.HR_EMAIL;
    if (typeof binding?.fetch !== 'function') return 0;
    const now = store.stamp();
    const messages = await store.sql(`SELECT o.* FROM hr_outbox o LEFT JOIN applications a ON a.id=o.application_id WHERE o.event${contacts ? '=' : '!='}'applicant_contact' AND (o.application_id IS NULL OR a.deletion_pending=0) AND COALESCE(o.last_error,'') NOT IN('hr_contacts_ambiguous','hr_notification_ambiguous') AND ((o.status IN('pending','failed') AND o.next_attempt_at<=?) OR (o.status='sending' AND o.lease_until<?)) ORDER BY o.created_at LIMIT ${contacts ? 1 : 2}`, now, now).all(); let sent = 0; for (const row of messages.results) {
    const lease = new Date(store.now() + 120000).toISOString();
    const claim = await store.sql("UPDATE hr_outbox SET status='sending',lease_until=?,attempts=attempts+1 WHERE id=? AND ((status IN('pending','failed') AND next_attempt_at<=?) OR(status='sending' AND lease_until<?)) RETURNING id", lease, row.id, now, now).first();
    if (!claim)
        continue;
    try {
        const data = contacts ? JSON.parse(row.content_json) : null;
        const payload = contacts ? { sync_id: row.id, first_name: data.first_name, last_name: data.last_name, email: row.recipient, phone: data.phone || '' } : notificationPayload(row);
        const delivered = await boundedFetch(binding, new Request(contacts ? 'https://hr-contacts.internal/' : 'https://hr-email.internal/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), redirect: 'manual' }), contacts ? 14000 : 8000);
        if (delivered.success !== true)
            throw Error();
        await store.sql("UPDATE hr_outbox SET status='sent',sent_at=?,lease_until=NULL,last_error=NULL WHERE id=? AND lease_until=?", store.stamp(), row.id, lease).run();
        sent++;
    }
    catch (error) {
        await store.sql("UPDATE hr_outbox SET status='failed',lease_until=NULL,last_error=?,next_attempt_at=? WHERE id=? AND lease_until=?", deliveryErrorCode(error?.code), new Date(store.now() + Math.min(day, 60000 * 2 ** Math.min(row.attempts, 10))).toISOString(), row.id, lease).run();
    }
} return sent; }
async function queueDeadlineNotices(store) { const settings = await store.settings(), at = store.stamp(), future = new Date(store.now() + day).toISOString(); const positions = await store.sql("SELECT id,title,title_ar,application_deadline FROM opportunities WHERE status='published' AND application_deadline>? AND application_deadline<=?", at, future).all(); for (const position of positions.results) {
    const id = crypto.randomUUID(), key = await sha256(`deadline:${position.id}:${position.application_deadline}`);
    await store.sql("INSERT INTO hr_outbox(id,dedupe_key,application_id,event,recipient,locale,content_json,next_attempt_at,created_at) VALUES(?,?,NULL,'deadline_approaching',?,'en',?,?,?) ON CONFLICT(dedupe_key) DO NOTHING", id, key, settings.hr_notification_email, JSON.stringify({ position: position.title || position.title_ar, deadline: position.application_deadline }), at, at).run();
} }
async function runJobs(store, env) { try {
    const now = store.stamp();
    await store.sql('DELETE FROM hr_submission_rates WHERE window_start<?', store.now() - 2 * day).run();
    const retention = await store.sql("SELECT id FROM applications WHERE deletion_pending=0 AND retention_until<=? AND status NOT IN('accepted','hired','offer_sent') ORDER BY retention_until LIMIT 1", now).all();
    for (const item of retention.results) {
        await store.requestDeletion(item.id, { email: 'retention_policy', hrRole: 'super_admin', permissions: new Set(['hr.applications.delete']) }, 'retention_expired');
    }
    const deletion = await store.sql('SELECT application_id FROM hr_deletion_jobs WHERE next_attempt_at<=? ORDER BY created_at LIMIT 1', now).all();
    let deleted = 0;
    for (const item of deletion.results)
        if (await deleteApplicationDocuments(store, env, item.application_id))
            deleted++;
    if (env.HR_FILES) {
        const orphans = await store.sql('SELECT storage_key FROM hr_upload_intents WHERE next_attempt_at<=? LIMIT 1', now).all();
        for (const item of orphans.results) {
            try {
                await env.HR_FILES.delete(item.storage_key);
                await store.sql('DELETE FROM hr_upload_intents WHERE storage_key=?', item.storage_key).run();
            }
            catch {
                await store.sql('UPDATE hr_upload_intents SET next_attempt_at=? WHERE storage_key=?', new Date(store.now() + 3600000).toISOString(), item.storage_key).run();
            }
        }
    }
    await queueDeadlineNotices(store);
    return { deleted, scanned: await scanDocuments(store, env), sent: await deliverOutbox(store, env), contacts: await deliverOutbox(store, env, true) };
}
catch (error) {
    throw error instanceof CmsError ? error : new CmsError('hr_jobs_unavailable');
} }
/** One cron tick has a strict wall-clock budget; leases make interrupted work retryable. */
export async function processHrJobs(store, env) { let timer; try {
    return await Promise.race([runJobs(store, env), new Promise((_, reject) => { timer = setTimeout(() => reject(new CmsError('hr_jobs_timeout')), 44000); })]);
}
finally {
    clearTimeout(timer);
} }

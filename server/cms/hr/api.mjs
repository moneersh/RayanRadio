import { CmsError } from '../errors.mjs';
import { HrStore, requirePermission } from './store.mjs';
import { MAX_RESUME_BYTES, validateResume, text, email, sha256, object, revision } from './validation.mjs';
import { processHrJobs, deleteApplicationDocuments } from './jobs.mjs';
const SITE = 'https://rayanfm.net', MAX_FORM = MAX_RESUME_BYTES + 100000, MAX_JSON = 300000;
const response = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' } });
const allowedOrigins = env => new Set((env.CMS_PUBLIC_ORIGINS || `${SITE},https://www.rayanfm.net`).split(',').map(s => s.trim()));
async function bytes(request, limit) { if (request.headers.has('Content-Encoding'))
    throw new CmsError('hr_encoding_invalid', 415); const length = request.headers.get('Content-Length'); if (length && (!/^\d+$/.test(length) || Number(length) > limit))
    throw new CmsError('hr_body_too_large', 413); if (!request.body)
    throw new CmsError('hr_body_required', 400); const reader = request.body.getReader(); let timer; try {
    return await Promise.race([(async () => { const chunks = []; let size = 0; for (;;) {
            const { value, done } = await reader.read();
            if (done)
                break;
            size += value.byteLength;
            if (size > limit)
                throw new CmsError('hr_body_too_large', 413);
            chunks.push(value);
        } const result = new Uint8Array(size); let at = 0; for (const chunk of chunks) {
            result.set(chunk, at);
            at += chunk.byteLength;
        } return result; })(), new Promise((_, reject) => { timer = setTimeout(() => { void reader.cancel().catch(() => { }); reject(new CmsError('hr_request_timeout', 408)); }, 20000); })]);
}
finally {
    clearTimeout(timer);
    void reader.cancel().catch(() => { });
} }
async function json(request) { if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || ''))
    throw new CmsError('json_required', 415); try {
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await bytes(request, MAX_JSON)));
    if (!object(value))
        throw new CmsError('hr_fields_invalid', 400);
    return value;
}
catch (error) {
    if (error instanceof CmsError)
        throw error;
    throw new CmsError('hr_json_invalid', 400);
} }
function queryOf(url, allowed) { const entries = [...url.searchParams]; if (entries.some(([key]) => !allowed.includes(key)) || new Set(entries.map(([k]) => k)).size !== entries.length)
    throw new CmsError('hr_query_invalid', 400); return Object.fromEntries(entries); }
export function publicSettings(settings, env) { return { privacy_policy_version: settings.privacy_policy_version, privacy_notice_ar: settings.privacy_notice_ar, privacy_notice_en: settings.privacy_notice_en, retention_months: settings.retention_months, accepting_applications: settings.accepting_applications === true && Boolean(env.HR_FILES && env.HR_TURNSTILE_SECRET && env.HR_TURNSTILE_SITE_KEY && (env.HR_RATE_SECRET || env.CMS_CSRF_SECRET)), turnstile_site_key: env.HR_TURNSTILE_SITE_KEY || '', max_resume_bytes: MAX_RESUME_BYTES, accepted_resume_extensions: ['pdf', 'doc', 'docx', 'rtf', 'txt', 'odt'] }; }
async function challenge(token, env, fetchImpl) { try {
    const response = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: env.HR_TURNSTILE_SECRET, response: token }), redirect: 'manual', signal: AbortSignal.timeout(8000) });
    if (!response.ok)
        throw Error();
    const value = await response.json();
    if (value.success !== true || !['rayanfm.net', 'www.rayanfm.net'].includes(value.hostname) || value.action !== 'careers_apply')
        throw new CmsError('hr_verification_failed', 400);
}
catch (error) {
    if (error instanceof CmsError)
        throw error;
    throw new CmsError('hr_verification_unavailable', 503);
} }
const csvCell = value => { const input = String(value ?? ''); return '"' + (/^[\s]*[=+\-@\t\r]/u.test(input) ? '\'' + input : input).replace(/"/g, '""') + '"'; };
const exportTimeFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Damascus', calendar: 'iso8601', numberingSystem: 'latn',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    second: '2-digit', fractionalSecondDigits: 3, hourCycle: 'h23', timeZoneName: 'longOffset',
});
function damascusExportTimestamp(value) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime()))
        return '';
    const parts = Object.fromEntries(exportTimeFormatter.formatToParts(date).map(part => [part.type, part.value]));
    const offset = parts.timeZoneName.replace(/^GMT/, '') || '+00:00';
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}.${parts.fractionalSecond}${offset}`;
}
async function exportApplications(store, id, identity) { requirePermission(identity, 'hr.applications.export'); if (!await store.getOpportunity(id))
    throw new CmsError('hr_opportunity_not_found', 404); const rows = await store.safe(() => store.sql('SELECT application_reference,first_name,last_name,email,phone,status,rating,assigned_to,submitted_at FROM applications WHERE opportunity_id=? AND deletion_pending=0 ORDER BY submitted_at,id LIMIT 10001', id).all()); if (rows.results.length > 10000)
    throw new CmsError('hr_export_too_large', 413); await store.safe(() => store.audit(identity.email, 'applications_export', 'opportunity', id).run()); const keys = ['application_reference', 'first_name', 'last_name', 'email', 'phone', 'status', 'rating', 'assigned_to', 'submitted_at']; return new Response('\ufeff' + [keys.map(csvCell).join(','), ...rows.results.map(row => keys.map(key => csvCell(key === 'submitted_at' ? damascusExportTimestamp(row[key]) : row[key])).join(','))].join('\r\n'), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="rayan-fm-applications.csv"', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff' } }); }
export function createHrApi({ now = Date.now, fetchImpl = globalThis.fetch, storeFactory = env => new HrStore(env.CMS_DB, { now }) } = {}) {
    async function handlePublic(request, env) {
        const url = new URL(request.url), match = url.pathname.match(/^\/api\/careers(?:\/([a-z0-9]+(?:-[a-z0-9]+)*))?(\/apply)?$/);
        if (!match)
            throw new CmsError('not_found', 404);
        const origin = request.headers.get('Origin');
        if (origin && !allowedOrigins(env).has(origin))
            throw new CmsError('hr_origin_forbidden', 403);
        if (url.search)
            throw new CmsError('hr_query_invalid', 400);
        const store = storeFactory(env), slug = match[1], apply = Boolean(match[2]);
        if (!apply) {
            if (request.method !== 'GET')
                throw new CmsError('method_not_allowed', 405);
            const settings = publicSettings(await store.settings(), env);
            if (!slug)
                return response({ opportunities: await store.publicList(), settings });
            const opportunity = await store.publicGet(slug);
            if (!opportunity)
                throw new CmsError('hr_opportunity_not_found', 404);
            return response({ opportunity, settings: { ...settings, accepting_applications: settings.accepting_applications && opportunity.accepting_applications } });
        }
        if (request.method !== 'POST')
            throw new CmsError('method_not_allowed', 405);
        if (!origin || !allowedOrigins(env).has(origin))
            throw new CmsError('hr_origin_forbidden', 403);
        if (!env.HR_FILES || !env.HR_TURNSTILE_SECRET || !env.HR_TURNSTILE_SITE_KEY || !(env.HR_RATE_SECRET || env.CMS_CSRF_SECRET))
            throw new CmsError('hr_applications_unavailable', 503);
        if (!/^multipart\/form-data;\s*boundary=/i.test(request.headers.get('Content-Type') || ''))
            throw new CmsError('hr_multipart_required', 415);
        let form;
        try {
            form = await new Response(await bytes(request, MAX_FORM), { headers: { 'Content-Type': request.headers.get('Content-Type') } }).formData();
        }
        catch (error) {
            if (error instanceof CmsError)
                throw error;
            throw new CmsError('hr_form_invalid', 400);
        }
        const permitted = ['first_name', 'last_name', 'email', 'phone', 'cover_letter', 'privacy_consent', 'privacy_policy_version', 'turnstile_token', 'submission_key', 'resume', 'locale'];
        if ([...form.keys()].some(key => !permitted.includes(key) || form.getAll(key).length !== 1))
            throw new CmsError('unexpected_hr_fields', 400);
        const input = { first_name: text(form.get('first_name'), 100, true), last_name: text(form.get('last_name'), 100, true), email: email(form.get('email')), phone: text(form.get('phone'), 60), cover_letter: text(form.get('cover_letter'), 20000), privacy_policy_version: text(form.get('privacy_policy_version'), 80, true), submission_key: text(form.get('submission_key'), 36, true), locale: form.get('locale') || 'ar' };
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.submission_key) || !['ar', 'en'].includes(input.locale) || form.get('privacy_consent') !== 'true')
            throw new CmsError('hr_consent_or_key_invalid', 400);
        const file = await validateResume(form.get('resume'));
        input.submission_fingerprint = await sha256(JSON.stringify({ slug, ...input, checksum: file.checksum }));
        const previous = await store.bySubmission(input.submission_key);
        const accepted = item => response({ success: true, application_reference: item.application_reference, position: input.locale === 'en' ? (item.title || item.title_ar) : (item.title_ar || item.title), status: 'submitted' });
        if (previous) {
            if (previous.submission_fingerprint !== input.submission_fingerprint)
                throw new CmsError('hr_submission_conflict', 409);
            return accepted(previous);
        }
        const settings = await store.settings();
        if (!publicSettings(settings, env).accepting_applications)
            throw new CmsError('hr_applications_unavailable', 503);
        if (input.privacy_policy_version !== settings.privacy_policy_version)
            throw new CmsError('hr_privacy_version_changed', 409);
        const position = await store.publicGet(slug);
        if (!position || !position.accepting_applications)
            throw new CmsError('hr_opportunity_closed', 409);
        if (position.cover_letter_required && !input.cover_letter)
            throw new CmsError('hr_cover_letter_required', 400);
        const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
        const key = await sha256(`${env.HR_RATE_SECRET || env.CMS_CSRF_SECRET}:${ip}`);
        await store.consumeRate(key);
        await challenge(text(form.get('turnstile_token'), 2048, true), env, fetchImpl);
        input.id = crypto.randomUUID();
        input.opportunity_id = position.id;
        input.opportunity = position;
        input.application_reference = `RFM-${new Date(now()).getUTCFullYear()}-${crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
        file.id = crypto.randomUUID();
        file.storage_key = `opportunities/${position.id}/${input.id}/resume-${file.id}.${file.ext}`;
        const at = store.stamp();
        await store.safe(() => store.sql('INSERT INTO hr_upload_intents(storage_key,created_at,next_attempt_at) VALUES(?,?,?)', file.storage_key, at, new Date(now() + 3600000).toISOString()).run());
        try {
            await env.HR_FILES.put(file.storage_key, file.bytes, { httpMetadata: { contentType: file.mime }, customMetadata: { application_id: input.id, file_id: file.id, checksum_sha256: file.checksum, quarantine: 'true' } });
            const saved = await store.saveApplication(input, file, settings);
            return accepted({ ...saved, title: position.title, title_ar: position.title_ar });
        }
        catch (error) {
            try {
                await env.HR_FILES.delete(file.storage_key);
                await store.sql('DELETE FROM hr_upload_intents WHERE storage_key=?', file.storage_key).run();
            }
            catch { /* Durable intent retries cleanup. */ }
            if (error instanceof CmsError && error.code === 'hr_submission_conflict') {
                const duplicate = await store.bySubmission(input.submission_key);
                if (duplicate?.submission_fingerprint === input.submission_fingerprint)
                    return accepted(duplicate);
            }
            throw error instanceof CmsError ? error : new CmsError('hr_documents_unavailable');
        }
    }
    async function handleAdmin(request, env, identity) {
        requirePermission(identity, 'hr.access');
        const url = new URL(request.url), base = '/api/admin/hr', path = url.pathname.slice(base.length), store = storeFactory(env), get = request.method === 'GET';
        if (!url.pathname.startsWith(base + '/'))
            throw new CmsError('not_found', 404);
        const match = path.match(/^\/opportunities\/([a-z0-9-]+)(?:\/(publish|close|archive|applications|export))?$/i), app = path.match(/^\/applications\/([a-z0-9-]+)(?:\/(notes|history|delivery))?$/i), file = path.match(/^\/files\/([a-z0-9-]+)\/(download|download-unscanned)$/i);
        if (path === '/dashboard' && get) {
            if (url.search)
                throw new CmsError('hr_query_invalid', 400);
            return response(await store.dashboard(identity));
        }
        if (path === '/settings') {
            requirePermission(identity, 'hr.settings.manage');
            if (url.search)
                throw new CmsError('hr_query_invalid', 400);
            if (get) {
                const reviewers = await store.safe(() => store.sql('SELECT email,role FROM hr_memberships WHERE active=1 ORDER BY email').all());
                const settings = await store.settings();
                return response({ settings, reviewers: [{ email: 'rayanfm90.2@gmail.com', role: 'super_admin' }, ...reviewers.results], capabilities: { private_storage: Boolean(env.HR_FILES), turnstile: Boolean(env.HR_TURNSTILE_SECRET && env.HR_TURNSTILE_SITE_KEY), scanner: Boolean(env.HR_SCANNER), email: Boolean(env.HR_EMAIL), accepting_applications: publicSettings(settings, env).accepting_applications } });
            }
            if (request.method === 'PUT')
                return response({ settings: await store.saveSettings(await json(request), identity.email) });
        }
        if (path === '/opportunities') {
            if (get) {
                requirePermission(identity, 'hr.opportunities.read');
                return response(await store.listOpportunities(queryOf(url, ['status', 'q', 'sort', 'page', 'pageSize', 'page_size'])));
            }
            if (request.method === 'POST') {
                requirePermission(identity, 'hr.opportunities.create');
                if (url.search)
                    throw new CmsError('hr_query_invalid', 400);
                return response({ opportunity: await store.createOpportunity(await json(request), identity.email) }, 201);
            }
        }
        if (match) {
            const [, id, command] = match;
            if (command === 'applications' && get)
                return response(await store.listApplications(queryOf(url, ['q', 'status', 'reviewer', 'rating', 'sort', 'from', 'to', 'page', 'pageSize', 'page_size']), identity, id));
            if (command === 'export' && get) {
                if (url.search)
                    throw new CmsError('hr_query_invalid', 400);
                return exportApplications(store, id, identity);
            }
            if (url.search)
                throw new CmsError('hr_query_invalid', 400);
            if (!command && get) {
                requirePermission(identity, 'hr.opportunities.read');
                const opportunity = await store.getOpportunity(id);
                if (!opportunity)
                    throw new CmsError('hr_opportunity_not_found', 404);
                return response({ opportunity });
            }
            if (!command && request.method === 'PATCH') {
                requirePermission(identity, 'hr.opportunities.update');
                return response({ opportunity: await store.updateOpportunity(id, await json(request), identity.email) });
            }
            if (['publish', 'close', 'archive'].includes(command) && request.method === 'POST') {
                requirePermission(identity, command === 'publish' ? 'hr.opportunities.publish' : command === 'close' ? 'hr.opportunities.close' : 'hr.opportunities.update');
                const value = await json(request);
                if (Object.keys(value).some(key => key !== 'revision'))
                    throw new CmsError('unexpected_hr_fields', 400);
                return response({ opportunity: await store.commandOpportunity(id, command, value, identity.email) });
            }
        }
        if (path === '/applications' && get)
            return response(await store.listApplications(queryOf(url, ['opportunity_id', 'q', 'status', 'reviewer', 'rating', 'sort', 'from', 'to', 'page', 'pageSize', 'page_size']), identity));
        if (app) {
            const [, id, action] = app;
            if (url.search)
                throw new CmsError('hr_query_invalid', 400);
            if (action === 'delivery' && get)
                return response({ delivery: await store.deliveryStatus(id, identity) });
            if (action === 'delivery' && request.method === 'POST') {
                if (identity.hrRole !== 'super_admin')
                    throw new CmsError('hr_forbidden', 403);
                const value = await json(request);
                if (Object.keys(value).length !== 1 || typeof value.event !== 'string')
                    throw new CmsError('unexpected_hr_fields', 400);
                return response({ delivery: await store.retryDelivery(id, value.event, identity) });
            }
            if (get) {
                const details = await store.applicationDetails(id, identity);
                if (action === 'history')
                    return response({ history: details.history });
                if (!action) {
                    await store.safe(() => store.audit(identity.email, 'application_view', 'application', id).run());
                    return response(details);
                }
            }
            if (!action && request.method === 'PATCH')
                return response({ application: await store.updateApplication(id, await json(request), identity) });
            if (action === 'notes' && request.method === 'POST') {
                const value = await json(request);
                if (Object.keys(value).some(key => key !== 'note'))
                    throw new CmsError('unexpected_hr_fields', 400);
                return response({ note: await store.addNote(id, value, identity) }, 201);
            }
            if (!action && request.method === 'DELETE') {
                if (identity.hrRole !== 'super_admin')
                    throw new CmsError('hr_forbidden', 403);
                const value = await json(request);
                if (Object.keys(value).some(key => key !== 'revision'))
                    throw new CmsError('unexpected_hr_fields', 400);
                const current = await store.scopedApplication(id, identity, 'hr.applications.delete');
                if (revision(value.revision) !== current.revision)
                    throw new CmsError('revision_conflict', 409);
                await store.requestDeletion(id, identity);
                await deleteApplicationDocuments(store, env, id);
                return response({ success: true, deletion_pending: Boolean(await store.sql('SELECT id FROM applications WHERE id=?', id).first()) }, 202);
            }
        }
        if (file && (file[2] === 'download' && get || file[2] === 'download-unscanned' && request.method === 'POST')) {
            if (url.search)
                throw new CmsError('hr_query_invalid', 400);
            const unscanned = file[2] === 'download-unscanned';
            if (unscanned) {
                if (identity.hrRole !== 'super_admin')
                    throw new CmsError('hr_forbidden', 403);
                const value = await json(request);
                if (Object.keys(value).length !== 1 || value.acknowledge_unscanned !== true)
                    throw new CmsError('hr_unscanned_acknowledgement_required', 400);
            }
            requirePermission(identity, 'hr.files.download');
            const record = await store.safe(() => store.sql('SELECT * FROM application_files WHERE id=?', file[1]).first());
            if (!record)
                throw new CmsError('hr_file_not_found', 404);
            await store.scopedApplication(record.application_id, identity, 'hr.files.download');
            if (unscanned && record.scan_status === 'infected')
                throw new CmsError('hr_resume_infected', 423);
            if (unscanned && !['pending', 'failed'].includes(record.scan_status))
                throw new CmsError('hr_resume_scan_changed', 409);
            if (!unscanned && record.scan_status !== 'clean')
                throw new CmsError('hr_resume_quarantined', 423);
            if (!env.HR_FILES)
                throw new CmsError('hr_documents_unavailable');
            const object = await env.HR_FILES.get(record.storage_key);
            if (!object)
                throw new CmsError('hr_file_not_found', 404);
            if (object.size !== record.file_size)
                throw new CmsError('hr_documents_unavailable');
            if (unscanned) {
                const audit = await store.safe(() => store.sql("INSERT INTO hr_audit(id,actor,action,entity_type,entity_id,at) SELECT ?,?,'resume_download_unscanned','application_file',?,? FROM application_files f JOIN applications a ON a.id=f.application_id WHERE f.id=? AND f.scan_status IN('pending','failed') AND a.deletion_pending=0 RETURNING id", crypto.randomUUID(), identity.email, record.id, store.stamp(), record.id).first());
                if (!audit)
                    throw new CmsError('hr_resume_scan_changed', 409);
            }
            else
                await store.safe(() => store.audit(identity.email, 'resume_download', 'application', record.application_id).run());
            const filename = `${unscanned ? 'unscanned-' : ''}${record.original_filename}`;
            return new Response(object.body, { headers: { 'Content-Type': unscanned ? 'application/octet-stream' : record.mime_type, 'Content-Disposition': `attachment; filename="${unscanned ? 'unscanned-' : ''}resume.${record.original_filename.split('.').at(-1).replace(/[^a-z]/gi, '')}"; filename*=UTF-8''${encodeURIComponent(filename)}`, 'Content-Length': String(record.file_size), 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
        }
        throw new CmsError('method_not_allowed', 405);
    }
    return { handlePublic, handleAdmin, scheduled: env => processHrJobs(storeFactory(env), env, { now, fetchImpl }) };
}

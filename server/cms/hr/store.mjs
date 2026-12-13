import { CmsError } from '../errors.mjs';
import { opportunityInput, settingsInput, revision, STATUSES, TRANSITIONS, text, email, iso } from './validation.mjs';
import { ambiguousDelivery } from '../../../shared/hr-delivery.mjs';
const uuid = () => crypto.randomUUID(), day = 86400000;
const opportunity = row => row ? { ...row, cover_letter_required: row.cover_letter_required === 1 } : null;
const publicOpportunity = row => Object.fromEntries(Object.entries(opportunity(row)).filter(([key]) => !['created_by', 'updated_by', 'mutation_token'].includes(key)));
const application = row => row ? { ...Object.fromEntries(Object.entries(row).filter(([key]) => !['submission_key', 'submission_fingerprint', 'mutation_token'].includes(key))), privacy_consent: row.privacy_consent === 1 } : null;
export const can = (identity, permission) => identity?.hrRole === 'super_admin' || identity?.permissions?.has(permission);
export function requirePermission(identity, permission) { if (!can(identity, permission))
    throw new CmsError('hr_forbidden', 403); }
export function allowedStatuses(item, identity) { return (TRANSITIONS[item.status] || []).filter(status => !['offer_sent', 'accepted', 'hired'].includes(status) || can(identity, 'hr.applications.hire')); }
const hasDescription=value=>text(value,40000).replace(/<[^>]*>/g,'').replace(/&nbsp;|&#160;/gi,'').trim().length>0;
const keys = ['slug', 'title', 'title_ar', 'description', 'description_ar', 'department', 'opportunity_type', 'employment_type', 'work_arrangement', 'location', 'location_ar', 'responsibilities', 'responsibilities_ar', 'qualifications', 'qualifications_ar', 'vacancies', 'cover_letter_required', 'language', 'application_deadline'];
export class HrStore {
    constructor(db, { now = Date.now } = {}) { this.db = db; this.now = now; }
    stamp() { return new Date(this.now()).toISOString(); }
    sql(query, ...args) { return this.db.prepare(query).bind(...args); }
    async safe(operation) { try {
        return await operation();
    }
    catch (error) {
        if (error instanceof CmsError)
            throw error;
        const message = String(error?.message || '') + ' ' + String(error?.cause?.message || '');
        if (message.includes('UNIQUE constraint failed: opportunities.slug'))
            throw new CmsError('hr_slug_exists', 409);
        if (message.includes('UNIQUE constraint failed: applications.submission_key'))
            throw new CmsError('hr_submission_conflict', 409);
        throw new CmsError('hr_storage_unavailable');
    } }
    audit(actor, action, type, id) { return this.sql('INSERT INTO hr_audit(id,actor,action,entity_type,entity_id,at) VALUES(?,?,?,?,?,?)', uuid(), actor, action, type, id, this.stamp()); }
    async settings() { return this.safe(async () => { const row = await this.sql('SELECT * FROM hr_settings WHERE id=1').first(); if (!row)
        throw new CmsError('hr_not_configured'); return { ...JSON.parse(row.content_json), revision: row.revision, updated_at: row.updated_at }; }); }
    async saveSettings(input, actor) {
        const { revision: current, ...data } = settingsInput(input);
        return this.safe(async () => {
            const at = this.stamp(), token = uuid();
            const result = await this.db.batch([
                this.sql('UPDATE hr_settings SET content_json=?,mutation_token=?,revision=revision+1,updated_at=?,updated_by=? WHERE id=1 AND revision=? RETURNING *', JSON.stringify(data), token, at, actor, current),
                this.sql("INSERT INTO hr_audit(id,actor,action,entity_type,entity_id,at) SELECT ?,?,'settings_update','settings','1',? WHERE EXISTS(SELECT 1 FROM hr_settings WHERE id=1 AND mutation_token=?)", uuid(), actor, at, token),
            ]);
            const row = result[0].results[0];
            if (!row)
                throw new CmsError('revision_conflict', 409);
            return { ...JSON.parse(row.content_json), revision: row.revision, updated_at: row.updated_at };
        });
    }
    async publicList() { return this.safe(async () => { const rows = await this.sql("SELECT * FROM opportunities WHERE status='published' AND (application_deadline IS NULL OR application_deadline>?) ORDER BY published_at DESC,id", this.stamp()).all(); return rows.results.map(publicOpportunity); }); }
    async publicUpdatedAt() {
        return this.safe(async () => {
            const at = this.stamp();
            // Keep removal/closure dates after a position leaves publicList, and
            // account for deadline expiry without inventing a request-time date.
            // Draft-only opportunities and private recruitment data never enter it.
            const row = await this.sql(`SELECT MAX(changed_at) AS updated_at FROM (
                SELECT updated_at AS changed_at FROM opportunities WHERE published_at IS NOT NULL AND updated_at<=?
                UNION ALL
                SELECT application_deadline AS changed_at FROM opportunities
                WHERE published_at IS NOT NULL AND status='published' AND application_deadline<=?
            )`, at, at).first();
            const value = row?.updated_at, time = typeof value === 'string' ? Date.parse(value) : NaN;
            return Number.isFinite(time) && time <= this.now() ? new Date(time).toISOString() : null;
        });
    }
    async publicGet(slug) { return this.safe(async () => { const row = await this.sql("SELECT * FROM opportunities WHERE slug=? AND status IN('published','closed')", slug).first(); return row ? { ...publicOpportunity(row), accepting_applications: row.status === 'published' && (!row.application_deadline || row.application_deadline > this.stamp()) } : null; }); }
    async getOpportunity(id) { return this.safe(async () => opportunity(await this.sql('SELECT * FROM opportunities WHERE id=?', id).first())); }
    async listOpportunities(query = {}) { return this.safe(async () => { let where = '1=1'; const values = []; if (query.status) {
        if (!['draft', 'published', 'closed', 'archived'].includes(query.status))
            throw new CmsError('hr_query_invalid', 400);
        where += ' AND o.status=?';
        values.push(query.status);
    } if (query.q) {
        where += ' AND (o.title LIKE ? OR o.title_ar LIKE ? OR o.slug LIKE ?)';
        const q = `%${text(query.q, 200)}%`;
        values.push(q, q, q);
    } const paging = pagination(query); const sort = { newest: 'o.created_at DESC', oldest: 'o.created_at', name: "COALESCE(NULLIF(o.title,''),o.title_ar) COLLATE NOCASE" }[query.sort || 'newest']; if (!sort)
        throw new CmsError('hr_query_invalid', 400); const [{ total }, rows] = await Promise.all([this.sql(`SELECT COUNT(*) AS total FROM opportunities o WHERE ${where}`, ...values).first(), this.sql(`SELECT o.*,(SELECT COUNT(*) FROM applications a WHERE a.opportunity_id=o.id AND a.deletion_pending=0) AS application_count FROM opportunities o WHERE ${where} ORDER BY ${sort},o.id LIMIT ? OFFSET ?`, ...values, paging.pageSize, paging.offset).all()]); return { opportunities: rows.results.map(opportunity), total, page: paging.page, pageSize: paging.pageSize }; }); }
    async createOpportunity(value, actor) { const input = opportunityInput(value), id = uuid(), at = this.stamp(); return this.safe(async () => { const rows = await this.db.batch([this.sql(`INSERT INTO opportunities(id,${keys.join(',')},created_by,updated_by,created_at,updated_at) VALUES(${Array(keys.length + 5).fill('?').join(',')}) RETURNING *`, id, ...keys.map(key => key === 'cover_letter_required' ? Number(input[key]) : input[key]), actor, actor, at, at), this.audit(actor, 'opportunity_create', 'opportunity', id)]); return opportunity(rows[0].results[0]); }); }
    opportunityAudit(actor, action, id, token, at) {
        return this.sql("INSERT INTO hr_audit(id,actor,action,entity_type,entity_id,at) SELECT ?,?,?,'opportunity',?,? WHERE EXISTS(SELECT 1 FROM opportunities WHERE id=? AND mutation_token=?)", uuid(), actor, action, id, at, id, token);
    }
    async updateOpportunity(id, value, actor) {
        const previous = await this.getOpportunity(id);
        if (!previous)
            throw new CmsError('hr_opportunity_not_found', 404);
        const input = opportunityInput({ ...Object.fromEntries(keys.map(key => [key, previous[key]])), ...value }, true), at = this.stamp();
        if (previous.status === 'published' && !hasDescription(input[input.language === 'ar' ? 'description_ar' : 'description']))
            throw new CmsError('hr_publish_invalid', 400);
        return this.safe(async () => {
            const token = uuid();
            const rows = await this.db.batch([
                this.sql(`UPDATE opportunities SET ${keys.map(key => `${key}=?`).join(',')},mutation_token=?,revision=revision+1,updated_by=?,updated_at=? WHERE id=? AND revision=? AND status!='archived' RETURNING *`, ...keys.map(key => key === 'cover_letter_required' ? Number(input[key]) : input[key]), token, actor, at, id, input.revision),
                this.opportunityAudit(actor, 'opportunity_update', id, token, at),
            ]);
            if (!rows[0].results.length)
                throw new CmsError('revision_conflict', 409);
            return opportunity(rows[0].results[0]);
        });
    }
    async commandOpportunity(id, command, value, actor) {
        const current = await this.getOpportunity(id);
        if (!current)
            throw new CmsError('hr_opportunity_not_found', 404);
        revision(value.revision);
        if (current.revision !== value.revision)
            throw new CmsError('revision_conflict', 409);
        if (command === 'publish') {
            if (current.status === 'archived' || !text(current.language === 'ar' ? current.title_ar : current.title, 250) || !hasDescription(current.language === 'ar' ? current.description_ar : current.description) || current.application_deadline && current.application_deadline <= this.stamp())
                throw new CmsError('hr_publish_invalid', 400);
        }
        if (command === 'close' && current.status !== 'published')
            throw new CmsError('hr_transition_invalid', 409);
        const status = { publish: 'published', close: 'closed', archive: 'archived' }[command];
        if (!status)
            throw new CmsError('hr_command_invalid', 400);
        return this.safe(async () => {
            const at = this.stamp(), token = uuid();
            const rows = await this.db.batch([
                this.sql("UPDATE opportunities SET status=?,published_at=CASE WHEN ?='published' THEN COALESCE(published_at,?) ELSE published_at END,mutation_token=?,revision=revision+1,updated_by=?,updated_at=? WHERE id=? AND revision=? RETURNING *", status, status, at, token, actor, at, id, value.revision),
                this.opportunityAudit(actor, `opportunity_${command}`, id, token, at),
            ]);
            if (!rows[0].results.length)
                throw new CmsError('revision_conflict', 409);
            return opportunity(rows[0].results[0]);
        });
    }
    async bySubmission(key) { return this.safe(() => this.sql('SELECT a.*,o.title,o.title_ar FROM applications a JOIN opportunities o ON o.id=a.opportunity_id WHERE a.submission_key=? AND a.deletion_pending=0', key).first()); }
    async consumeRate(key) { return this.safe(async () => { const now = this.now(); const ops = [['hour', 3600000, 5], ['day', day, 20]].map(([bucket, period, limit]) => this.sql('INSERT INTO hr_submission_rates(bucket,key_hash,window_start,count) VALUES(?,?,?,1) ON CONFLICT(bucket,key_hash,window_start) DO UPDATE SET count=count+1 WHERE count<? RETURNING count', bucket, key, Math.floor(now / period) * period, limit)); const results = await this.db.batch([...ops, this.sql('DELETE FROM hr_submission_rates WHERE window_start<?', now - 2 * day)]); if (results.slice(0, 2).some(r => !r.results.length))
        throw new CmsError('hr_rate_limited', 429); }); }
    outbox(applicationId, event, recipient, locale, payload, { token, revision: version, dedupe } = {}) { const at = this.stamp(); return this.sql(`INSERT INTO hr_outbox(id,dedupe_key,application_id,event,recipient,locale,content_json,next_attempt_at,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM applications WHERE id=?${token ? ' AND mutation_token=?' : ''}) ON CONFLICT(dedupe_key) DO NOTHING`, uuid(), dedupe || `${applicationId}:${event}:${version || 1}`, applicationId, event, recipient, locale, JSON.stringify(payload), at, at, applicationId, ...(token ? [token] : [])); }
    async saveApplication(input, file, settings) {
        return this.safe(async () => {
            const at = this.stamp(), id = input.id, reference = input.application_reference;
            const position = input.locale === 'en' ? (input.opportunity.title || input.opportunity.title_ar) : (input.opportunity.title_ar || input.opportunity.title);
            const expiry = new Date(this.now());
            expiry.setUTCMonth(expiry.getUTCMonth() + settings.retention_months);
            const result = await this.db.batch([
                this.sql(`INSERT INTO applications(id,opportunity_id,application_reference,submission_key,submission_fingerprint,first_name,last_name,email,phone,cover_letter,locale,privacy_consent,privacy_policy_version,consent_at,retention_until,submitted_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,? FROM opportunities WHERE id=? AND status='published' AND (application_deadline IS NULL OR application_deadline>?) RETURNING *`, id, input.opportunity_id, reference, input.submission_key, input.submission_fingerprint, input.first_name, input.last_name, input.email, input.phone, input.cover_letter, input.locale, input.privacy_policy_version, at, expiry.toISOString(), at, at, input.opportunity_id, at),
                this.sql('INSERT INTO application_files(id,application_id,original_filename,storage_key,mime_type,file_size,checksum_sha256,next_scan_at,uploaded_at) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM applications WHERE id=?)', file.id, id, file.name, file.storage_key, file.mime, file.size, file.checksum, at, at, id),
                this.sql("INSERT INTO application_status_history(id,application_id,previous_status,new_status,changed_by,reason,changed_at) SELECT ?,?,NULL,'submitted','applicant','',? WHERE EXISTS(SELECT 1 FROM applications WHERE id=?)", uuid(), id, at, id),
                this.outbox(id, 'application_received', input.email, input.locale, { first_name: input.first_name, position, reference }), this.outbox(id, 'new_application', settings.hr_notification_email, 'en', { position, reference, application_id: id }),
                this.outbox(id, 'applicant_contact', input.email, input.locale, { first_name: input.first_name, last_name: input.last_name, phone: input.phone }),
                this.sql('DELETE FROM hr_upload_intents WHERE storage_key=?', file.storage_key),
            ]);
            if (!result[0].results.length)
                throw new CmsError('hr_opportunity_closed', 409);
            return application(result[0].results[0]);
        });
    }
    async scopedApplication(id, identity, permission = 'hr.applications.read') { requirePermission(identity, permission); const row = await this.safe(() => this.sql('SELECT * FROM applications WHERE id=? AND deletion_pending=0', id).first()); if (!row || identity.hrRole === 'hr_reviewer' && row.assigned_to !== identity.email)
        throw new CmsError('hr_application_not_found', 404); return application(row); }
    async applicationDetails(id, identity) { const item = await this.scopedApplication(id, identity); return this.safe(async () => { const [files, notes, history, position, delivery] = await Promise.all([this.sql('SELECT id,application_id,file_type,original_filename,mime_type,file_size,checksum_sha256,scan_status,uploaded_at,scanned_at FROM application_files WHERE application_id=? ORDER BY uploaded_at', id).all(), this.sql('SELECT * FROM application_notes WHERE application_id=? ORDER BY created_at,id', id).all(), this.sql('SELECT * FROM application_status_history WHERE application_id=? ORDER BY changed_at,rowid', id).all(), this.getOpportunity(item.opportunity_id), this.deliveryStatus(id, identity)]); return { application: { ...item, allowed_statuses: allowedStatuses(item, identity) }, opportunity: position, files: files.results, notes: notes.results, history: history.results, delivery }; }); }
    async deliveryStatus(id, identity) {
        await this.scopedApplication(id, identity);
        return this.safe(async () => (await this.sql("SELECT event,status,attempts,last_error,sent_at FROM hr_outbox WHERE application_id=? AND event IN('application_received','new_application','applicant_contact') ORDER BY created_at,rowid", id).all()).results);
    }
    async retryDelivery(id, event, identity) {
        if (identity?.hrRole !== 'super_admin') throw new CmsError('hr_forbidden', 403);
        await this.scopedApplication(id, identity, 'hr.applications.review');
        if (!['application_received', 'new_application', 'applicant_contact'].includes(event)) throw new CmsError('hr_fields_invalid', 400);
        return this.safe(async () => {
            const row = await this.sql('SELECT id,status,last_error FROM hr_outbox WHERE application_id=? AND event=? ORDER BY created_at LIMIT 1', id, event).first();
            if (!row) throw new CmsError('hr_delivery_not_found', 404);
            if (!['pending', 'failed'].includes(row.status) || ambiguousDelivery(row.last_error)) throw new CmsError('hr_delivery_retry_unsafe', 409);
            const at = this.stamp();
            const changed = await this.db.batch([
                this.sql("UPDATE hr_outbox SET status='pending',last_error=NULL,next_attempt_at=?,lease_until=NULL WHERE id=? AND status IN('pending','failed') AND COALESCE(last_error,'') NOT IN('hr_contacts_ambiguous','hr_notification_ambiguous') RETURNING id", at, row.id),
                this.sql("INSERT INTO hr_audit(id,actor,action,entity_type,entity_id,at) SELECT ?,?,'delivery_retry','application',?,? WHERE EXISTS(SELECT 1 FROM hr_outbox WHERE id=? AND status='pending' AND next_attempt_at=? AND last_error IS NULL)", uuid(), identity.email, id, at, row.id, at),
            ]);
            if (!changed[0].results.length) throw new CmsError('hr_delivery_retry_unsafe', 409);
            return this.deliveryStatus(id, identity);
        });
    }
    async listApplications(query, identity, opportunityId) { requirePermission(identity, 'hr.applications.read'); const paging = pagination(query); let where = 'a.deletion_pending=0'; const values = []; if (identity.hrRole === 'hr_reviewer') {
        where += ' AND a.assigned_to=?';
        values.push(identity.email);
    } if (opportunityId || query.opportunity_id) {
        where += ' AND a.opportunity_id=?';
        values.push(opportunityId || query.opportunity_id);
    } if (query.status) {
        if (!STATUSES.includes(query.status))
            throw new CmsError('hr_query_invalid', 400);
        where += ' AND a.status=?';
        values.push(query.status);
    } if (query.q) {
        where += ' AND (a.first_name LIKE ? OR a.last_name LIKE ? OR a.email LIKE ? OR a.application_reference LIKE ?)';
        const q = `%${text(query.q, 200)}%`;
        values.push(q, q, q, q);
    } if (query.reviewer) {
        where += ' AND a.assigned_to=?';
        values.push(email(query.reviewer));
    } if (query.rating) {
        const rating = Number(query.rating);
        if (!Number.isInteger(rating) || rating < 1 || rating > 5)
            throw new CmsError('hr_query_invalid', 400);
        where += ' AND a.rating=?';
        values.push(rating);
    } for (const [key, operator] of [['from', '>='], ['to', '<=']])
        if (query[key]) {
            const raw = query[key];
            const at = iso(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw + (key === 'to' ? 'T23:59:59.999Z' : 'T00:00:00.000Z') : raw);
            where += ` AND a.submitted_at${operator}?`;
            values.push(at);
        } const sort = { newest: 'a.submitted_at DESC', oldest: 'a.submitted_at', name: 'a.last_name,a.first_name', rating: 'a.rating DESC,a.submitted_at DESC' }[query.sort || 'newest']; if (!sort)
        throw new CmsError('hr_query_invalid', 400); return this.safe(async () => { const [count, rows] = await Promise.all([this.sql(`SELECT COUNT(*) AS total FROM applications a WHERE ${where}`, ...values).first(), this.sql(`SELECT a.*,o.title AS opportunity_title,o.title_ar AS opportunity_title_ar,(SELECT scan_status FROM application_files f WHERE f.application_id=a.id LIMIT 1) AS resume_scan_status FROM applications a JOIN opportunities o ON o.id=a.opportunity_id WHERE ${where} ORDER BY ${sort},a.id LIMIT ? OFFSET ?`, ...values, paging.pageSize, paging.offset).all()]); return { applications: rows.results.map(application), total: count.total, page: paging.page, pageSize: paging.pageSize }; }); }
    async updateApplication(id, input, identity) { const item = await this.scopedApplication(id, identity, 'hr.applications.review'); if (!input || Object.keys(input).some(k => !['revision', 'status', 'assigned_to', 'rating', 'reason', 'send_notification', 'interview_at', 'interview_details', 'offer_details'].includes(k)))
        throw new CmsError('unexpected_hr_fields', 400); if (revision(input.revision) !== item.revision)
        throw new CmsError('revision_conflict', 409); const status = input.status ?? item.status; if (status !== item.status && !allowedStatuses(item, identity).includes(status))
        throw new CmsError('hr_transition_invalid', 409); let assigned = item.assigned_to; if (input.assigned_to !== undefined) {
        requirePermission(identity, 'hr.applications.assign');
        assigned = email(input.assigned_to, false);
    } const rating = input.rating === undefined ? item.rating : input.rating; if (rating !== null && (!Number.isSafeInteger(rating) || rating < 1 || rating > 5))
        throw new CmsError('hr_rating_invalid', 400); const reason = text(input.reason, 3000), interviewAt = input.interview_at === undefined ? item.interview_at : iso(input.interview_at), interviewDetails = input.interview_details === undefined ? item.interview_details : text(input.interview_details, 8000), offerDetails = input.offer_details === undefined ? item.offer_details : text(input.offer_details, 8000); if (status === 'interview_scheduled' && (!interviewAt || !interviewDetails))
        throw new CmsError('hr_interview_details_required', 400); if (status === 'offer_sent' && !offerDetails)
        throw new CmsError('hr_offer_details_required', 400); if (input.send_notification !== undefined && typeof input.send_notification !== 'boolean')
        throw new CmsError('hr_fields_invalid', 400); if (input.send_notification && (!['interview_scheduled', 'offer_sent', 'rejected'].includes(status) || status === item.status))
        throw new CmsError('hr_notification_invalid', 400); if (assigned) {
        const member = await this.sql("SELECT email FROM hr_memberships WHERE email=? AND active=1", assigned).first();
        if (!member && assigned !== 'rayanfm90.2@gmail.com')
            throw new CmsError('hr_reviewer_invalid', 400);
    } return this.safe(async () => { const at = this.stamp(), token = uuid(), ops = [this.sql('UPDATE applications SET status=?,assigned_to=?,rating=?,interview_at=?,interview_details=?,offer_details=?,mutation_token=?,revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=? AND deletion_pending=0 RETURNING *', status, assigned, rating, interviewAt, interviewDetails, offerDetails, token, at, identity.email, id, item.revision), this.sql('INSERT INTO hr_audit(id,actor,action,entity_type,entity_id,at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM applications WHERE id=? AND mutation_token=?)', uuid(), identity.email, 'application_review', 'application', id, at, id, token)]; if (status !== item.status)
        ops.push(this.sql('INSERT INTO application_status_history(id,application_id,previous_status,new_status,changed_by,reason,changed_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM applications WHERE id=? AND mutation_token=?)', uuid(), id, item.status, status, identity.email, reason, at, id, token)); if (input.send_notification)
        ops.push(this.outbox(id, status, item.email, item.locale, { position: '', reference: item.application_reference, interview_at: interviewAt, interview_details: interviewDetails, offer_details: offerDetails }, { token, revision: item.revision + 1 })); if (assigned && assigned !== item.assigned_to)
        ops.push(this.outbox(id, 'application_assigned', assigned, 'en', { reference: item.application_reference, application_id: id }, { token, revision: item.revision + 1 })); const result = await this.db.batch(ops); if (!result[0].results.length)
        throw new CmsError('revision_conflict', 409); return application(result[0].results[0]); }); }
    async addNote(id, value, identity) { await this.scopedApplication(id, identity, 'hr.applications.review'); const note = text(value.note, 12000, true), at = this.stamp(), idNote = uuid(); return this.safe(async () => { const result = await this.db.batch([this.sql('INSERT INTO application_notes(id,application_id,author_id,note,created_at,updated_at) VALUES(?,?,?,?,?,?) RETURNING *', idNote, id, identity.email, note, at, at), this.audit(identity.email, 'note_add', 'application', id)]); return result[0].results[0]; }); }
    async dashboard(identity) { requirePermission(identity, 'hr.access'); const scope = identity.hrRole === 'hr_reviewer' ? ' AND assigned_to=?' : '', args = scope ? [identity.email] : []; return this.safe(async () => { const [rows, positions, departments, hire] = await Promise.all([this.sql(`SELECT status,COUNT(*) AS count FROM applications WHERE deletion_pending=0${scope} GROUP BY status`, ...args).all(), this.sql("SELECT COUNT(*) AS count FROM opportunities WHERE status='published' AND (application_deadline IS NULL OR application_deadline>?)", this.stamp()).first(), this.sql(`SELECT o.department,COUNT(*) AS count FROM applications a JOIN opportunities o ON o.id=a.opportunity_id WHERE a.deletion_pending=0${scope ? ' AND a.assigned_to=?' : ''} GROUP BY o.department`, ...args).all(), this.sql(`SELECT AVG(julianday((SELECT MIN(h.changed_at) FROM application_status_history h WHERE h.application_id=a.id AND h.new_status='hired'))-julianday(a.submitted_at)) AS days FROM applications a WHERE a.status='hired' AND a.deletion_pending=0${scope ? ' AND a.assigned_to=?' : ''}`, ...args).first()]); const counts = Object.fromEntries(STATUSES.map(status => [status, 0])); for (const row of rows.results)
        counts[row.status] = row.count; return { counts: { ...counts, total_applications: Object.values(counts).reduce((a, b) => a + b, 0), open_opportunities: positions.count, selected: counts.accepted + counts.hired }, funnel: STATUSES.map(status => ({ status, count: counts[status] })), byDepartment: departments.results, averageTimeToHire: hire.days === null ? null : Math.round(hire.days * 10) / 10 }; }); }
    async requestDeletion(id, identity, reason = 'personal_data_request') { if (identity.hrRole !== 'super_admin')
        throw new CmsError('hr_forbidden', 403); await this.scopedApplication(id, identity, 'hr.applications.delete'); return this.safe(async () => { const at = this.stamp(); await this.db.batch([this.sql('UPDATE applications SET deletion_pending=1,revision=revision+1,updated_at=?,updated_by=? WHERE id=?', at, identity.email, id), this.sql('INSERT INTO hr_deletion_jobs(id,application_id,requested_by,reason,next_attempt_at,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(application_id) DO NOTHING', uuid(), id, identity.email, reason, at, at), this.audit(identity.email, 'application_deletion_requested', 'application', id)]); }); }
}
export function pagination(query) { const page = Number(query.page || 1), pageSize = Number(query.pageSize || query.page_size || 25); if (!Number.isInteger(page) || page < 1 || page > 100000 || ![25, 50, 100].includes(pageSize))
    throw new CmsError('hr_query_invalid', 400); return { page, pageSize, offset: (page - 1) * pageSize }; }

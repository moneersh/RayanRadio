import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { HrStore } from '../../../server/cms/hr/store.mjs';
import { createHrApi, publicSettings } from '../../../server/cms/hr/api.mjs';
import { processHrJobs } from '../../../server/cms/hr/jobs.mjs';
import { richText, validateResume, opportunityInput } from '../../../server/cms/hr/validation.mjs';
const { Blob, File, FormData } = globalThis;
const admin = { email: 'rayanfm90.2@gmail.com', sub: 'manager', hrRole: 'super_admin', permissions: new Set() };
const all = ['hr.access', 'hr.opportunities.read', 'hr.applications.read', 'hr.applications.review', 'hr.files.download'];
const reviewer = { email: 'reviewer@example.com', sub: 'reviewer', hrRole: 'hr_reviewer', permissions: new Set(all) };
const opportunity = { title: 'Radio presenter', title_ar: 'مقدم برامج', description: '<p>Tell meaningful stories.</p>', description_ar: '<p>قدّم برامج إذاعة الريان.</p>', slug: 'radio-presenter', department: 'Programs', opportunity_type: 'employment', employment_type: 'part_time', work_arrangement: 'remote', location: '', location_ar: '', responsibilities: '<ul><li>Present programs.</li></ul>', responsibilities_ar: '', qualifications: '', qualifications_ar: '', vacancies: 1, cover_letter_required: true, language: 'ar', application_deadline: null };
function d1(db) { const statement = (sql, args = []) => ({ bind: (...next) => statement(sql, next), async first() { return db.prepare(sql).get(...args) || null; }, async all() { return { success: true, results: db.prepare(sql).all(...args) }; }, async run() { return { success: true, results: [], meta: { changes: db.prepare(sql).run(...args).changes } }; } }); return { prepare: sql => statement(sql), async batch(statements) { db.exec('BEGIN'); try {
        const result = [];
        for (const item of statements)
            result.push(await item.all());
        db.exec('COMMIT');
        return result;
    }
    catch (error) {
        db.exec('ROLLBACK');
        throw error;
    } } }; }
function bucket() { const objects = new Map(); return { objects, async put(key, data, options) { objects.set(key, { bytes: new Uint8Array(data), options }); }, async get(key) { const record = objects.get(key); return record ? { size: record.bytes.length, body: new Blob([record.bytes]).stream(), arrayBuffer: async () => record.bytes.buffer } : null; }, async delete(key) { objects.delete(key); } }; }
async function fixture(t) { const db = new DatabaseSync(':memory:'); db.exec('PRAGMA foreign_keys=ON'); db.exec(readFileSync(new URL('../../../deployment/cms/migrations/0019_hr.sql', import.meta.url), 'utf8')); let now = Date.UTC(2026, 11, 11, 12); const env = { CMS_DB: d1(db), HR_FILES: bucket(), HR_TURNSTILE_SECRET: 'test-secret', HR_TURNSTILE_SITE_KEY: 'site-key', HR_RATE_SECRET: 'private-rate-key' }; const store = new HrStore(env.CMS_DB, { now: () => now }); const api = createHrApi({ now: () => now, fetchImpl: async () => Response.json({ success: true, hostname: 'rayanfm.net', action: 'careers_apply' }) }); t.after(() => db.close()); return { db, store, env, api, setNow: value => { now = value; } }; }
async function open(f, overrides = {}) { const draft = await f.store.createOpportunity({ ...opportunity, ...overrides }, admin.email); const published = await f.store.commandOpportunity(draft.id, 'publish', { revision: draft.revision }, admin.email); const settings = await f.store.settings(); delete settings.updated_at; await f.store.saveSettings({ ...settings, accepting_applications: true }, admin.email); return published; }
const resume = () => new File(['%PDF-1.7\nValid document text\n%%EOF'], 'resume.pdf', { type: 'application/pdf' });
function submission(slug = 'radio-presenter', fields = {}, file = resume()) { const data = new FormData(); for (const [key, value] of Object.entries({ first_name: 'أحمد', last_name: 'حسن', email: 'applicant@example.com', phone: '', cover_letter: 'أود الانضمام إلى الإذاعة.', privacy_consent: 'true', privacy_policy_version: '2026-12-11-v1', submission_key: crypto.randomUUID(), turnstile_token: 'test-challenge-token', locale: 'ar', ...fields }))
    data.append(key, value); data.append('resume', file); return new Request(`https://rayanfm.net/api/careers/${slug}/apply`, { method: 'POST', headers: { Origin: 'https://rayanfm.net', 'CF-Connecting-IP': '192.0.2.20' }, body: data }); }
test('migration starts empty, published opportunities appear immediately and close/archive preserve applications', async (t) => { const f = await fixture(t); assert.deepEqual(await f.store.publicList(), []); const draft = await f.store.createOpportunity(opportunity, admin.email); assert.equal((await f.store.publicGet(draft.slug)), null); const published = await f.store.commandOpportunity(draft.id, 'publish', { revision: 1 }, admin.email); assert.equal((await f.store.publicList()).length, 1); assert.equal((await f.store.publicGet(draft.slug)).accepting_applications, true); assert.equal((await f.store.publicList())[0].created_by, undefined); const closed = await f.store.commandOpportunity(draft.id, 'close', { revision: published.revision }, admin.email); assert.deepEqual(await f.store.publicList(), []); assert.equal((await f.store.publicGet(draft.slug)).accepting_applications, false); await f.store.commandOpportunity(draft.id, 'archive', { revision: closed.revision }, admin.email); assert.equal(await f.store.publicGet(draft.slug), null); });
test('public Careers freshness tracks publishing, edits, removals and elapsed deadlines without private changes or request-time dates', async t => {
    const f = await fixture(t), start = Date.UTC(2026, 11, 11, 12), hour = 3600000;
    const at = hours => { f.setNow(start + hours * hour); return new Date(start + hours * hour).toISOString(); };
    assert.equal(await f.store.publicUpdatedAt(), null);
    let position = await f.store.createOpportunity(opportunity, admin.email);
    at(1);
    position = await f.store.updateOpportunity(position.id, { revision: position.revision, title: 'Private draft edit' }, admin.email);
    const settings = await f.store.settings(); delete settings.updated_at;
    await f.store.saveSettings({ ...settings, accepting_applications: true }, admin.email);
    assert.equal(await f.store.publicUpdatedAt(), null, 'Draft saves and recruitment settings are not public publication dates');
    const publishedAt = at(2);
    position = await f.store.commandOpportunity(position.id, 'publish', { revision: position.revision }, admin.email);
    assert.equal(await f.store.publicUpdatedAt(), publishedAt);
    const editedAt = at(3);
    position = await f.store.updateOpportunity(position.id, { revision: position.revision, title: 'Current presenter opportunity' }, admin.email);
    assert.equal(await f.store.publicUpdatedAt(), editedAt);
    at(4);
    await f.api.handlePublic(submission(), f.env);
    const applicant = f.db.prepare('SELECT id,revision FROM applications').get();
    await f.store.updateApplication(applicant.id, { revision: applicant.revision, rating: 4 }, admin);
    assert.equal(await f.store.publicUpdatedAt(), editedAt, 'Applicant submission and review never advance public content freshness');
    const newestAt = at(5);
    let newest = await f.store.createOpportunity({ ...opportunity, slug: 'newest-position' }, admin.email);
    newest = await f.store.commandOpportunity(newest.id, 'publish', { revision: newest.revision }, admin.email);
    assert.equal(await f.store.publicUpdatedAt(), newestAt);
    const closedAt = at(6);
    newest = await f.store.commandOpportunity(newest.id, 'close', { revision: newest.revision }, admin.email);
    assert.equal((await f.store.publicList()).length, 1);
    assert.equal(await f.store.publicUpdatedAt(), closedAt, 'Removing the newest public item must not regress archive freshness');
    const archivedAt = at(7);
    await f.store.commandOpportunity(newest.id, 'archive', { revision: newest.revision }, admin.email);
    assert.equal(await f.store.publicUpdatedAt(), archivedAt);
    const deadline = new Date(start + 10 * hour).toISOString(), deadlineSavedAt = at(8);
    await f.store.updateOpportunity(position.id, { revision: position.revision, application_deadline: deadline }, admin.email);
    assert.equal(await f.store.publicUpdatedAt(), deadlineSavedAt, 'A future deadline is not a future lastmod');
    at(9);
    assert.equal(await f.store.publicUpdatedAt(), deadlineSavedAt);
    at(10);
    assert.deepEqual(await f.store.publicList(), []);
    assert.equal(await f.store.publicUpdatedAt(), deadline, 'The elapsed public deadline is the actual archive change time');
    at(11);
    assert.equal(await f.store.publicUpdatedAt(), deadline, 'Reading unchanged content does not fabricate a new modification time');
    at(12);
    const neverPublished = await f.store.createOpportunity({ ...opportunity, slug: 'private-draft' }, admin.email);
    at(13);
    await f.store.commandOpportunity(neverPublished.id, 'archive', { revision: neverPublished.revision }, admin.email);
    assert.equal(await f.store.publicUpdatedAt(), deadline, 'Archiving a never-published draft is private');
});
test('submissions privately quarantine validated CVs, record consent and history, and queue notifications without an email provider', async (t) => { const f = await fixture(t); const pos = await open(f); const r = await f.api.handlePublic(submission(), f.env); assert.equal(r.status, 200); const body = await r.json(); assert.equal(body.success, true); assert.match(body.application_reference, /^RFM-2026-[A-F0-9]{12}$/); assert.deepEqual(Object.keys(body).sort(), ['application_reference', 'position', 'status', 'success']); const app = f.db.prepare('SELECT * FROM applications').get(); assert.equal(app.opportunity_id, pos.id); assert.equal(app.privacy_consent, 1); assert.equal(app.email, 'applicant@example.com'); const file = f.db.prepare('SELECT * FROM application_files').get(); assert.equal(file.scan_status, 'pending'); assert.equal(f.env.HR_FILES.objects.size, 1); assert.match(file.storage_key, new RegExp(`^opportunities/${pos.id}/${app.id}/resume-`)); assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM hr_outbox').get().n, 3); assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM application_status_history').get().n, 1); assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM hr_upload_intents').get().n, 0); await assert.rejects(f.api.handleAdmin(new Request(`https://admin.rayanfm.net/api/admin/hr/files/${file.id}/download`), f.env, admin), { code: 'hr_resume_quarantined', status: 423 }); });
test('idempotent retries return the same reference, reject changed data, and never save duplicate CVs', async (t) => { const f = await fixture(t); await open(f); const key = crypto.randomUUID(); const first = await (await f.api.handlePublic(submission('radio-presenter', { submission_key: key }), f.env)).json(); const second = await (await f.api.handlePublic(submission('radio-presenter', { submission_key: key }), f.env)).json(); assert.deepEqual(second, first); assert.equal(f.env.HR_FILES.objects.size, 1); assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM applications').get().n, 1); await assert.rejects(f.api.handlePublic(submission('radio-presenter', { submission_key: key, email: 'different@example.com' }), f.env), { code: 'hr_submission_conflict' }); });
test('missing private R2, missing verification, no consent, stale privacy and closed deadlines fail before saving personal data', async (t) => { const f = await fixture(t); await open(f); for (const env of [{ ...f.env, HR_FILES: undefined }, { ...f.env, HR_TURNSTILE_SECRET: '' }]) {
    assert.equal(publicSettings(await f.store.settings(), env).accepting_applications, false);
    await assert.rejects(f.api.handlePublic(submission(), env), { code: 'hr_applications_unavailable' });
} await assert.rejects(f.api.handlePublic(submission('radio-presenter', { privacy_consent: 'false' }), f.env), { code: 'hr_consent_or_key_invalid' }); await assert.rejects(f.api.handlePublic(submission('radio-presenter', { privacy_policy_version: 'old' }), f.env), { code: 'hr_privacy_version_changed' }); const pos = (await f.store.publicList())[0]; await f.store.commandOpportunity(pos.id, 'close', { revision: pos.revision }, admin.email); await assert.rejects(f.api.handlePublic(submission(), f.env), { code: 'hr_opportunity_closed' }); assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM applications').get().n, 0); assert.equal(f.env.HR_FILES.objects.size, 0); });
test('Turnstile hostname/action, origin, multipart duplicates and hashed rate limits reject abuse without retaining raw IP addresses', async (t) => { const f = await fixture(t); await open(f); const rejected = createHrApi({ fetchImpl: async () => Response.json({ success: true, hostname: 'attacker.example', action: 'careers_apply' }) }); await assert.rejects(rejected.handlePublic(submission(), f.env), { code: 'hr_verification_failed' }); const request = submission(); const hostile = new Request(request, { headers: { ...Object.fromEntries(request.headers), Origin: 'https://attacker.example' } }); await assert.rejects(f.api.handlePublic(hostile, f.env), { code: 'hr_origin_forbidden' }); const token = await f.store.sql('SELECT key_hash FROM hr_submission_rates LIMIT 1').first(); assert.match(token.key_hash, /^[0-9a-f]{64}$/); assert.ok(!JSON.stringify(f.db.prepare('SELECT * FROM hr_submission_rates').all()).includes('192.0.2.20')); for (let i = 0; i < 5; i++)
    await f.api.handlePublic(submission(), f.env); await assert.rejects(f.api.handlePublic(submission(), f.env), { code: 'hr_rate_limited' }); });
test('assigned reviewers see and review only their applicants; hiring, assignment, exports, settings and deletion stay restricted', async (t) => { const f = await fixture(t); await open(f); await f.api.handlePublic(submission(), f.env); let item = f.db.prepare('SELECT * FROM applications').get(); await assert.rejects(f.store.applicationDetails(item.id, reviewer), { code: 'hr_application_not_found' }); f.db.prepare('INSERT INTO hr_memberships(email,role,updated_at,updated_by) VALUES(?,?,?,?)').run(reviewer.email, 'hr_reviewer', f.store.stamp(), admin.email); await f.store.updateApplication(item.id, { revision: item.revision, assigned_to: reviewer.email }, admin); item = f.db.prepare('SELECT * FROM applications').get(); assert.equal((await f.store.listApplications({}, reviewer)).total, 1); const reviewed = await f.store.updateApplication(item.id, { revision: item.revision, status: 'under_review', rating: 4, reason: 'Human review' }, reviewer); assert.equal(reviewed.status, 'under_review'); assert.equal(reviewed.rating, 4); await f.store.addNote(item.id, { note: 'Confidential human note' }, reviewer); assert.equal((await f.store.applicationDetails(item.id, reviewer)).notes.length, 1); await assert.rejects(f.store.updateApplication(item.id, { revision: reviewed.revision, assigned_to: '' }, reviewer), { code: 'hr_forbidden' }); await assert.rejects(f.store.updateApplication(item.id, { revision: reviewed.revision, status: 'hired' }, reviewer), { code: 'hr_transition_invalid' }); await assert.rejects(f.api.handleAdmin(new Request(`https://admin.rayanfm.net/api/admin/hr/opportunities/${item.opportunity_id}/export`), f.env, reviewer), { code: 'hr_forbidden' }); await assert.rejects(f.store.requestDeletion(item.id, reviewer), { code: 'hr_forbidden' }); const details = await f.store.applicationDetails(item.id, reviewer); assert.equal(details.history.length, 2); assert.equal(details.history.find(item => item.new_status === 'under_review').changed_by, reviewer.email); });
test('document signature validation rejects renamed binaries and archives, while plain text, PDF and RTF pass only as quarantined formats', async () => { for (const file of [new File(['MZ executable'], 'cv.pdf', { type: 'application/pdf' }), new File(['hello'], 'cv.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), new File(['a\u0000b'], 'cv.txt', { type: 'text/plain' }), new File(['%PDF-1.7\n%%EOF'], 'cv.pdf.exe', { type: 'application/pdf' })])
    await assert.rejects(validateResume(file)); for (const file of [resume(), new File(['This is a CV.'], 'resume.txt', { type: 'text/plain' }), new File(['{\\rtf1\\ansi Resume}'], 'resume.rtf', { type: 'application/rtf' })]) {
    const result = await validateResume(file);
    assert.equal(result.size, file.size);
    assert.match(result.checksum, /^[a-f0-9]{64}$/);
} });
test('rich text keeps editorial formatting but cannot emit scripts, event handlers, styling, images or unsafe links', () => { const input = '<p onclick="evil()">Hello <strong>world</strong><img src=x onerror=evil()><a href="javascript:evil()">click</a><script>alert(1)</script></p>'; const result = richText(input); assert.match(result, /<p>Hello <strong>world<\/strong>/); assert.doesNotMatch(result, /<(?:img|script)\b|onclick=|href="javascript:/); assert.equal(richText(result), result); assert.match(richText('<a href="https://rayanfm.net/careers/" onclick="x">Careers</a>'), /href="https:\/\/rayanfm.net\/careers\/" rel="noopener noreferrer"/); assert.throws(() => opportunityInput({ ...opportunity, slug: '../private' })); });
test('a private scanner with matching checksum is required before secure downloads and download audits', async (t) => { const f = await fixture(t); await open(f); await f.api.handlePublic(submission(), f.env); const file = f.db.prepare('SELECT * FROM application_files').get(); await processHrJobs(f.store, f.env); assert.equal(f.db.prepare('SELECT scan_status FROM application_files').get().scan_status, 'pending'); f.env.HR_SCANNER = { fetch: async (request) => { assert.equal(new URL(request.url).hostname, 'hr-scanner.internal'); assert.equal(request.headers.get('Authorization'), null); return Response.json({ status: 'clean', sha256: file.checksum_sha256 }); } }; await processHrJobs(f.store, f.env); assert.equal(f.db.prepare('SELECT scan_status FROM application_files').get().scan_status, 'clean'); const download = await f.api.handleAdmin(new Request(`https://admin.rayanfm.net/api/admin/hr/files/${file.id}/download`), f.env, admin); assert.equal(download.status, 200); assert.match(download.headers.get('Content-Disposition'), /^attachment;/); assert.equal(download.headers.get('Cache-Control'), 'private, no-store'); assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM hr_audit WHERE action='resume_download'").get().n, 1); });
test('email failures preserve accepted applications, retry through the durable outbox, and never attach resumes or cover letters', async (t) => { const f = await fixture(t); await open(f); await f.api.handlePublic(submission(), f.env); f.env.HR_EMAIL = { fetch: async () => new Response('provider unavailable', { status: 503 }) }; await processHrJobs(f.store, f.env); assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM applications').get().n, 1); assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM hr_outbox WHERE status='failed'").get().n, 2); f.setNow(Date.UTC(2026, 11, 11, 12, 5)); const observed = []; f.env.HR_EMAIL = { fetch: async (request) => { observed.push(await request.json()); return Response.json({ success: true }); } }; await processHrJobs(f.store, f.env); assert.equal(observed.length, 2); assert.ok(observed.every(x => !Object.keys(x).some(key => /resume|cover|attachment/i.test(key)))); assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM hr_outbox WHERE status='sent'").get().n, 2); });
test('personal data deletion retries private-object failures, immediately hides records, and eventually removes files and dependent data', async (t) => { const f = await fixture(t); await open(f); await f.api.handlePublic(submission(), f.env); const app = f.db.prepare('SELECT * FROM applications').get(); const remove = f.env.HR_FILES.delete; f.env.HR_FILES.delete = async () => { throw Error('R2 outage'); }; await f.store.requestDeletion(app.id, admin); const result = await f.api.scheduled(f.env); assert.equal(result.deleted, 0); assert.equal((await f.store.listApplications({}, admin)).total, 0); assert.equal(f.env.HR_FILES.objects.size, 1); assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM hr_deletion_jobs').get().n, 1); f.env.HR_FILES.delete = remove; f.setNow(Date.UTC(2026, 11, 11, 14)); await f.api.scheduled(f.env); assert.equal(f.env.HR_FILES.objects.size, 0); assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM applications').get().n, 0); assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM application_files').get().n, 0); assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM hr_outbox').get().n, 0); assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM hr_audit WHERE action='application_deleted'").get().n, 1); });
test('CSV export neutralizes formula injection, and closing does not erase existing applicants', async (t) => { const f = await fixture(t); const pos = await open(f); await f.api.handlePublic(submission('radio-presenter', { first_name: '=DANGEROUS()' }), f.env); const r = await f.api.handleAdmin(new Request(`https://admin.rayanfm.net/api/admin/hr/opportunities/${pos.id}/export`), f.env, admin); assert.match(await r.text(), /"'=DANGEROUS\(\)"/); await f.store.commandOpportunity(pos.id, 'close', { revision: pos.revision }, admin.email); assert.equal((await f.store.listApplications({}, admin, pos.id)).total, 1); });
test('CSV submission times use Damascus dates and historical offsets while storage and JSON retain UTC', async t => {
    const f = await fixture(t), pos = await open(f);
    await f.api.handlePublic(submission(), f.env);
    const application = f.db.prepare('SELECT id FROM applications').get();
    for (const [utc, damascus] of [
        ['2026-12-28T22:30:45.123Z', '2026-12-29T01:30:45.123+03:00'],
        ['2021-01-05T22:30:45.123Z', '2021-01-06T00:30:45.123+02:00'],
        ['2021-07-05T22:30:45.123Z', '2021-07-06T01:30:45.123+03:00'],
    ]) {
        f.db.prepare('UPDATE applications SET submitted_at=? WHERE id=?').run(utc, application.id);
        const result = await f.api.handleAdmin(new Request(`https://admin.rayanfm.net/api/admin/hr/opportunities/${pos.id}/export`), f.env, admin);
        assert.equal(result.headers.get('Content-Type'), 'text/csv; charset=utf-8');
        const rows = (await result.text()).split('\r\n');
        assert.ok(rows[0].endsWith('"submitted_at"'));
        assert.ok(rows[1].endsWith(`"${damascus}"`));
        assert.equal(Date.parse(damascus), Date.parse(utc));
        assert.equal(f.db.prepare('SELECT submitted_at FROM applications WHERE id=?').get(application.id).submitted_at, utc);
        const details = await f.api.handleAdmin(new Request(`https://admin.rayanfm.net/api/admin/hr/applications/${application.id}`), f.env, admin);
        assert.equal((await details.json()).application.submitted_at, utc);
    }
});

test('concurrent and stale settings saves retain the winner and audit only its successful mutation', async t => {
    const f = await fixture(t);
    const initial = await f.store.settings();
    delete initial.updated_at;
    // D1 serializes each batch as a transaction. Queue this SQLite adapter's
    // batches to model concurrent requests without nesting local transactions.
    let queued = Promise.resolve();
    const db = { ...f.env.CMS_DB, batch(statements) {
        const pending = queued.then(() => f.env.CMS_DB.batch(statements));
        queued = pending.catch(() => {});
        return pending;
    } };
    const store = new HrStore(db, { now: () => Date.UTC(2026, 11, 11, 12) });
    const attempts = await Promise.allSettled([
        store.saveSettings({ ...initial, retention_months: 13 }, admin.email),
        store.saveSettings({ ...initial, retention_months: 14 }, admin.email),
    ]);
    assert.equal(attempts[0].status, 'fulfilled');
    assert.equal(attempts[1].status, 'rejected');
    assert.equal(attempts[1].reason.code, 'revision_conflict');
    const auditCount = () => f.db.prepare("SELECT COUNT(*) AS count FROM hr_audit WHERE action='settings_update'").get().count;
    assert.equal(auditCount(), 1);
    const saved = await store.settings();
    assert.equal(saved.retention_months, 13);
    assert.equal(saved.revision, initial.revision + 1);
    await assert.rejects(store.saveSettings({ ...initial, retention_months: 15 }, admin.email), { code: 'revision_conflict' });
    assert.equal(auditCount(), 1, 'A stale retry with the same actor and clock must not create a success audit');
    assert.deepEqual(await store.settings(), saved);
    assert.match(f.db.prepare('SELECT mutation_token FROM hr_settings WHERE id=1').get().mutation_token, /^[0-9a-f-]{36}$/);
});

test('concurrent and stale opportunity edits and publication commands do not create phantom audits', async t => {
    for (const action of ['edit', 'publish', 'close', 'archive']) {
        const f = await fixture(t);
        let position = await f.store.createOpportunity(opportunity, admin.email);
        if (['close', 'archive'].includes(action))
            position = await f.store.commandOpportunity(position.id, 'publish', { revision: position.revision }, admin.email);
        let queued = Promise.resolve();
        const db = { ...f.env.CMS_DB, batch(statements) {
            const pending = queued.then(() => f.env.CMS_DB.batch(statements));
            queued = pending.catch(() => {});
            return pending;
        } };
        const store = new HrStore(db, { now: () => Date.UTC(2026, 11, 11, 12) });
        const change = title => action === 'edit'
            ? store.updateOpportunity(position.id, { revision: position.revision, title_ar: title }, admin.email)
            : store.commandOpportunity(position.id, action, { revision: position.revision }, admin.email);
        const attempts = await Promise.allSettled([change('التعديل الأول'), change('التعديل الثاني')]);
        assert.equal(attempts[0].status, 'fulfilled', action);
        assert.equal(attempts[1].status, 'rejected', action);
        assert.equal(attempts[1].reason.code, 'revision_conflict', action);
        const auditAction = `opportunity_${action === 'edit' ? 'update' : action}`;
        const auditCount = () => f.db.prepare('SELECT COUNT(*) AS count FROM hr_audit WHERE action=? AND entity_id=?').get(auditAction, position.id).count;
        assert.equal(auditCount(), 1, action);
        const saved = await store.getOpportunity(position.id);
        assert.equal(saved.revision, position.revision + 1, action);
        if (action === 'edit')
            assert.equal(saved.title_ar, 'التعديل الأول');
        else
            assert.equal(saved.status, { publish: 'published', close: 'closed', archive: 'archived' }[action]);
        await assert.rejects(change('تعديل قديم'), { code: 'revision_conflict' });
        assert.equal(auditCount(), 1, `${action}: stale saves must not add a success audit`);
        assert.deepEqual(await store.getOpportunity(position.id), saved);
        assert.match(saved.mutation_token, /^[0-9a-f-]{36}$/);
    }
});

test('time to hire uses the recorded hiring decision and ignores later candidate edits', async t => {
    const f = await fixture(t);
    await open(f);
    await f.api.handlePublic(submission(), f.env);
    let candidate = f.db.prepare('SELECT * FROM applications').get();
    for (const status of ['shortlisted', 'interview_scheduled', 'interviewed', 'offer_sent', 'accepted']) {
        candidate = await f.store.updateApplication(candidate.id, {
            revision: candidate.revision, status,
            ...(status === 'interview_scheduled' ? { interview_at: '2026-12-15T12:00:00.000Z', interview_details: 'Human-scheduled interview.' } : {}),
            ...(status === 'offer_sent' ? { offer_details: 'Human-approved offer.' } : {}),
        }, admin);
    }
    f.setNow(Date.UTC(2026, 11, 21, 12));
    candidate = await f.store.updateApplication(candidate.id, { revision: candidate.revision, status: 'hired' }, admin);
    assert.equal((await f.store.dashboard(admin)).averageTimeToHire, 10);
    f.setNow(Date.UTC(2027, 0, 10, 12));
    await f.store.updateApplication(candidate.id, { revision: candidate.revision, rating: 5 }, admin);
    assert.equal((await f.store.dashboard(admin)).averageTimeToHire, 10, 'A rating edit after hiring must not extend the hiring interval');
    f.db.prepare("DELETE FROM application_status_history WHERE application_id=? AND new_status='hired'").run(candidate.id);
    assert.equal((await f.store.dashboard(admin)).averageTimeToHire, null, 'Missing hiring history is unavailable rather than inferred from updated_at');
});

const unscannedRequest = (id, body = { acknowledge_unscanned: true }) => new Request(`https://admin.rayanfm.net/api/admin/hr/files/${id}/download-unscanned`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

test('Super Admin can explicitly download pending or failed CVs without marking them clean', async t => {
    const f = await fixture(t);
    await open(f);
    await f.api.handlePublic(submission(), f.env);
    const file = f.db.prepare('SELECT * FROM application_files').get();
    for (const status of ['pending', 'failed']) {
        f.db.prepare('UPDATE application_files SET scan_status=? WHERE id=?').run(status, file.id);
        const result = await f.api.handleAdmin(unscannedRequest(file.id), f.env, admin);
        assert.equal(result.status, 200);
        assert.equal(result.headers.get('Content-Type'), 'application/octet-stream');
        assert.match(result.headers.get('Content-Disposition'), /^attachment; filename="unscanned-/);
        assert.equal(result.headers.get('Cache-Control'), 'private, no-store');
        assert.equal(result.headers.get('X-Content-Type-Options'), 'nosniff');
        assert.equal(result.headers.get('Referrer-Policy'), 'no-referrer');
        assert.match(result.headers.get('X-Robots-Tag'), /noindex/);
        assert.equal(result.headers.get('Content-Security-Policy'), "default-src 'none'; sandbox");
        assert.match(await result.text(), /^%PDF-1\.7/);
        const saved = f.db.prepare('SELECT scan_status,scanned_at FROM application_files WHERE id=?').get(file.id);
        assert.equal(saved.scan_status, status);
        assert.equal(saved.scanned_at, null);
        await assert.rejects(f.api.handleAdmin(new Request(`https://admin.rayanfm.net/api/admin/hr/files/${file.id}/download`), f.env, admin), { code: 'hr_resume_quarantined', status: 423 });
    }
    const audits = f.db.prepare("SELECT actor,entity_type,entity_id FROM hr_audit WHERE action='resume_download_unscanned'").all();
    assert.equal(audits.length, 2);
    assert.ok(audits.every(row => row.actor === admin.email && row.entity_type === 'application_file' && row.entity_id === file.id));
});

test('unscanned downloads reject other HR roles, missing acknowledgement, infected files and deleted applications', async t => {
    const f = await fixture(t);
    await open(f);
    await f.api.handlePublic(submission(), f.env);
    const file = f.db.prepare('SELECT * FROM application_files').get();
    let reads = 0;
    const read = f.env.HR_FILES.get;
    f.env.HR_FILES.get = async key => { reads++; return read(key); };
    const manager = { ...reviewer, hrRole: 'hr_manager' };
    for (const identity of [reviewer, manager])
        await assert.rejects(f.api.handleAdmin(unscannedRequest(file.id), f.env, identity), { code: 'hr_forbidden', status: 403 });
    for (const body of [{}, { acknowledge_unscanned: false }, { acknowledge_unscanned: 'true' }, { acknowledge_unscanned: true, scan_status: 'clean' }])
        await assert.rejects(f.api.handleAdmin(unscannedRequest(file.id, body), f.env, admin), { code: 'hr_unscanned_acknowledgement_required', status: 400 });
    f.db.prepare("UPDATE application_files SET scan_status='infected' WHERE id=?").run(file.id);
    await assert.rejects(f.api.handleAdmin(unscannedRequest(file.id), f.env, admin), { code: 'hr_resume_infected', status: 423 });
    f.db.prepare("UPDATE application_files SET scan_status='clean' WHERE id=?").run(file.id);
    await assert.rejects(f.api.handleAdmin(unscannedRequest(file.id), f.env, admin), { code: 'hr_resume_scan_changed', status: 409 });
    f.db.prepare("UPDATE application_files SET scan_status='pending' WHERE id=?").run(file.id);
    f.db.prepare('UPDATE applications SET deletion_pending=1 WHERE id=?').run(file.application_id);
    await assert.rejects(f.api.handleAdmin(unscannedRequest(file.id), f.env, admin), { code: 'hr_application_not_found', status: 404 });
    assert.equal(reads, 0, 'Denied requests must not read the private document');
    assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM hr_audit WHERE action='resume_download_unscanned'").get().n, 0);
});

test('an unscanned download fails closed when its audit cannot be saved', async t => {
    const f = await fixture(t);
    await open(f);
    await f.api.handlePublic(submission(), f.env);
    const file = f.db.prepare('SELECT * FROM application_files').get();
    const api = createHrApi({ storeFactory: () => f.store });
    const sql = f.store.sql.bind(f.store);
    f.store.sql = (query, ...args) => {
        if (query.startsWith('INSERT INTO hr_audit') && query.includes('resume_download_unscanned'))
            throw Error('audit storage unavailable');
        return sql(query, ...args);
    };
    await assert.rejects(api.handleAdmin(unscannedRequest(file.id), f.env, admin), { code: 'hr_storage_unavailable' });
    assert.equal(f.db.prepare('SELECT scan_status FROM application_files WHERE id=?').get(file.id).scan_status, 'pending');
    assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM hr_audit WHERE action='resume_download_unscanned'").get().n, 0);
});

test('a concurrent infected scan result prevents the unscanned download and its success audit', async t => {
    const f = await fixture(t);
    await open(f);
    await f.api.handlePublic(submission(), f.env);
    const file = f.db.prepare('SELECT * FROM application_files').get();
    const get = f.env.HR_FILES.get;
    f.env.HR_FILES.get = async key => {
        f.db.prepare("UPDATE application_files SET scan_status='infected' WHERE id=?").run(file.id);
        return get(key);
    };
    await assert.rejects(f.api.handleAdmin(unscannedRequest(file.id), f.env, admin), { code: 'hr_resume_scan_changed', status: 409 });
    assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM hr_audit WHERE action='resume_download_unscanned'").get().n, 0);
});

test('delivery endpoints expose status only and allow only Super Admin to queue a failed delivery retry', async t => {
    const f = await fixture(t);
    await open(f);
    await f.api.handlePublic(submission(), f.env);
    const item = f.db.prepare('SELECT * FROM applications').get();
    const row = f.db.prepare("SELECT * FROM hr_outbox WHERE application_id=? AND event='new_application'").get(item.id);
    f.db.prepare("UPDATE hr_outbox SET status='failed',last_error='google_authorization_required',attempts=2 WHERE id=?").run(row.id);
    const path = `https://admin.rayanfm.net/api/admin/hr/applications/${item.id}/delivery`;
    const read = await f.api.handleAdmin(new Request(path), f.env, admin);
    const status = await read.json();
    assert.equal(status.delivery.find(value => value.event === 'new_application').last_error, 'google_authorization_required');
    assert.ok(status.delivery.every(value => !('recipient' in value) && !('content_json' in value) && !('id' in value)));
    const retry = () => new Request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'new_application' }) });
    await assert.rejects(f.api.handleAdmin(retry(), f.env, reviewer), { code: 'hr_forbidden', status: 403 });
    const result = await f.api.handleAdmin(retry(), f.env, admin);
    assert.equal(result.status, 200);
    const saved = f.db.prepare('SELECT id,status,attempts FROM hr_outbox WHERE id=?').get(row.id);
    assert.equal(saved.id, row.id);
    assert.equal(saved.status, 'pending');
    assert.equal(saved.attempts, 2);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
const { FormData, File } = globalThis;
const origin = 'https://rayanfm.net';
test('real Cloudflare D1 and private R2 accept a quarantined application atomically without exposing its document', async (t) => {
    const names = ['api.mjs', 'store.mjs', 'validation.mjs', 'jobs.mjs'];
    const modules = names.map(name => ({ type: 'ESModule', path: '/virtual/server/cms/hr/' + name, contents: readFileSync(new URL('../../../server/cms/hr/' + name, import.meta.url), 'utf8') }));
    modules.push({ type: 'ESModule', path: '/virtual/server/cms/errors.mjs', contents: readFileSync(new URL('../../../server/cms/errors.mjs', import.meta.url), 'utf8') });
    modules.push({ type: 'ESModule', path: '/virtual/shared/hr-delivery.mjs', contents: readFileSync(new URL('../../../shared/hr-delivery.mjs', import.meta.url), 'utf8') });
    const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{ compatibilityDate: '2026-11-20', modulesRoot: '/virtual', d1Databases: ['CMS_DB'], r2Buckets: ['HR_FILES'], bindings: { HR_TURNSTILE_SECRET: 'runtime-secret', HR_TURNSTILE_SITE_KEY: 'runtime-site-key', HR_RATE_SECRET: 'runtime-rate-secret' }, modules: [{ type: 'ESModule', path: '/virtual/entry.mjs', contents: `
 import {createHrApi} from './server/cms/hr/api.mjs'; import {HrStore} from './server/cms/hr/store.mjs';
 const identity={email:'rayanfm90.2@gmail.com',hrRole:'super_admin',permissions:new Set()};
 const api=createHrApi({fetchImpl:async()=>Response.json({success:true,hostname:'rayanfm.net',action:'careers_apply'})});
 export default{async fetch(request,env){try{const url=new URL(request.url);if(url.pathname==='/__fixture'){const store=new HrStore(env.CMS_DB);const draft=await store.createOpportunity({slug:'runtime-role',title_ar:'مقدم برامج',description_ar:'<p>وظيفة برامج.</p>',language:'ar'},identity.email);await store.commandOpportunity(draft.id,'publish',{revision:1},identity.email);const settings=await store.settings();delete settings.updated_at;await store.saveSettings({...settings,accepting_applications:true},identity.email);return Response.json({ready:true});}if(url.pathname.startsWith('/api/admin/hr/'))return await api.handleAdmin(request,env,identity);return await api.handlePublic(request,env);}catch(error){return Response.json({error:error.code||'unavailable'},{status:error.status||503});}}};
 ` }, ...modules] }] }));
    t.after(() => mf.dispose());
    const db = await mf.getD1Database('CMS_DB');
    const migration = readFileSync(new URL('../../../deployment/cms/migrations/0019_hr.sql', import.meta.url), 'utf8');
    for (const statement of migration.split(';').map(text => text.trim()).filter(Boolean))
        await db.prepare(statement).run();
    assert.equal((await mf.dispatchFetch(origin + '/__fixture')).status, 200);
    const form = new FormData();
    for (const [key, value] of Object.entries({ first_name: 'مها', last_name: 'الريان', email: 'candidate@example.com', phone: '', cover_letter: 'اهتمامي بالعمل الإذاعي.', privacy_consent: 'true', privacy_policy_version: '2026-12-11-v1', turnstile_token: 'runtime-token', submission_key: crypto.randomUUID(), locale: 'ar' }))
        form.set(key, value);
    form.set('resume', new File(['%PDF-1.7\nRuntime CV\n%%EOF'], 'resume.pdf', { type: 'application/pdf' }));
    const encoded = new Request(origin + '/api/careers/runtime-role/apply', { method: 'POST', headers: { Origin: origin, 'CF-Connecting-IP': '192.0.2.10' }, body: form });
    const result = await mf.dispatchFetch(encoded.url, { method: 'POST', headers: Object.fromEntries(encoded.headers), body: await encoded.arrayBuffer() });
    assert.equal(result.status, 200, await result.clone().text());
    const receipt = await result.json();
    assert.equal(receipt.success, true);
    const apps = await db.prepare('SELECT id,opportunity_id,email FROM applications').all();
    assert.equal(apps.results.length, 1);
    assert.equal(apps.results[0].email, 'candidate@example.com');
    const file = await db.prepare('SELECT id,storage_key,scan_status FROM application_files').first();
    assert.equal(file.scan_status, 'pending');
    const bucket = await mf.getR2Bucket('HR_FILES');
    assert.ok(await bucket.get(file.storage_key));
    const fileRead = await mf.dispatchFetch(origin + `/api/admin/hr/files/${file.id}/download`);
    assert.equal(fileRead.status, 423);
    const simultaneous = await Promise.all([3, 4].map(rating => mf.dispatchFetch(origin + `/api/admin/hr/applications/${apps.results[0].id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: 1, status: 'under_review', rating }),
    })));
    assert.deepEqual(simultaneous.map(response => response.status).sort(), [200, 409]);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM application_status_history').first()).n, 2, 'A stale review cannot invent a second history transition');
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM hr_audit WHERE action='application_review'").first()).n, 1);
    const publicRead = await (await mf.dispatchFetch(origin + '/api/careers')).json();
    assert.equal(publicRead.opportunities.length, 1);
    assert.doesNotMatch(JSON.stringify(publicRead), /candidate@example\.com|storage_key|submission_fingerprint/);
    const outbox = await db.prepare('SELECT COUNT(*) AS n FROM hr_outbox').first();
    assert.equal(outbox.n, 3);
    await db.prepare('UPDATE applications SET submitted_at=? WHERE id=?').bind('2026-12-28T22:30:45.123Z', apps.results[0].id).run();
    const exported = await mf.dispatchFetch(origin + `/api/admin/hr/opportunities/${apps.results[0].opportunity_id}/export`);
    assert.equal(exported.status, 200);
    assert.match(await exported.text(), /"2026-12-29T01:30:45\.123\+03:00"/);
});

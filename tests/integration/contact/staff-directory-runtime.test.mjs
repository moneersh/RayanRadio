import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { unstable_splitSqlQuery } from 'wrangler';
import { emptyStaffProfileSocialLinks } from '../../../shared/newsroom-staff.mjs';

// All Google endpoints are intercepted; this fixture cannot touch station data.
test('private Staff binding uses real Worker/D1 receipts while Google Contacts and both mail recipients remain isolated from public HTTP', async t => {
  const bundle = await build({ entryPoints: ['server/contact/entry.mjs'], bundle: true, write: false, platform: 'neutral',
    external: ['cloudflare:workers','node:*'], format: 'esm', target: 'es2022', logLevel: 'silent' });
  let savedPerson, staffGroup, creates = 0, sent = 0;
  const paths = [], recipients = [];
  const mf = new Miniflare(convertV4MiniflareOptions({ cf: false, host: '127.0.0.1', port: 0, workers: [
    { name: 'caller', modules: true, compatibilityDate: '2026-11-15', serviceBindings: {
      STAFF_DIRECTORY: { name: 'contact', entrypoint: 'StaffDirectoryService' }, HR_CONTACTS: { name: 'contact', entrypoint: 'HrContactsService' }, PUBLIC_CONTACT: 'contact',
    }, script: `export default{fetch(request,env){const path=new URL(request.url).pathname;if(path.startsWith('/private/'))return env.STAFF_DIRECTORY.fetch(new Request('https://staff-directory.internal/'+path.slice(9),request));if(path==='/hr')return env.HR_CONTACTS.fetch(new Request('https://hr-contacts.internal/',request));return env.PUBLIC_CONTACT.fetch(new Request('https://contact.example'+path,request));}};` },
    { name: 'contact', modules: true, script: bundle.outputFiles[0].text, compatibilityDate: '2026-11-15', compatibilityFlags: ['nodejs_compat'],
      d1Databases: { CONTACT_DB: 'isolated-staff-directory' }, bindings: { CONTACT_ALLOWED_ORIGINS: 'https://rayanfm.net', GOOGLE_AUTHORIZED_EMAIL: 'rayanfm90.2@gmail.com',
        GOOGLE_CLIENT_ID: 'fake-client', GOOGLE_CLIENT_SECRET: 'fake-secret', GOOGLE_REFRESH_TOKEN: 'fake-refresh', HR_APPLICANT_GROUP_ID: 'applicants' },
      outboundService: async request => {
        const url = new URL(request.url); paths.push(url.pathname);
        if (url.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'fake-access', expires_in: 3600, scope: 'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/contacts' });
        assert.equal(request.headers.get('Authorization'), 'Bearer fake-access');
        if (url.hostname === 'openidconnect.googleapis.com') return Response.json({ email: 'rayanfm90.2@gmail.com', email_verified: true });
        if (url.hostname === 'gmail.googleapis.com') {
          assert.equal(url.pathname, '/gmail/v1/users/me/messages/send');
          const mime = Buffer.from((await request.json()).raw, 'base64url').toString('utf8');
          recipients.push(/^To: (.+)$/m.exec(mime)[1].trim()); sent++; return Response.json({ id: 'mail-' + sent });
        }
        assert.equal(url.hostname, 'people.googleapis.com', 'No arbitrary external provider is allowed');
        if (url.pathname === '/v1/contactGroups') {
          if (request.method === 'POST') {
            assert.equal((await request.json()).contactGroup.name, 'Staff');
            staffGroup = { resourceName: 'contactGroups/staff', name: 'Staff', groupType: 'USER_CONTACT_GROUP' }; return Response.json(staffGroup);
          }
          return Response.json({ contactGroups: staffGroup ? [staffGroup] : [] });
        }
        if (url.pathname === '/v1/contactGroups/staff') return Response.json(staffGroup);
        if (url.pathname === '/v1/contactGroups/applicants') return Response.json({ resourceName: 'contactGroups/applicants', name: 'Applicant', groupType: 'USER_CONTACT_GROUP' });
        if (url.pathname === '/v1/people/me/connections') return Response.json({ connections: savedPerson ? [savedPerson] : [] });
        if (url.pathname === '/v1/people:createContact') {
          creates++; const value = await request.json();
          assert.deepEqual(Object.keys(value).sort(), ['names','emailAddresses','phoneNumbers','urls'].sort());
          savedPerson = { ...value, resourceName: 'people/staff', metadata: { sources: [{ type: 'CONTACT', id: 'staff', etag: 'etag-1' }] } }; return Response.json(savedPerson);
        }
        if (url.pathname === '/v1/people/staff') return Response.json(savedPerson);
        if (url.pathname === '/v1/people/staff:updateContact') {
          const value = await request.json(); assert.deepEqual(value.metadata, savedPerson.metadata);
          assert.equal(Object.hasOwn(value, 'biographies'), false); assert.equal(Object.hasOwn(value, 'memberships'), false);
          savedPerson = { ...savedPerson, ...value, metadata: { sources: [{ type: 'CONTACT', id: 'staff', etag: 'etag-2' }] } }; return Response.json(savedPerson);
        }
        assert.ok(['/v1/contactGroups/staff/members:modify','/v1/contactGroups/applicants/members:modify'].includes(url.pathname));
        assert.deepEqual(await request.json(), { resourceNamesToAdd: ['people/staff'] });
        return Response.json({});
      } },
  ] }));
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('CONTACT_DB', 'contact');
  const sql = ['0004_hr_notification_receipts.sql','0005_hr_contact_sync.sql','0006_staff_directory.sql'].map(name => readFileSync(new URL('../../../deployment/cloudflare/migrations/' + name, import.meta.url), 'utf8')).join('\n');
  await db.batch(unstable_splitSqlQuery(sql).map(statement => db.prepare(statement)));
  const input = { syncId: crypto.randomUUID(), profileRevision: 1, firstName: 'Runtime', lastName: 'Staff', email: 'runtime-staff@example.test', phone: '+1 555 010 0199',
    socialLinks: { ...emptyStaffProfileSocialLinks(), instagram: 'https://www.instagram.com/staff/' } };
  const send = (value = input, path = '/private/contact') => mf.dispatchFetch('https://caller.example' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
  for (const path of ['/StaffDirectoryService','/api/staff-directory/contact','/api/staff-directory/submission-email']) assert.equal((await send(input, path)).status, 404);
  assert.equal(paths.length, 0);
  const duplicate = { ...input, syncId: crypto.randomUUID() };
  const responses = await Promise.all([send(),send(duplicate)]);
  assert.ok(responses.some(value => value.status === 200)); assert.ok(responses.every(value => [200,503].includes(value.status)));
  await Promise.all(responses.map(value => value.json()));
  await db.prepare("UPDATE staff_directory_receipts SET next_attempt_at=0 WHERE status='pending'").run();
  assert.equal((await send()).status, 200); assert.equal((await send(duplicate)).status, 200); assert.equal(creates, 1);
  const updated = { ...input, syncId: crypto.randomUUID(), profileRevision: 2, phone: '+1 555 010 0200' };
  assert.equal((await send(updated)).status, 200); assert.equal(savedPerson.phoneNumbers[0].value, updated.phone);
  assert.equal((await send({ ...input, syncId: crypto.randomUUID() })).status, 200); assert.equal(savedPerson.phoneNumbers[0].value, updated.phone);
  const hr = { sync_id: crypto.randomUUID(), first_name: 'Runtime', last_name: 'Applicant', email: input.email, phone: input.phone };
  assert.equal((await send(hr, '/hr')).status, 200); assert.equal(creates, 1, 'HR and Staff must reuse canonical contact ownership');
  const { syncId, profileRevision, ...profile } = input; void syncId; void profileRevision;
  const submission = { ...profile, submissionId: 'runtime-response', submittedAt: '2026-12-25T12:00:00.000Z', locale: 'en' };
  for (const kind of ['staff_submission_received','staff_submission_owner']) {
    const mail = { ...submission, notificationId: crypto.randomUUID(), kind, to: kind === 'staff_submission_owner' ? 'rayanfm90.2@gmail.com' : input.email };
    assert.equal((await send(mail, '/private/submission-email')).status, 200);
    assert.equal((await send(mail, '/private/submission-email')).status, 200);
  }
  assert.equal(sent, 2); assert.deepEqual(recipients.sort(), [input.email,'rayanfm90.2@gmail.com'].sort());
  const receipts = await db.prepare('SELECT * FROM staff_directory_receipts').all();
  const versions = await db.prepare('SELECT * FROM staff_directory_versions').all();
  const emails = await db.prepare('SELECT * FROM hr_notification_receipts').all();
  const stored = JSON.stringify([receipts.results,versions.results,emails.results]);
  for (const secret of [input.firstName,input.lastName,input.email,input.phone,updated.phone,'fake-refresh','fake-secret']) assert.equal(stored.includes(secret), false);
});

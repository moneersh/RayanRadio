import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { unstable_splitSqlQuery } from 'wrangler';

// Every Google request is intercepted. This fixture cannot change real contacts.
test('named private Contacts binding synchronizes one person across concurrent application jobs without exposing a public endpoint', async t => {
  const bundle = await build({ entryPoints: ['server/contact/entry.mjs'], bundle: true, write: false, platform: 'neutral', external: ['cloudflare:workers', 'node:*'], format: 'esm', target: 'es2022', logLevel: 'silent' });
  let creates = 0;
  const calls = [];
  const person = { resourceName: 'people/mock-applicant', emailAddresses: [{ value: 'runtime-candidate@example.com' }], phoneNumbers: [{ value: '+1 555 010 0199' }] };
  const mf = new Miniflare(convertV4MiniflareOptions({ cf: false, host: '127.0.0.1', port: 0, workers: [
    { name: 'caller', modules: true, compatibilityDate: '2026-11-15', serviceBindings: { HR_CONTACTS: { name: 'contact', entrypoint: 'HrContactsService' }, PUBLIC_CONTACT: 'contact' }, script: `export default{fetch(request,env){const path=new URL(request.url).pathname;return path==='/private'?env.HR_CONTACTS.fetch(new Request('https://hr-contacts.internal/',request)):env.PUBLIC_CONTACT.fetch(new Request('https://contact.example'+path,request));}};` },
    { name: 'contact', modules: true, script: bundle.outputFiles[0].text, compatibilityDate: '2026-11-15', compatibilityFlags: ['nodejs_compat'], d1Databases: { CONTACT_DB: 'isolated-hr-contacts' }, bindings: { CONTACT_ALLOWED_ORIGINS: 'https://rayanfm.net', GOOGLE_AUTHORIZED_EMAIL: 'rayanfm90.2@gmail.com', GOOGLE_CLIENT_ID: 'fake-client', GOOGLE_CLIENT_SECRET: 'fake-secret', GOOGLE_REFRESH_TOKEN: 'fake-refresh', HR_APPLICANT_GROUP_ID: '33e3bb2b8ba084f5' }, outboundService: async request => {
      const url = new URL(request.url);
      calls.push(url.pathname);
      if (url.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'fake-access', expires_in: 3600, scope: 'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/contacts' });
      assert.equal(request.headers.get('Authorization'), 'Bearer fake-access');
      if (url.hostname === 'openidconnect.googleapis.com') return Response.json({ email: 'rayanfm90.2@gmail.com', email_verified: true });
      assert.equal(url.hostname, 'people.googleapis.com', 'Contact sync must never send Gmail or call an arbitrary provider');
      if (url.pathname === '/v1/contactGroups/33e3bb2b8ba084f5') return Response.json({ resourceName: 'contactGroups/33e3bb2b8ba084f5', name: 'Applicant', groupType: 'USER_CONTACT_GROUP' });
      if (url.pathname === '/v1/people/me/connections') return Response.json({ connections: [] });
      if (url.pathname === '/v1/people:createContact') {
        assert.equal(request.method, 'POST');
        const input = await request.json();
        assert.deepEqual(Object.keys(input).sort(), ['names', 'emailAddresses', 'phoneNumbers'].sort());
        creates++;
        return Response.json(person);
      }
      if (url.pathname === '/v1/people/mock-applicant') return Response.json(person);
      assert.equal(url.pathname, '/v1/contactGroups/33e3bb2b8ba084f5/members:modify');
      assert.deepEqual(await request.json(), { resourceNamesToAdd: ['people/mock-applicant'] });
      return Response.json({});
    } },
  ] }));
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('CONTACT_DB', 'contact');
  const sql = ['0004_hr_notification_receipts.sql', '0005_hr_contact_sync.sql'].map(name => readFileSync(new URL('../../../deployment/cloudflare/migrations/' + name, import.meta.url), 'utf8')).join('\n');
  await db.batch(unstable_splitSqlQuery(sql).map(statement => db.prepare(statement)));
  const input = { sync_id: crypto.randomUUID(), first_name: 'Runtime', last_name: 'Applicant', email: 'runtime-candidate@example.com', phone: '+1 555 010 0199' };
  const send = (body = input, path = '/private') => mf.dispatchFetch('https://caller.example' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  for (const path of ['/HrContactsService', '/api/hr-contacts']) assert.equal((await send(input, path)).status, 404);
  assert.equal(calls.length, 0);
  const second = { ...input, sync_id: crypto.randomUUID() };
  const responses = await Promise.all([send(), send(second)]);
  assert.ok(responses.some(response => response.status === 200));
  assert.ok(responses.every(response => [200, 503].includes(response.status)));
  await Promise.all(responses.map(response => response.json()));
  await db.prepare("UPDATE hr_contact_receipts SET next_attempt_at=0 WHERE status='pending'").run();
  assert.equal((await send()).status, 200);
  assert.equal((await send(second)).status, 200);
  assert.equal(creates, 1);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM hr_contact_receipts WHERE status='synced'").first()).n, 2);
  const stored = await db.prepare('SELECT * FROM hr_contact_receipts').all();
  const receiptJson = JSON.stringify(stored.results);
  // A permitted SHA digest may contain "555"; check actual plaintext values.
  for (const privateValue of [input.first_name, input.last_name, input.email, input.phone,
    input.phone.replace(/[\s()-]/g, ''), 'fake-secret', 'fake-access', 'fake-refresh']) {
    assert.equal(receiptJson.includes(privateValue), false, 'Contact receipts must not retain plaintext applicant details or credentials');
  }
});

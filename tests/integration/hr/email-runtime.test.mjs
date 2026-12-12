import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { build } = require('esbuild');
const { Miniflare, convertV4MiniflareOptions } = require('miniflare');
const { unstable_splitSqlQuery } = require('wrangler');
const PUBLIC_ORIGIN = 'https://contact-runtime.example.com';
const GOOGLE_SEND = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const json = value => Response.json(value);

/** All outbound traffic is intercepted; these tests cannot send real mail. */
async function fixture(t, { configured = true, gmailStatus = 200, beforeSend } = {}) {
  const bundle = await build({
    entryPoints: ['server/contact/entry.mjs'], bundle: true, write: false,
    platform: 'neutral', external: ['cloudflare:workers', 'node:*'], format: 'esm', target: 'es2022', logLevel: 'silent',
  });
  const calls = [], messages = [];
  const mf = new Miniflare(convertV4MiniflareOptions({
    cf: false, host: '127.0.0.1', port: 0,
    workers: [
      {
        name: 'hr-email-test-caller', modules: true, compatibilityDate: '2026-11-15',
        serviceBindings: { HR_EMAIL: { name: 'contact', entrypoint: 'HrEmailService' }, PUBLIC_CONTACT: 'contact' },
        // This caller exists only in the isolated fixture, never in production.
        script: `export default { fetch(request, env) {
          const path = new URL(request.url).pathname;
          const privateCall = path === '/private';
          const target = privateCall ? 'https://hr-email.internal/' : 'https://contact-runtime.example.com' + path.replace(/^\\/public/, '');
          return (privateCall ? env.HR_EMAIL : env.PUBLIC_CONTACT).fetch(new Request(target, request));
        } };`,
      },
      {
        name: 'contact', modules: true, script: bundle.outputFiles[0].text,
        compatibilityDate: '2026-11-15', compatibilityFlags: ['nodejs_compat'],
        d1Databases: { CONTACT_DB: 'isolated-hr-email-runtime' },
        bindings: {
          CONTACT_ALLOWED_ORIGINS: 'https://rayanfm.net,https://www.rayanfm.net',
          ...(configured ? {
            GOOGLE_AUTHORIZED_EMAIL: 'rayanfm90.2@gmail.com', GOOGLE_CLIENT_ID: 'fake-hr-runtime-client',
            GOOGLE_CLIENT_SECRET: 'fake-hr-runtime-secret', GOOGLE_REFRESH_TOKEN: 'fake-hr-runtime-refresh',
          } : {}),
        },
        outboundService: async request => {
          calls.push({ url: request.url, method: request.method });
          if (request.url === 'https://oauth2.googleapis.com/token') {
            assert.equal(request.method, 'POST');
            const form = new URLSearchParams(await request.text());
            assert.equal(form.get('refresh_token'), 'fake-hr-runtime-refresh');
            return json({ access_token: 'fake-hr-runtime-access', expires_in: 3600,
              scope: 'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/contacts' });
          }
          assert.equal(request.headers.get('Authorization'), 'Bearer fake-hr-runtime-access');
          if (request.url === 'https://openidconnect.googleapis.com/v1/userinfo') {
            return json({ email: 'rayanfm90.2@gmail.com', email_verified: true });
          }
          assert.equal(request.url, GOOGLE_SEND, 'HR mail must never create Google Contacts or call arbitrary providers');
          assert.equal(request.method, 'POST');
          const payload = await request.json();
          messages.push(Buffer.from(payload.raw, 'base64url').toString('utf8'));
          if (beforeSend) await beforeSend();
          return gmailStatus === 200 ? json({ id: `mocked-hr-gmail-${messages.length}` })
            : new Response('Private provider diagnostics must not escape.', { status: gmailStatus });
        },
      },
    ],
  }));
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('CONTACT_DB', 'contact');
  const migration = ['0004_hr_notification_receipts.sql', '0005_hr_contact_sync.sql'].map(name => readFileSync(new URL('../../../deployment/cloudflare/migrations/' + name, import.meta.url), 'utf8')).join('\n');
  await db.batch(unstable_splitSqlQuery(migration).map(sql => db.prepare(sql)));
  const notification = {
    notification_id: crypto.randomUUID(), event: 'application_received', to: 'runtime-applicant@example.com', locale: 'ar',
    subject: 'تم استلام طلبك', text: 'تم حفظ طلب التوظيف. رقم الطلب RFM-2026-TEST.',
  };
  const send = (value = notification, path = '/private') => mf.dispatchFetch(PUBLIC_ORIGIN + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
  });
  return { db, notification, calls, messages, send };
}

test('public contact HTTP cannot invoke the named HR email entrypoint', async t => {
  const f = await fixture(t, { configured: false });
  for (const path of ['/public/', '/public/hr-email', '/public/api/admin/hr/notifications', '/public/HrEmailService']) {
    const response = await f.send(f.notification, path);
    assert.equal(response.status, 404, path);
    assert.deepEqual(await response.json(), { error: 'not_found' });
  }
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS count FROM hr_notification_receipts').first()).count, 0);
  assert.deepEqual(f.calls, []);
  const bound = await f.send();
  assert.equal(bound.status, 503, 'The private named binding reaches HR handling, but missing mail credentials fail closed');
  assert.deepEqual(await bound.json(), { error: 'hr_notification_unavailable' });
  assert.equal(bound.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.equal(bound.headers.get('Cache-Control'), 'no-store');
  assert.equal((await f.db.prepare('SELECT COUNT(*) AS count FROM hr_notification_receipts').first()).count, 1);
  assert.deepEqual(f.calls, [], 'Unconfigured credentials never reach a provider');
});

test('real HrEmailService binding and D1 receipts send one mocked message and replay without exposing applicant data', async t => {
  const f = await fixture(t);
  const first = await f.send();
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { success: true });
  const replay = await f.send(Object.fromEntries(Object.entries(f.notification).reverse()));
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), { success: true });
  assert.equal(f.messages.length, 1);
  assert.match(f.messages[0], /From: Rayan FM 90\.2 <rayanfm90\.2@gmail\.com>/);
  assert.match(f.messages[0], /To: runtime-applicant@example\.com/);
  assert.match(f.messages[0], /Content-Type: text\/plain; charset=UTF-8/);
  assert.doesNotMatch(f.messages[0], /multipart|attachment/i);
  assert.equal(f.calls.filter(call => call.url === GOOGLE_SEND).length, 1);
  const receipt = await f.db.prepare('SELECT * FROM hr_notification_receipts WHERE id=?').bind(f.notification.notification_id).first();
  assert.equal(receipt.status, 'sent');
  assert.equal(receipt.attempts, 1);
  assert.equal(receipt.provider_id, 'mocked-hr-gmail-1');
  assert.doesNotMatch(JSON.stringify(receipt), /runtime-applicant|تم حفظ طلب|@example\.com/);
  const collision = await f.send({ ...f.notification, to: 'different-runtime-applicant@example.com' });
  assert.equal(collision.status, 409);
  assert.deepEqual(await collision.json(), { error: 'hr_notification_unavailable' });
  assert.equal(f.messages.length, 1);
});

test('concurrent named-entrypoint calls use one durable claim rather than duplicate Gmail sends', async t => {
  const f = await fixture(t, { beforeSend: () => new Promise(resolve => setTimeout(resolve, 40)) });
  const responses = await Promise.all([f.send(), f.send(), f.send()]);
  assert.ok(responses.some(response => response.status === 200));
  assert.ok(responses.every(response => [200, 503].includes(response.status)));
  await Promise.all(responses.map(response => response.json()));
  assert.equal(f.messages.length, 1);
  const receipt = await f.db.prepare('SELECT status,attempts FROM hr_notification_receipts').first();
  assert.equal(receipt.status, 'sent');
  assert.equal(receipt.attempts, 1);
  assert.equal((await f.send()).status, 200);
  assert.equal(f.messages.length, 1);
});

test('a real D1 failure after Gmail confirms delivery cannot return the receipt to the retryable state', async t => {
  const f = await fixture(t);
  await f.db.exec("CREATE TRIGGER fail_sent_receipt BEFORE UPDATE ON hr_notification_receipts WHEN NEW.status='sent' BEGIN SELECT RAISE(ABORT,'isolated forced receipt failure'); END;");
  const response = await f.send();
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'hr_notification_unavailable' });
  const receipt = await f.db.prepare('SELECT status,attempts FROM hr_notification_receipts').first();
  assert.equal(receipt.status, 'ambiguous');
  assert.equal(receipt.attempts, 1);
  assert.equal((await f.send()).status, 503);
  assert.equal(f.messages.length, 1, 'A confirmed send with an uncertain receipt write must never be repeated automatically');
});

test('uncertain Gmail responses stay ambiguous in real D1 and never trigger an automatic second send', async t => {
  const f = await fixture(t, { gmailStatus: 503 });
  const first = await f.send();
  assert.equal(first.status, 503);
  assert.deepEqual(await first.json(), { error: 'hr_notification_unavailable' });
  const receipt = await f.db.prepare('SELECT * FROM hr_notification_receipts').first();
  assert.equal(receipt.status, 'ambiguous');
  assert.doesNotMatch(JSON.stringify(receipt), /runtime-applicant|provider diagnostics|fake-hr-runtime/);
  assert.equal((await f.send()).status, 503);
  assert.equal(f.messages.length, 1);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT } from 'jose';
import { createStaffIntakeWebhook, STAFF_INTAKE_PATH } from '../../../server/cms/staff-intake-webhook.mjs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';
import { ADMIN_EMAIL } from '../../../server/cms/auth.mjs';

const instant = Date.parse('2026-12-25T17:00:00.000Z'), seconds = instant / 1000;
const env = { STAFF_INTAKE_GOOGLE_AUDIENCE: 'staff-client.apps.googleusercontent.com', STAFF_INTAKE_FORM_ID: 'station-form' };
const envelope = { submissionId: 'response-one', formId: 'station-form', submittedAt: '2026-12-25T16:59:00.000Z', firstName: 'Staff', lastName: 'Member', phone: '+963 123456789', email: 'staff@example.test', socialLinks: {}, consent: true };
const keys = await generateKeyPair('RS256');
async function token(overrides = {}) {
  return new SignJWT({ sub: 'station-owner', email: ADMIN_EMAIL, email_verified: true, iss: 'https://accounts.google.com', aud: env.STAFF_INTAKE_GOOGLE_AUDIENCE, iat: seconds, exp: seconds + 3600, ...overrides }).setProtectedHeader({ alg: 'RS256', kid: 'test-key' }).sign(keys.privateKey);
}
function fixture() {
  const received = [];
  const service = createStaffIntakeWebhook({ now: () => instant, resolveKeys: keys.publicKey, ingest: async (_env, value) => { received.push(value); return { received: true, submissionId: value.submissionId, duplicate: false }; } });
  return { service, received };
}
const request = (credential, body = envelope, options = {}) => new Request(options.url || 'https://admin.rayanfm.net' + STAFF_INTAKE_PATH, {
  method: options.method || 'POST', headers: { 'Content-Type': 'application/json', ...(credential ? { Authorization: 'Bearer ' + credential } : {}), ...options.headers },
  ...(options.method === 'GET' || options.method === 'OPTIONS' ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
});
const rejects = (promise, code, status) => assert.rejects(promise, error => error instanceof CmsError && error.code === code && error.status === status);

test('only a verified station-owner Google token for the pinned script and form reaches ingestion', async () => {
  const f = fixture(), credential = await token();
  const response = await f.service.handle(request(credential), env);
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), { received: true, submissionId: envelope.submissionId, duplicate: false });
  assert.deepEqual(f.received, [envelope]); assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.has('Access-Control-Allow-Origin'), false);
  assert.equal(await f.service.handle(new Request('https://admin.rayanfm.net/unrelated'), env), null);
});

test('missing configuration, staff cookies and unrelated or stale Google identities cannot authorize form ingestion', async () => {
  const f = fixture();
  await rejects(f.service.handle(request(await token()), { ...env, STAFF_INTAKE_GOOGLE_AUDIENCE: '' }), 'staff_intake_setup_required', 503);
  await rejects(f.service.handle(request(null, envelope, { headers: { Cookie: 'CF_Authorization=old-staff-session', 'Cf-Access-Jwt-Assertion': 'old-session' } }), env), 'staff_intake_unauthorized', 403);
  for (const overrides of [
    { iss: 'https://unrelated.test' }, { aud: 'other-script.apps.googleusercontent.com' }, { email: 'someone@example.test' },
    { email_verified: false }, { email_verified: 'true' }, { sub: '' }, { iat: seconds + 60 },
    { iat: seconds - 7200, exp: seconds - 100 }, { azp: 'other-script.apps.googleusercontent.com' },
  ]) await rejects(f.service.handle(request(await token(overrides)), env), 'staff_intake_unauthorized', 403);
  assert.deepEqual(f.received, []);
});

test('the server-only hook rejects cross-origin calls, alternate hosts, methods and unpinned forms', async () => {
  const f = fixture(), credential = await token();
  await rejects(f.service.handle(request(credential, envelope, { method: 'GET' }), env), 'method_not_allowed', 405);
  await rejects(f.service.handle(request(credential, envelope, { method: 'OPTIONS' }), env), 'method_not_allowed', 405);
  await rejects(f.service.handle(request(credential, envelope, { headers: { Origin: 'https://admin.rayanfm.net' } }), env), 'origin_not_allowed', 403);
  for (const url of ['http://admin.rayanfm.net', 'https://other.example.test']) await rejects(f.service.handle(request(credential, envelope, { url: url + STAFF_INTAKE_PATH }), env), 'origin_not_allowed', 403);
  await rejects(f.service.handle(request(credential, envelope, { url: 'https://admin.rayanfm.net' + STAFF_INTAKE_PATH + '?form=other' }), env), 'invalid_query', 400);
  await rejects(f.service.handle(request(credential, { ...envelope, formId: 'another-form' }), env), 'staff_intake_form_invalid', 400);
  assert.deepEqual(f.received, []);
});

test('authenticated form JSON is bounded and invalid input never reaches storage', async () => {
  const f = fixture(), credential = await token();
  await rejects(f.service.handle(request(credential, envelope, { headers: { 'Content-Type': 'text/plain' } }), env), 'json_required', 415);
  await rejects(f.service.handle(request(credential, envelope, { headers: { 'Content-Encoding': 'gzip' } }), env), 'json_required', 415);
  await rejects(f.service.handle(request(credential, 'x'.repeat(32769)), env), 'request_too_large', 413);
  await rejects(f.service.handle(request(credential, '{}', { headers: { 'Content-Length': '32769' } }), env), 'request_too_large', 413);
  await rejects(f.service.handle(request(credential, '{not-json'), env), 'invalid_json', 400);
  await rejects(f.service.handle(request(credential, []), env), 'staff_intake_form_invalid', 400);
  assert.deepEqual(f.received, []);
});

test('the actual Worker routes verified form submissions outside staff login and schedules durable delivery', async () => {
  const f = fixture(), jobs = [], waits = [];
  const worker = createCmsWorker({ authenticate() { throw Error('Staff login must not authenticate this hook'); }, staffIntakeWebhook: f.service,
    staffDirectoryJobs: { async drain(_env, maximum) { jobs.push(maximum); } }, logger: { error() {} } });
  const response = await worker.fetch(request(await token()), env, { waitUntil(value) { waits.push(value); } });
  assert.equal(response.status, 200); await Promise.all(waits); assert.deepEqual(jobs, [1]); assert.equal(f.received.length, 1);
  const denied = await worker.fetch(request(null), env, { waitUntil() { throw Error('Unauthorized calls must not drain delivery'); } });
  assert.equal(denied.status, 403); assert.deepEqual(jobs, [1]);
});

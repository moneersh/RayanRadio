import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { createMessengerAdminProxy } from '../../../server/cms/messenger.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';
import { csrfToken } from '../../../server/cms/auth.mjs';

const origin = 'https://admin.rayanfm.net';
const identity = { email: 'rayanfm90.2@gmail.com', sub: 'manager', token: 'test-access-jwt' };
const env = { CMS_DB: {}, CMS_CSRF_SECRET: 'test-csrf-secret-32-characters-long' };
function fixture({ authenticated = true } = {}) {
  const calls = [];
  const worker = createCmsWorker({ authenticate: async () => { if (!authenticated) throw new CmsError('sign_in_required', 401); return identity; },
    messengerAdmin: async (settings, request, actor) => { calls.push({ request, actor }); return { configured: true }; },
    storeFactory: () => ({ async consumeWriteRate() {} }), logger: { error() {} },
  });
  return { calls, request: (path, init) => worker.fetch(new Request(origin + '/api/admin/messenger' + path, init), env) };
}

test('Messenger administration keeps the existing identity and same-origin boundary', async () => {
  const signedOut = fixture({ authenticated: false });
  assert.equal((await signedOut.request('/status')).status, 401);
  assert.equal((await signedOut.request('/connection')).status, 401);
  assert.equal(signedOut.calls.length, 0);
  const context = fixture();
  assert.equal((await context.request('/contacts', { headers: { Origin: 'https://other.example' } })).status, 403);
  const status = await context.request('/status');
  assert.equal(status.status, 200);
  assert.equal(status.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(context.calls[0].actor.actor, identity.email);
  assert.equal((await context.request('/enable', { method: 'POST' })).status, 404);
});

test('drafts, campaign approvals and contact deletion require CSRF before proxy calls', async () => {
  const context = fixture();
  const token = await csrfToken(identity, env);
  for (const [path, method] of [['/campaigns', 'POST'], ['/campaigns/test/approve', 'POST'], ['/templates/welcome', 'PUT'], ['/contacts/contact-id', 'DELETE']]) {
    const headers = { Origin: origin, 'Content-Type': 'application/json' };
    assert.equal((await context.request(path, { method, headers, body: '{}' })).status, 403);
    const response = await context.request(path, { method, headers: { ...headers, 'X-CSRF-Token': token }, body: '{}' });
    assert.equal(response.status, 200);
  }
  assert.equal(context.calls.length, 4);
});

test('service proxy has an honest disconnected status and never forwards browser credentials', async () => {
  const proxy = createMessengerAdminProxy();
  const request = new Request(origin + '/api/admin/messenger/status', { headers: { Authorization: 'private-browser-credential', Cookie: 'browser-session' } });
  const disconnected = await proxy({}, request);
  assert.equal(disconnected.configured, false);
  assert.equal(disconnected.stats, null);
  let forwarded;
  const result = await proxy({ MESSENGER_ADMIN_SECRET: 'internal-service-secret-32-characters', MESSENGER_SERVICE: { async fetch(input) { forwarded = input; return Response.json({ configured: true }); } } }, request, { actor: identity.email });
  assert.equal(result.configured, true);
  assert.equal(forwarded.headers.get('Cookie'), null);
  assert.equal(forwarded.headers.get('Authorization'), 'Bearer internal-service-secret-32-characters');
  assert.equal(forwarded.headers.get('X-Messenger-Actor'), identity.email);
  assert.equal(new URL(forwarded.url).pathname, '/internal/admin/status');
  await assert.rejects(proxy({}, new Request(origin + '/api/admin/messenger/contacts')), /messenger_not_configured/);
});

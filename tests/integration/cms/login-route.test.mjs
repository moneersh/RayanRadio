import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const origin = 'https://admin.rayanfm.net';
const landingPaths = ['/api/admin', '/api/admin/', '/api/admin/login'];

function fixture({ error } = {}) {
  const authenticated = [];
  const worker = createCmsWorker({
    authenticate: async request => {
      authenticated.push(request.url);
      if (error) throw error;
      return { email: 'rayanfm90.2@gmail.com', sub: 'manager', token: 'test-session' };
    },
    storeFactory: () => { throw new Error('Login landings must not read CMS data'); },
    logger: { error() {} },
  });
  return {
    authenticated,
    request: (path, method = 'GET') => worker.fetch(new Request(origin + path, { method }), {}),
  };
}

test('authenticated Access landing paths return to the CMS without requiring database or asset bindings', async () => {
  const context = fixture();
  for (const path of landingPaths) {
    for (const method of ['GET', 'HEAD']) {
      const response = await context.request(path, method);
      assert.equal(response.status, 302);
      assert.equal(response.headers.get('Location'), path === '/api/admin/login' ? '/#/publishing' : '/');
      assert.equal(response.headers.get('Cache-Control'), 'no-store');
      assert.equal(response.headers.get('X-Frame-Options'), 'DENY');
      assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
      assert.equal(await response.text(), '');
    }
  }
  assert.equal(context.authenticated.length, landingPaths.length * 2);
});

test('Access landing redirects discard logout messages and untrusted return destinations', async () => {
  const context = fixture();
  for (const path of landingPaths) {
    const response = await context.request(path + '?__cf_access_message=logged_out&returnTo=https%3A%2F%2Fevil.example%2F');
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('Location'), path === '/api/admin/login' ? '/#/publishing' : '/');
  }
});

test('Access landing paths still require an authenticated manager before redirecting', async () => {
  for (const [code, status] of [['sign_in_required', 401], ['access_denied', 403]]) {
    const context = fixture({ error: new CmsError(code, status) });
    for (const path of landingPaths) {
      const response = await context.request(path);
      assert.equal(response.status, status);
      assert.equal(response.headers.get('Location'), null);
      assert.equal(response.headers.get('Cache-Control'), 'no-store');
      assert.deepEqual(await response.json(), { error: code });
    }
    assert.equal(context.authenticated.length, landingPaths.length);
  }
});

test('landing paths reject writes and unrelated API paths retain their 404 response', async () => {
  const context = fixture();
  for (const path of landingPaths) {
    const response = await context.request(path, 'POST');
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('Location'), null);
    assert.deepEqual(await response.json(), { error: 'method_not_allowed' });
  }
  const authCalls = context.authenticated.length;
  for (const path of ['/api/admin-extra', '/api/unknown']) {
    const response = await context.request(path);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('Location'), null);
    assert.deepEqual(await response.json(), { error: 'not_found' });
  }
  assert.equal(context.authenticated.length, authCalls);
});

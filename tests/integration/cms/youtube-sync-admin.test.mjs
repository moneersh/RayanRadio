import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';
import { ADMIN_EMAIL, csrfToken } from '../../../server/cms/auth.mjs';

test('YouTube synchronization requires CMS authentication and same-origin CSRF-protected POST', async () => {
  const origin = 'https://admin.rayanfm.net';
  const identity = { email: ADMIN_EMAIL, sub: 'admin', token: 'test' };
  let calls = 0;
  const env = { CMS_CSRF_SECRET: 'test-only-secret-with-thirty-two-characters', YOUTUBE_SYNC_ADMIN: {
    async status() { return { phase: 'idle' }; },
    async syncNow() { calls++; return { outcome: 'accepted' }; },
  } };
  const worker = createCmsWorker({ authenticate: async request => {
    if (request.headers.get('X-Test-Admin') !== 'yes') throw new CmsError('access_denied',403);
    return identity;
  }, logger: { error() {} } });
  const token = await csrfToken(identity,env);
  const path = '/api/admin/youtube-sync';
  const get = (suffix = '', method = 'GET', headers = {}) => worker.fetch(new Request(origin + path + suffix,{method,headers}),env);
  assert.equal((await get()).status,403);
  const admin = { 'X-Test-Admin': 'yes' };
  const status = await get('','GET',admin);
  assert.equal(status.status,200);
  assert.match(status.headers.get('Cache-Control'),/no-store/);
  assert.equal((await get('/refresh','GET',admin)).status,405);
  assert.equal((await get('/refresh','POST',{...admin,Origin:origin})).status,403);
  assert.equal((await get('/refresh','POST',{...admin,Origin:'https://other.example','X-CSRF-Token':token})).status,403);
  assert.equal(calls,0);
  const accepted = await get('/refresh','POST',{...admin,Origin:origin,'X-CSRF-Token':token});
  assert.equal(accepted.status,200);
  assert.equal((await accepted.json()).outcome,'accepted');
  assert.equal(calls,1);
});

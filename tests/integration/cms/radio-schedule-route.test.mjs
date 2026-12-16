import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';

const { Request } = globalThis;
const origin = 'https://admin.rayanfm.net';
const path = '/api/admin/analytics/radio/schedule';
const snapshot = {
  source: 'mediacp', timeZone: 'Asia/Damascus', date: '2026-12-05',
  updatedAt: '2026-12-04T04:00:00.000Z', stale: false,
  events: [{ id: 'event-1', title: 'Morning Show - BACKUP', type: 'playlist',
    startsAt: '2026-12-05T07:00:00.000Z', endsAt: '2026-12-05T09:00:00.000Z' }],
};

function setup({ signedIn = true, failure } = {}) {
  const calls = [];
  const worker = createCmsWorker({
    authenticate: async () => {
      calls.push('authenticate');
      if (!signedIn) throw new CmsError('sign_in_required', 401);
      return { email: 'rayanfm90.2@gmail.com', sub: 'manager' };
    },
    storeFactory: () => { throw new Error('Schedule reads must not access staff storage'); },
    radioStatus: () => { throw new Error('Schedule reads must not fetch listener totals'); },
    radioListeners: () => { throw new Error('Schedule reads must not fetch listener records'); },
    radioSchedule: async (date, context) => {
      calls.push({ date, context });
      if (failure) throw failure;
      return snapshot;
    },
    logger: { error() {} },
  });
  return { calls, request: (route = `${path}?date=2026-12-05`, options = {}, context) => worker.fetch(new Request(origin + route, options), {}, context) };
}

test('calendar reads authenticate first, remain private and forward the selected date and request context', async () => {
  const context = { waitUntil() {} };
  const signedIn = setup();
  const response = await signedIn.request(undefined, {}, context);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  assert.deepEqual(await response.json(), snapshot);
  assert.deepEqual(signedIn.calls, ['authenticate', { date: '2026-12-05', context }]);
  const anonymous = setup({ signedIn: false });
  assert.equal((await anonymous.request()).status, 401);
  assert.deepEqual(anonymous.calls, ['authenticate']);
});

test('unsupported schedule methods, query overrides, cross-site requests and public aliases cannot reach the source', async () => {
  const { request, calls } = setup();
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS']) {
    assert.equal((await request(undefined, { method })).status, 405);
  }
  for (const query of ['', '?date=', '?date=2026-12-05&date=2026-12-06', '?date=2026-12-05&url=https://evil.example', '?date=2026-12-05&refresh=1', '?date=tomorrow']) {
    assert.equal((await request(path + query)).status, 400);
  }
  for (const headers of [{ Origin: 'https://evil.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    assert.equal((await request(undefined, { headers })).status, 403);
  }
  assert.equal((await request('/api/radio/schedule?date=2026-12-05')).status, 400);
  for (const route of ['/api/public/radio/schedule?date=2026-12-05', `${path}/extra?date=2026-12-05`]) {
    assert.equal((await request(route)).status, 404);
  }
  assert.equal(calls.some(value => typeof value === 'object'), false);
});

test('calendar validation and provider failures stay fixed errors rather than empty schedules or manager-session failures', async () => {
  for (const [code, status] of [['radio_schedule_invalid_date', 400], ['radio_schedule_unavailable', 502], ['radio_schedule_timeout', 504]]) {
    const { request } = setup({ failure: new CmsError(code, status) });
    const response = await request();
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error: code });
  }
});

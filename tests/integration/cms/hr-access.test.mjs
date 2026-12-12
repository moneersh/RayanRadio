import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { generateKeyPair, SignJWT } from 'jose';
import { ADMIN_EMAIL, createAccessAuthenticator, csrfToken } from '../../../server/cms/auth.mjs';
import { hrIdentity, hrPermissions, handleHrMemberships } from '../../../server/cms/hr-access.mjs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';

function setup() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0019_hr.sql', import.meta.url), 'utf8'));
  const statement = (sql, values = []) => ({ bind: (...args) => statement(sql, args), async first() { return sqlite.prepare(sql).get(...values) || null; }, async all() { return { success: true, results: sqlite.prepare(sql).all(...values) }; }, async run() { return { success: true, meta: { changes: sqlite.prepare(sql).run(...values).changes } }; } });
  const db = { prepare: sql => statement(sql), async batch(operations) { sqlite.exec('BEGIN'); try { const results = []; for (const operation of operations) results.push(await operation.all()); sqlite.exec('COMMIT'); return results; } catch (error) { sqlite.exec('ROLLBACK'); throw error; } } };
  const env = { CMS_DB: db, CMS_ADMIN_EMAIL: ADMIN_EMAIL, CMS_ACCESS_TEAM_DOMAIN: 'https://hr-test.cloudflareaccess.com', CMS_ACCESS_AUD: 'hr-test-audience', CMS_CSRF_SECRET: 'test-only-csrf-secret-with-at-least-32-characters' };
  return { sqlite, env };
}

test('HR roles cannot grant hiring/deletion rights to reviewers or deletion rights to managers', () => {
  assert.ok(hrPermissions('super_admin').has('hr.applications.delete'));
  assert.equal(hrPermissions('hr_manager').has('hr.applications.delete'), false);
  for (const permission of ['hr.applications.hire', 'hr.applications.assign', 'hr.applications.export', 'hr.settings.manage']) assert.equal(hrPermissions('hr_reviewer').has(permission), false);
});

test('only Super Admin manages memberships, with revision conflicts, revocation and an audit trail', async () => {
  const f = setup();
  try {
    const admin = await hrIdentity({ email: ADMIN_EMAIL, sub: 'owner', token: 'session' }, f.env);
    const request = (method, input) => new Request('https://admin.rayanfm.net/api/admin/hr/members', { method, headers: { 'Content-Type': 'application/json' }, body: input ? JSON.stringify(input) : undefined });
    assert.equal((await handleHrMemberships(request('PUT', { email: 'reviewer@example.com', role: 'hr_reviewer', active: true }), f.env, admin)).status, 200);
    const reviewer = await hrIdentity({ email: 'reviewer@example.com' }, f.env);
    assert.equal(reviewer.cmsAccess, false);
    await assert.rejects(handleHrMemberships(request('GET'), f.env, reviewer), { code: 'access_denied' });
    await assert.rejects(handleHrMemberships(request('PUT', { email: ADMIN_EMAIL, role: 'hr_reviewer', active: false }), f.env, admin), { code: 'super_admin_immutable' });
    await assert.rejects(handleHrMemberships(request('PUT', { email: 'reviewer@example.com', role: 'hr_manager', active: true, revision: 99 }), f.env, admin), { code: 'revision_conflict' });
    await handleHrMemberships(request('DELETE', { email: 'reviewer@example.com', revision: 1 }), f.env, admin);
    await assert.rejects(hrIdentity({ email: 'reviewer@example.com' }, f.env), { code: 'access_denied' });
    assert.deepEqual(f.sqlite.prepare('SELECT action FROM hr_audit ORDER BY rowid').all().map(row => row.action), ['membership_saved', 'membership_revoked']);
  } finally { f.sqlite.close(); }
});

test('signed HR sessions enforce membership and CSRF, while existing CMS authentication remains owner-only', async () => {
  const f = setup();
  try {
    f.sqlite.prepare('INSERT INTO hr_memberships(email,role,active,updated_at,updated_by) VALUES(?,?,?,?,?)').run('reviewer@example.com', 'hr_reviewer', 1, new Date().toISOString(), ADMIN_EMAIL);
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const makeToken = email => new SignJWT({ email, type: 'app' }).setProtectedHeader({ alg: 'RS256' }).setSubject('hr-identity').setIssuer(f.env.CMS_ACCESS_TEAM_DOMAIN).setAudience(f.env.CMS_ACCESS_AUD).setIssuedAt().setExpirationTime('10m').sign(privateKey);
    const strict = createAccessAuthenticator({ resolveKeys: publicKey });
    const hr = createAccessAuthenticator({ resolveKeys: publicKey, authorizeEmail: async email => email === ADMIN_EMAIL || Boolean(await f.env.CMS_DB.prepare('SELECT email FROM hr_memberships WHERE email=? AND active=1').bind(email).first()) });
    let reached = 0;
    const worker = createCmsWorker({ authenticate: strict, authenticateHr: hr, logger: { error() {} }, hrApi: { async handleAdmin(_request, _env, identity) { reached++; return Response.json({ role: identity.hrRole }); } } });
    const token = await makeToken('reviewer@example.com');
    const call = (path, options = {}) => worker.fetch(new Request('https://admin.rayanfm.net' + path, { ...options, headers: { 'Cf-Access-Jwt-Assertion': token, ...options.headers } }), f.env);
    const session = await (await call('/api/admin/session')).json();
    assert.equal(session.hrRole, 'hr_reviewer'); assert.equal(session.cmsAccess, false);
    assert.equal((await call('/api/admin/staff')).status, 403);
    assert.equal((await call('/api/admin/hr/dashboard')).status, 200);
    assert.equal((await call('/api/admin/hr/applications', { method: 'PATCH', body: '{}' })).status, 403);
    assert.equal(reached, 1);
    const csrf = await csrfToken({ email: 'reviewer@example.com', sub: 'hr-identity', token }, f.env);
    assert.equal((await call('/api/admin/hr/applications', { method: 'PATCH', headers: { Origin: 'https://admin.rayanfm.net', 'X-CSRF-Token': csrf }, body: '{}' })).status, 200);
    f.sqlite.prepare('UPDATE hr_memberships SET active=0').run();
    assert.equal((await call('/api/admin/session')).status, 403);
  } finally { f.sqlite.close(); }
});

test('private unscanned-document POSTs require the owner Access session, same origin and CSRF token', async () => {
  const f = setup();
  try {
    const identity = { email: ADMIN_EMAIL, sub: 'owner', token: 'owner-access-session' };
    let reached = 0;
    const worker = createCmsWorker({ authenticateHr: async () => identity, logger: { error() {} }, hrApi: { async handleAdmin() { reached++; return new Response('private document'); } } });
    const url = 'https://admin.rayanfm.net/api/admin/hr/files/private-file/download-unscanned';
    const call = headers => worker.fetch(new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ acknowledge_unscanned: true }) }), f.env);
    assert.equal((await call({})).status, 403);
    assert.equal((await call({ Origin: 'https://admin.rayanfm.net' })).status, 403);
    const csrf = await csrfToken(identity, f.env);
    assert.equal((await call({ Origin: 'https://attacker.example', 'X-CSRF-Token': csrf })).status, 403);
    assert.equal((await call({ Origin: 'https://admin.rayanfm.net', 'X-CSRF-Token': csrf, 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.equal(reached, 0);
    assert.equal((await call({ Origin: 'https://admin.rayanfm.net', 'X-CSRF-Token': csrf })).status, 200);
    assert.equal(reached, 1);
  } finally { f.sqlite.close(); }
});

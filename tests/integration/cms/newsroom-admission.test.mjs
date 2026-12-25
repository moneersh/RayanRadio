import { DEFAULT_NEWSROOM_ROLES } from '../../../shared/newsroom-roles.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createLocalJWKSet, exportJWK, generateKeyPair, jwtVerify, SignJWT } from 'jose';
import { ADMIN_EMAIL, createAccessAuthenticator } from '../../../server/cms/auth.mjs';
import { createNewsroomAdmission, NEWSROOM_ADMISSION_EVALUATE_PATH, NEWSROOM_ADMISSION_KEYS_PATH, NEWSROOM_ADMISSION_ORIGIN } from '../../../server/cms/newsroom-admission.mjs';
import { createNewsroomAuthenticator } from '../../../server/cms/newsroom-access.mjs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';

const now = Date.parse('2026-12-25T08:00:00Z');
const seconds = Math.floor(now / 1000);
const tenant = await generateKeyPair('RS256', { extractable: true });
const signer = await generateKeyPair('RS256', { extractable: true });
const foreign = await generateKeyPair('RS256', { extractable: true });
const signingJwk = { ...await exportJWK(signer.privateKey), kid: 'newsroom-admission-test', alg: 'RS256', use: 'sig', unexpected_private_note: 'must-never-be-public' };
const nonce = 'evaluation-nonce-123456789';

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('CREATE TABLE newsroom_memberships(email TEXT PRIMARY KEY,role TEXT,active INTEGER,category_ids_json TEXT,can_publish INTEGER,can_publish_announcements INTEGER,can_publish_breaking_news INTEGER); CREATE TABLE hr_memberships(email TEXT PRIMARY KEY,role TEXT,active INTEGER); CREATE TABLE newsroom_roles(id TEXT PRIMARY KEY,permissions_json TEXT,active INTEGER,deleted_at INTEGER);');
  for(const role of DEFAULT_NEWSROOM_ROLES)sqlite.prepare('INSERT INTO newsroom_roles VALUES(?,?,1,NULL)').run(role.id,JSON.stringify(role.permissions));
  const sessions = [];
  const statement = (sql, values = []) => ({ bind: (...args) => statement(sql, args), async first() { return sqlite.prepare(sql).get(...values) || null; } });
  const db = { prepare: sql => statement(sql), withSession(bookmark) { sessions.push(bookmark); return this; } };
  const env = { CMS_DB: db, CMS_ACCESS_TEAM_DOMAIN: 'https://newsroom-test.cloudflareaccess.com', CMS_ADMIN_EMAIL: ADMIN_EMAIL,
    CMS_ACCESS_AUD: 'staff-app-audience', CMS_CSRF_SECRET: 'test-only-csrf-secret-that-is-at-least-32-characters', CMS_NEWSROOM_ADMISSION_JWK: JSON.stringify(signingJwk) };
  const admission = createNewsroomAdmission({ resolveKeys: tenant.publicKey, now: () => now });
  const token = (claims = {}, key = tenant.privateKey, protectedHeader = {}) => new SignJWT({ exp: seconds + 120, nonce, identity: { email: 'editor@example.test' }, ...claims })
    .setProtectedHeader({ alg: 'RS256', ...protectedHeader }).sign(key);
  const request = (body, options = {}) => new Request(NEWSROOM_ADMISSION_ORIGIN + NEWSROOM_ADMISSION_EVALUATE_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...options });
  const call = async (claims, options) => admission.handle(request({ token: await token(claims) }, options), env);
  const decision = async claims => {
    const result = await call(claims);
    assert.equal(result.status, 200);
    const signed = await result.json();
    assert.deepEqual(Object.keys(signed), ['token']);
    const verified = await jwtVerify(signed.token, signer.publicKey, { algorithms: ['RS256'], currentDate: new Date(now) });
    assert.deepEqual(verified.protectedHeader, { alg: 'RS256', kid: signingJwk.kid, typ: 'JWT' });
    assert.deepEqual(Object.keys(verified.payload).sort(), ['exp', 'iat', 'nonce', 'success']);
    assert.equal(verified.payload.nonce, claims?.nonce ?? nonce);
    assert.equal(verified.payload.iat, seconds); assert.equal(verified.payload.exp, seconds + 60);
    return verified.payload.success;
  };
  const member = (email, role = 'writer', active = 1, table = 'newsroom_memberships') => sqlite.prepare(`INSERT OR REPLACE INTO ${table}(email,role,active) VALUES(?,?,?)`).run(email, role, active);
  return { sqlite, db, sessions, env, admission, token, request, call, decision, member };
}

test('admission exposes only the public signing key, including when the secret contains unexpected private properties', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  const result = await f.admission.handle(new Request(NEWSROOM_ADMISSION_ORIGIN + NEWSROOM_ADMISSION_KEYS_PATH), f.env);
  assert.equal(result.status, 200); assert.equal(result.headers.get('Cache-Control'), 'no-store');
  assert.equal(result.headers.get('X-Content-Type-Options'), 'nosniff');
  const keys = await result.json();
  assert.deepEqual(keys, { keys: [{ kty: 'RSA', n: signingJwk.n, e: signingJwk.e, kid: signingJwk.kid, alg: 'RS256', use: 'sig' }] });
  const serialized = JSON.stringify(keys);
  for (const value of [signingJwk.d, signingJwk.p, signingJwk.q, signingJwk.dp, signingJwk.dq, signingJwk.qi, signingJwk.unexpected_private_note]) assert.ok(!serialized.includes(value));
  const signed = await f.token({ identity: { email: ADMIN_EMAIL } });
  const resultToken = await (await f.admission.handle(f.request({ token: signed }), f.env)).json();
  const verified = await jwtVerify(resultToken.token, createLocalJWKSet(keys), { algorithms: ['RS256'], currentDate: new Date(now) });
  assert.equal(verified.payload.success, true);
  const head = await f.admission.handle(new Request(NEWSROOM_ADMISSION_ORIGIN + NEWSROOM_ADMISSION_KEYS_PATH, { method: 'HEAD' }), f.env);
  assert.equal(head.status, 200); assert.equal(await head.text(), '');
});

test('signed callbacks admit the single bootstrap owner, four active staff roles and valid independent HR roles only', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  assert.equal(await f.decision({ identity: { email: ADMIN_EMAIL } }), true);
  for (const role of ['manager', 'publisher', 'writer','broadcaster']) {
    f.member('editor@example.test', role); assert.equal(await f.decision(), true);
  }
  f.member('editor@example.test', 'owner'); assert.equal(await f.decision(), false);
  f.member('editor@example.test', 'unknown'); assert.equal(await f.decision(), false);
  f.member('editor@example.test', 'manager', 0); assert.equal(await f.decision(), false);
  for (const role of ['hr_manager', 'hr_reviewer']) {
    f.member('editor@example.test', role, 1, 'hr_memberships'); assert.equal(await f.decision(), true);
  }
  f.member('editor@example.test', 'super_admin', 1, 'hr_memberships'); assert.equal(await f.decision(), false);
  assert.equal(await f.decision({ identity: { email: 'unknown@example.test' } }), false);
});

test('a saved membership and an immediate revocation are reflected by primary reads without external policy updates', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  const sameCallback = await f.token();
  const decide = async () => {
    const result = await f.admission.handle(f.request({ token: sameCallback }), f.env);
    const { token } = await result.json();
    return (await jwtVerify(token, signer.publicKey, { currentDate: new Date(now) })).payload.success;
  };
  assert.equal(await decide(), false);
  f.member('editor@example.test', 'manager'); assert.equal(await decide(), true);
  f.member('editor@example.test', 'manager', 0); assert.equal(await decide(), false);
  f.member('editor@example.test', 'hr_reviewer', 1, 'hr_memberships'); assert.equal(await decide(), true);
  assert.deepEqual(f.sessions, Array(4).fill('first-primary'));
  assert.equal(await f.decision({ identity: { email: 'EDITOR@EXAMPLE.TEST' } }), true);
});

test('admission rejects foreign signatures, wrong algorithms and ordinary app-session tokens without following JOSE URLs', async t => {
  const f = fixture(); t.after(() => f.sqlite.close()); f.member('editor@example.test');
  for (const token of [await f.token({}, foreign.privateKey, { jku: 'https://foreign.example/keys', x5u: 'https://foreign.example/cert' }),
    await new SignJWT({ exp: seconds + 120, nonce, identity: { email: ADMIN_EMAIL } }).setProtectedHeader({ alg: 'HS256' }).sign(new Uint8Array(32)),
    await f.token({ nonce: undefined, identity: undefined, type: 'app', email: ADMIN_EMAIL })]) {
    const result = await f.admission.handle(f.request({ token }), f.env);
    assert.equal(result.status, 401); assert.deepEqual(await result.json(), { error: 'admission_token_invalid' });
  }
  const legitimate = await f.token({}, tenant.privateKey, { jku: 'https://untrusted.example/keys', x5u: 'https://untrusted.example/cert' });
  assert.equal((await f.admission.handle(f.request({ token: legitimate }), f.env)).status, 200);
  assert.equal(f.sessions.length, 1);
});

for (const [name, claims] of [
  ['expired token', { exp: seconds - 1 }], ['missing expiration', { exp: undefined }], ['invalid expiration', { exp: 'tomorrow' }],
  ['missing nonce', { nonce: undefined }], ['empty nonce', { nonce: '' }], ['oversized nonce', { nonce: 'x'.repeat(513) }],
  ['whitespace nonce', { nonce: 'unsafe nonce' }], ['control nonce', { nonce: 'unsafe\nnonce' }], ['non-string nonce', { nonce: 123 }],
  ['missing identity', { identity: undefined }], ['array identity', { identity: [] }], ['invalid email', { identity: { email: 'not-an-email' } }],
  ['oversized email', { identity: { email: 'x'.repeat(255) + '@example.test' } }], ['future issue time', { iat: seconds + 30 }],
  ['invalid issue time', { iat: 'later' }], ['future not-before time', { nbf: seconds + 30 }],
]) test(`admission fails closed for ${name}`, async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  const result = await f.call(claims); assert.equal(result.status, 401); assert.equal(f.sessions.length, 0);
});

test('admission bounds and validates request bodies before membership access', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  const valid = await f.token();
  for (const [body, options, status] of [
    [{ token: valid }, { headers: { 'Content-Type': 'text/plain' } }, 415],
    [{ token: valid }, { headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' } }, 415],
    [{ token: valid }, { headers: { 'Content-Type': 'application/json', 'Content-Length': '32769' } }, 413],
    [{ token: valid }, { body: '{invalid' }, 400], [[], {}, 400], [{ token: valid, email: ADMIN_EMAIL }, {}, 400],
    [{ token: '' }, {}, 400], [{ token: 'x'.repeat(24577) }, {}, 400], [{ token: 'x'.repeat(32769) }, {}, 413],
    [{ token: valid }, { body: new Uint8Array([123, 34, 120, 34, 58, 34, 255, 34, 125]) }, 400],
  ]) {
    const result = await f.admission.handle(f.request(body, options), f.env);
    assert.equal(result.status, status);
  }
  assert.equal(f.sessions.length, 0);
});

test('admission limits hosts, paths, query strings and methods to the declared callback contract', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  for (const url of ['https://other.example' + NEWSROOM_ADMISSION_KEYS_PATH, 'http://admin.rayanfm.net' + NEWSROOM_ADMISSION_KEYS_PATH,
    NEWSROOM_ADMISSION_ORIGIN + NEWSROOM_ADMISSION_KEYS_PATH + '?callback=other']) {
    assert.equal((await f.admission.handle(new Request(url), f.env)).status, 404);
  }
  for (const path of [NEWSROOM_ADMISSION_KEYS_PATH + '/', '/api/access/other', '/api/admin/newsroom/evaluate']) assert.equal(await f.admission.handle(new Request(NEWSROOM_ADMISSION_ORIGIN + path), f.env), null);
  for (const [path, methods, allow] of [[NEWSROOM_ADMISSION_KEYS_PATH, ['POST', 'PUT', 'OPTIONS'], 'GET, HEAD'], [NEWSROOM_ADMISSION_EVALUATE_PATH, ['GET', 'HEAD', 'DELETE'], 'POST']]) {
    for (const method of methods) {
      const result = await f.admission.handle(new Request(NEWSROOM_ADMISSION_ORIGIN + path, { method }), f.env);
      assert.equal(result.status, 405); assert.equal(result.headers.get('Allow'), allow);
    }
  }
});

test('missing, unsafe or unavailable signing/database configuration fails closed without exposing credentials or identity', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  const callback = await f.token({ identity: { email: ADMIN_EMAIL } });
  for (const change of [{ CMS_NEWSROOM_ADMISSION_JWK: undefined }, { CMS_NEWSROOM_ADMISSION_JWK: '{invalid' },
    { CMS_NEWSROOM_ADMISSION_JWK: JSON.stringify({ kty: 'RSA', n: signingJwk.n, e: signingJwk.e, kid: 'public-only' }) },
    { CMS_ACCESS_TEAM_DOMAIN: 'https://newsroom-test.cloudflareaccess.com/untrusted' }, { CMS_ADMIN_EMAIL: 'other@example.test' }, { CMS_DB: undefined }]) {
    const result = await f.admission.handle(f.request({ token: callback }), { ...f.env, ...change });
    assert.equal(result.status, 503); assert.deepEqual(await result.json(), { error: 'admission_unavailable' });
  }
  const unavailable = { ...f.env, CMS_DB: { prepare() { throw Error('private database details'); } } };
  const result = await f.admission.handle(f.request({ token: await f.token() }), unavailable);
  assert.equal(result.status, 503); assert.deepEqual(await result.json(), { error: 'admission_unavailable' });
});

test('changing the signing secret replaces the public key and response signature without retaining private metadata', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  await f.decision({ identity: { email: ADMIN_EMAIL } });
  f.env.CMS_NEWSROOM_ADMISSION_JWK = JSON.stringify({ ...await exportJWK(foreign.privateKey), kid: 'rotated-key' });
  const keys = await (await f.admission.handle(new Request(NEWSROOM_ADMISSION_ORIGIN + NEWSROOM_ADMISSION_KEYS_PATH), f.env)).json();
  const result = await f.call({ identity: { email: ADMIN_EMAIL } });
  const signed = await result.json();
  const { payload, protectedHeader } = await jwtVerify(signed.token, createLocalJWKSet(keys), { currentDate: new Date(now) });
  assert.equal(payload.success, true); assert.equal(protectedHeader.kid, 'rotated-key');
  assert.deepEqual(Object.keys(keys.keys[0]).sort(), ['alg', 'e', 'kid', 'kty', 'n', 'use']);
});

test('the real Worker exposes signed admission callbacks without a CMS session and reflects saved or revoked roles', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  const worker = createCmsWorker({ newsroomAdmission: f.admission, authenticate: () => { throw Error('An admission callback must not use a CMS session'); },
    storeFactory: () => { throw Error('An admission callback must not load unrelated CMS data'); }, logger: { error() {} } });
  const signed = await f.token();
  const decide = async () => {
    const result = await worker.fetch(f.request({ token: signed }), f.env);
    assert.equal(result.status, 200);
    const { token } = await result.json();
    return (await jwtVerify(token, signer.publicKey, { algorithms: ['RS256'], currentDate: new Date(now) })).payload.success;
  };
  assert.equal(await decide(), false);
  f.member('editor@example.test', 'manager'); assert.equal(await decide(), true);
  f.member('editor@example.test', 'manager', 0); assert.equal(await decide(), false);
  const keys = await worker.fetch(new Request(NEWSROOM_ADMISSION_ORIGIN + NEWSROOM_ADMISSION_KEYS_PATH), f.env);
  assert.equal(keys.status, 200); assert.equal((await keys.json()).keys[0].kid, signingJwk.kid);
  const unsigned = await worker.fetch(f.request({ token: 'unsigned' }), f.env);
  assert.equal(unsigned.status, 401);
});

test('Worker admission routes preserve protected API authorization and reject other hosts, paths, methods and queries', async t => {
  const f = fixture(); t.after(() => f.sqlite.close());
  const worker = createCmsWorker({ newsroomAdmission: f.admission,
    authenticate: createAccessAuthenticator({ resolveKeys: tenant.publicKey, now: () => now }),
    authenticateNewsroom: createNewsroomAuthenticator({ resolveKeys: tenant.publicKey, now: () => now }), logger: { error() {} } });
  f.member('legacy-owner@example.test', 'owner');
  for (const email of ['unassigned@example.test', 'legacy-owner@example.test']) {
    const session = await new SignJWT({ email, type: 'app' }).setProtectedHeader({ alg: 'RS256' })
      .setSubject('verified-google-' + email).setIssuer(f.env.CMS_ACCESS_TEAM_DOMAIN).setAudience(f.env.CMS_ACCESS_AUD).setIssuedAt(seconds).setExpirationTime(seconds + 120).sign(tenant.privateKey);
    for (const path of ['/api/admin/session', '/api/admin/staff', '/api/admin/newsroom/members', '/api/admin/login']) {
      const result = await worker.fetch(new Request(NEWSROOM_ADMISSION_ORIGIN + path, { headers: { 'Cf-Access-Jwt-Assertion': session } }), f.env);
      assert.equal(result.status, 403); assert.deepEqual(await result.json(), { error: 'access_denied' });
    }
  }
  for (const [url, method, status] of [
    ['https://other.example' + NEWSROOM_ADMISSION_KEYS_PATH, 'GET', 404],
    [NEWSROOM_ADMISSION_ORIGIN + NEWSROOM_ADMISSION_KEYS_PATH + '?other=1', 'GET', 404],
    [NEWSROOM_ADMISSION_ORIGIN + NEWSROOM_ADMISSION_EVALUATE_PATH + '/', 'GET', 404],
    [NEWSROOM_ADMISSION_ORIGIN + NEWSROOM_ADMISSION_EVALUATE_PATH, 'GET', 405],
    [NEWSROOM_ADMISSION_ORIGIN + NEWSROOM_ADMISSION_KEYS_PATH, 'POST', 405],
  ]) assert.equal((await worker.fetch(new Request(url, { method }), f.env)).status, status);
});

test('custom catalog roles enter admission and current catalog retirement or privilege revocation denies the same signed callback',async t=>{
  const f=fixture();t.after(()=>f.sqlite.close());
  f.sqlite.prepare('INSERT INTO newsroom_roles(id,permissions_json,active,deleted_at) VALUES(?,?,1,NULL)').run('custom-role','["newsroom.access","newsroom.posts.read"]');
  f.member('editor@example.test','custom-role');assert.equal(await f.decision(),true);
  for(const change of ["permissions_json='[]'","active=0","deleted_at=123","permissions_json='[\"newsroom.access\",\"unknown\"]'"]){
    f.sqlite.exec('SAVEPOINT role_admission');f.sqlite.exec('UPDATE newsroom_roles SET '+change+" WHERE id='custom-role'");assert.equal(await f.decision(),false,change);f.sqlite.exec('ROLLBACK TO role_admission; RELEASE role_admission');
  }
  assert.equal(await f.decision(),true);assert.ok(f.sessions.every(value=>value==='first-primary'));
});

import { createRemoteJWKSet, importJWK, jwtVerify, SignJWT } from 'jose';
import { ADMIN_EMAIL } from './auth.mjs';
import { currentMemberCapabilitySql } from './newsroom-roles.mjs';

export const NEWSROOM_ADMISSION_ORIGIN = 'https://admin.rayanfm.net';
export const NEWSROOM_ADMISSION_EVALUATE_PATH = '/api/access/newsroom/evaluate';
export const NEWSROOM_ADMISSION_KEYS_PATH = '/api/access/newsroom/keys';
const maximumBodyBytes = 32768;
const maximumTokenLength = 24576;
const emailPattern = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };
const response = (body, status = 200, extra = {}) => Response.json(body, { status, headers: { ...headers, ...extra } });
const validNonce = nonce => typeof nonce === 'string' && nonce.length > 0 && nonce.length <= 512
  && !/[\u0000-\u0020\u007f]/.test(nonce);

class AdmissionInputError extends Error {
  constructor(status) { super('admission_request_invalid'); this.status = status; }
}

async function requestToken(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || '') || request.headers.has('Content-Encoding')) throw new AdmissionInputError(415);
  const contentLength = request.headers.get('Content-Length');
  if (contentLength && (!/^\d+$/.test(contentLength) || Number(contentLength) > maximumBodyBytes)) throw new AdmissionInputError(413);
  const reader = request.body?.getReader();
  if (!reader) throw new AdmissionInputError(400);
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > maximumBodyBytes) throw new AdmissionInputError(413);
      chunks.push(part.value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  let input;
  try { input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new AdmissionInputError(400); }
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 1
    || typeof input.token !== 'string' || input.token.length === 0 || input.token.length > maximumTokenLength) throw new AdmissionInputError(400);
  return input.token;
}

function tenantIssuer(env) {
  const issuer = env.CMS_ACCESS_TEAM_DOMAIN;
  if (typeof issuer !== 'string' || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com\/?$/.test(issuer)
    || env.CMS_ADMIN_EMAIL !== ADMIN_EMAIL) throw new Error('admission_unavailable');
  return issuer.replace(/\/$/, '');
}

async function permitted(email, env) {
  if (typeof env.CMS_DB?.prepare !== 'function') throw new Error('admission_unavailable');
  if (email === ADMIN_EMAIL) return true;
  // Re-read the primary for every callback: a saved role and a revocation both
  // take effect without maintaining a second allowlist in Cloudflare Access.
  const db = typeof env.CMS_DB.withSession === 'function' ? env.CMS_DB.withSession('first-primary') : env.CMS_DB;
  const row = await db.prepare(`SELECT 1 AS permitted WHERE ${currentMemberCapabilitySql('?','newsroom.access')}
    UNION ALL SELECT 1 AS permitted FROM hr_memberships
    WHERE email=? AND active=1 AND role IN ('hr_manager','hr_reviewer') LIMIT 1`).bind(email, email).first();
  return row?.permitted === 1;
}

/** Cloudflare Access external evaluation; no Cloudflare management credential. */
export function createNewsroomAdmission({ resolveKeys, now = Date.now } = {}) {
  let cachedSecret, signingPromise, cachedIssuer, tenantKeys;
  const signingKey = async env => {
    const secret = env.CMS_NEWSROOM_ADMISSION_JWK;
    if (typeof secret !== 'string' || secret.length < 100 || secret.length > 16384) throw new Error('admission_unavailable');
    if (secret !== cachedSecret) {
      cachedSecret = secret;
      signingPromise = (async () => {
        const input = JSON.parse(secret);
        if (!input || input.kty !== 'RSA' || typeof input.kid !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(input.kid)
          || input.alg !== undefined && input.alg !== 'RS256' || input.use !== undefined && input.use !== 'sig'
          || typeof input.d !== 'string') throw new Error('admission_unavailable');
        const jwk = { kty: 'RSA' };
        for (const field of ['n', 'e', 'd', 'p', 'q', 'dp', 'dq', 'qi']) {
          if (typeof input[field] !== 'string' || !/^[A-Za-z0-9_-]+$/.test(input[field])) throw new Error('admission_unavailable');
          jwk[field] = input[field];
        }
        const key = await importJWK(jwk, 'RS256');
        if (key.algorithm.modulusLength < 2048) throw new Error('admission_unavailable');
        // Construct public metadata from an allowlist; never spread a private
        // JWK, even if an unexpected property has been added to the secret.
        return { key, publicKey: { kty: 'RSA', n: jwk.n, e: jwk.e, kid: input.kid, alg: 'RS256', use: 'sig' } };
      })();
    }
    return signingPromise;
  };
  const handle = async (request, env) => {
    const url = new URL(request.url);
    if (![NEWSROOM_ADMISSION_EVALUATE_PATH, NEWSROOM_ADMISSION_KEYS_PATH].includes(url.pathname)) return null;
    if (url.origin !== NEWSROOM_ADMISSION_ORIGIN || url.search) return response({ error: 'not_found' }, 404);
    const keysRequest = url.pathname === NEWSROOM_ADMISSION_KEYS_PATH;
    const allowedMethods = keysRequest ? ['GET', 'HEAD'] : ['POST'];
    if (!allowedMethods.includes(request.method)) return response({ error: 'method_not_allowed' }, 405, { Allow: allowedMethods.join(', ') });
    let signing, issuer;
    try {
      issuer = tenantIssuer(env);
      signing = await signingKey(env);
    } catch { return response({ error: 'admission_unavailable' }, 503); }
    if (keysRequest) {
      const result = response({ keys: [signing.publicKey] });
      return request.method === 'HEAD' ? new Response(null, { status: result.status, headers: result.headers }) : result;
    }
    let token;
    try { token = await requestToken(request); }
    catch (error) { return response({ error: 'admission_request_invalid' }, error instanceof AdmissionInputError ? error.status : 400); }
    let claims;
    try {
      if (!resolveKeys && issuer !== cachedIssuer) {
        cachedIssuer = issuer;
        tenantKeys = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`), { timeoutDuration: 5000, cooldownDuration: 30000, cacheMaxAge: 3600000 });
      }
      ({ payload: claims } = await jwtVerify(token, resolveKeys || tenantKeys, { algorithms: ['RS256'], currentDate: new Date(now()), requiredClaims: ['exp'] }));
      // External-evaluation JWTs do not require the app-session iss/aud shape.
      // The pinned tenant keys, signed identity and nonce bind this callback.
      if (!validNonce(claims.nonce) || !claims.identity || typeof claims.identity !== 'object' || Array.isArray(claims.identity)
        || typeof claims.identity.email !== 'string' || claims.identity.email.length > 254 || !emailPattern.test(claims.identity.email)
        || claims.iat !== undefined && (!Number.isFinite(claims.iat) || claims.iat > Math.floor(now() / 1000) + 5)) throw new Error('invalid_token');
    } catch { return response({ error: 'admission_token_invalid' }, 401); }
    try {
      const success = await permitted(claims.identity.email.toLowerCase(), env);
      const issuedAt = Math.floor(now() / 1000);
      const result = await new SignJWT({ success, nonce: claims.nonce }).setProtectedHeader({ alg: 'RS256', kid: signing.publicKey.kid, typ: 'JWT' })
        .setIssuedAt(issuedAt).setExpirationTime(issuedAt + 60).sign(signing.key);
      return response({ token: result });
    } catch { return response({ error: 'admission_unavailable' }, 503); }
  };
  return { handle };
}

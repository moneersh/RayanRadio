import { createRemoteJWKSet, jwtVerify } from 'jose';
import { CmsError } from './errors.mjs';

export const ADMIN_EMAIL = 'rayanfm90.2@gmail.com';
const keySets = new Map();

function configuration(env) {
  const issuer = String(env.CMS_ACCESS_TEAM_DOMAIN || '').replace(/\/$/, '');
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer)
    || typeof env.CMS_ACCESS_AUD !== 'string' || !env.CMS_ACCESS_AUD.trim()
    || env.CMS_ADMIN_EMAIL !== ADMIN_EMAIL
    || typeof env.CMS_CSRF_SECRET !== 'string' || env.CMS_CSRF_SECRET.length < 32) {
    throw new CmsError('cms_auth_not_configured');
  }
  return { issuer, audience: env.CMS_ACCESS_AUD };
}

/** Access must use the Google identity provider and an exact-email allow policy. */
export function createAccessAuthenticator({ resolveKeys, now = Date.now, authorizeEmail = email => email === ADMIN_EMAIL } = {}) {
  return async (request, env) => {
    const { issuer, audience } = configuration(env);
    const token = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!token || token.length > 16384) throw new CmsError('sign_in_required', 401);
    try {
      let keys = resolveKeys;
      if (!keys) {
        if (!keySets.has(issuer)) keySets.set(issuer, createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`), {
          timeoutDuration: 5000, cooldownDuration: 30000, cacheMaxAge: 3600000,
        }));
        keys = keySets.get(issuer);
      }
      const { payload } = await jwtVerify(token, keys, {
        issuer, audience, algorithms: ['RS256'], clockTolerance: 5,
        currentDate: new Date(now()), requiredClaims: ['sub', 'email', 'iat', 'exp'], maxTokenAge: '24h',
      });
      if (typeof payload.sub !== 'string' || !payload.sub || typeof payload.email !== 'string'
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email) || payload.email.length > 254 || payload.iat > Math.floor(now() / 1000) + 5
        || payload.type !== 'app') throw new Error('unauthorized_identity');
      const email = payload.email.toLowerCase();
      if (!await authorizeEmail(email, env)) throw new Error('unauthorized_identity');
      return { email, sub: payload.sub, token };
    } catch {
      throw new CmsError('access_denied', 403);
    }
  };
}

export const authenticateAccess = createAccessAuthenticator();

export async function csrfToken(identity, env) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.CMS_CSRF_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const value = `${identity.sub}\n${identity.email}\n${identity.token}`;
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)));
  return Array.from(signature, byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function assertMutation(request, identity, env) {
  const expectedOrigin = new URL(request.url).origin;
  if (request.headers.get('Origin') !== expectedOrigin || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    throw new CmsError('same_origin_required', 403);
  }
  const expected = await csrfToken(identity, env);
  const provided = request.headers.get('X-CSRF-Token') || '';
  let difference = expected.length ^ provided.length;
  for (let i = 0; i < expected.length; i++) difference |= expected.charCodeAt(i) ^ (provided.charCodeAt(i) || 0);
  if (difference !== 0) throw new CmsError('csrf_token_invalid', 403);
}

/* global atob */
import { ADMIN_EMAIL } from './auth.mjs';
import { CmsError } from './errors.mjs';

export const FACEBOOK_REDIRECT_URI = 'https://admin.rayanfm.net/api/admin/oauth/facebook/callback';
const GRAPH_VERSION = 'v27.0';
const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;
const COOKIE = '__Host-rayan-facebook-oauth';
const COOKIE_OPTIONS = 'Path=/; HttpOnly; Secure; SameSite=Lax';
export const clearFacebookCookie = `${COOKIE}=; ${COOKIE_OPTIONS}; Max-Age=0`;
const REQUIRED_SCOPES = ['pages_show_list', 'pages_read_engagement', 'read_insights'];
const REPORT_SCOPES = [...REQUIRED_SCOPES, 'pages_manage_engagement'];
const encoder = new TextEncoder();
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const failure = (code, status = 502) => new CmsError(`facebook_oauth_${code}`, status);
const reconnect = () => new CmsError('facebook_analytics_reconnect_required', 401);
const identifier = value => typeof value === 'string' && /^[1-9]\d{0,24}$/.test(value);
const credential = value => typeof value === 'string' && value.length >= 8 && value.length <= 8192 && /^[\x21-\x7e]+$/.test(value);
const b64 = value => btoa(String.fromCharCode(...value)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
const unb64 = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), character => character.charCodeAt(0));
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const hash = async value => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
const sufficient = scopes => REQUIRED_SCOPES.every(scope => scopes.includes(scope));

function owner(identity) {
  if (identity?.email !== ADMIN_EMAIL || typeof identity.sub !== 'string' || !identity.sub
    || identity.sub.length > 512 || /[\u0000-\u001f\u007f]/u.test(identity.sub)) throw new CmsError('access_denied', 403);
}

function configuration(env) {
  if (!object(env) || !identifier(env.META_APP_ID) || !credential(env.META_APP_SECRET)
    || !identifier(env.META_LOGIN_CONFIG_ID) || !identifier(env.META_OWNER_USER_ID)
    || !identifier(env.META_PAGE_ID) || env.META_GRAPH_VERSION !== GRAPH_VERSION
    || !/^[A-Za-z0-9_-]{43}$/.test(env.CMS_OAUTH_ENCRYPTION_KEY || '')
    || unb64(env.CMS_OAUTH_ENCRYPTION_KEY).length !== 32 || typeof env.CMS_DB?.prepare !== 'function') throw failure('not_configured', 503);
  return { appId: env.META_APP_ID, appSecret: env.META_APP_SECRET, loginConfigId: env.META_LOGIN_CONFIG_ID,
    profileId: env.META_OWNER_USER_ID, pageId: env.META_PAGE_ID, encryptionKey: env.CMS_OAUTH_ENCRYPTION_KEY };
}

function database(env) {
  if (typeof env.CMS_DB?.prepare !== 'function') throw new CmsError('cms_storage_not_configured', 503);
  return env.CMS_DB;
}
async function storage(operation) {
  try { return await operation(); }
  catch (error) { if (error instanceof CmsError) throw error; throw new CmsError('cms_storage_unavailable', 503); }
}
const connectionRow = env => typeof env.CMS_DB?.prepare === 'function'
  ? storage(() => database(env).prepare('SELECT * FROM cms_facebook_oauth_connections WHERE id=1').first()) : null;
const configHash = config => hash(JSON.stringify(config));
const purpose = config => `facebook:page:${config.appId}:${config.pageId}:${config.profileId}`;
const cryptKey = config => crypto.subtle.importKey('raw', unb64(config.encryptionKey), 'AES-GCM', false, ['encrypt', 'decrypt']);

async function encrypt(value, config) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(purpose(config)) }, await cryptKey(config), encoder.encode(value));
  return `v1.${b64(iv)}.${b64(new Uint8Array(ciphertext))}`;
}
async function decrypt(value, config) {
  try {
    if (typeof value !== 'string' || value.length > 16384 || !/^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+$/.test(value)) throw new Error();
    const [, iv, ciphertext] = value.split('.');
    const result = new TextDecoder('utf-8', { fatal: true }).decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv), additionalData: encoder.encode(purpose(config)) }, await cryptKey(config), unb64(ciphertext)));
    if (!credential(result)) throw new Error();
    return result;
  } catch { throw reconnect(); }
}

function savedScopes(value) {
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed) || parsed.length > REPORT_SCOPES.length || parsed.some(scope => !REPORT_SCOPES.includes(scope))
      || new Set(parsed).size !== parsed.length) throw new Error();
    return parsed;
  } catch { throw reconnect(); }
}
function deadline(row) {
  const values = [row.token_expires_at, row.data_access_expires_at].filter(value => value !== null);
  if (values.some(value => !Number.isSafeInteger(value) || value <= 0)) throw reconnect();
  return values.length ? Math.min(...values) : null;
}
function validateRow(row, config, now) {
  if (row.disabled !== 0 || row.app_id !== config.appId || row.profile_id !== config.profileId || row.page_id !== config.pageId
    || typeof row.page_name !== 'string' || !row.page_name.trim() || row.page_name.length > 300
    || !Number.isSafeInteger(row.connected_at) || row.connected_at <= 0) throw reconnect();
  const expiresAt = deadline(row);
  if (expiresAt !== null && expiresAt <= now) throw reconnect();
  const scopes = savedScopes(row.scopes_json);
  if (!sufficient(scopes)) throw reconnect();
  return { scopes, expiresAt };
}

/** One owner authorizes the pinned Page. The CMS never stores a Facebook User token. */
export function createFacebookOAuth({ fetchImpl = globalThis.fetch, now = Date.now, logger = console } = {}) {
  async function metaJson(path, { token, fields, body, signal } = {}) {
    const url = new URL(`${GRAPH}/${path}`);
    if (fields) for (const [key, value] of Object.entries(fields)) url.searchParams.set(key, value);
    const controller = new AbortController();
    const requestSignal = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
    let timer, abort;
    try {
      if (requestSignal.aborted) throw failure('timeout', 504);
      return await Promise.race([(async () => {
        const response = await fetchImpl(url.href, { method: body ? 'POST' : 'GET', redirect: 'manual', signal: requestSignal,
          headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
          ...(body ? { body: new URLSearchParams(body).toString() } : {}) });
        if (response.status >= 300 && response.status < 400) { void response.body?.cancel().catch(() => {}); throw failure('unavailable'); }
        if (!response.body || !response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) throw failure('invalid_response');
        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8', { fatal: true });
        let size = 0, text = '';
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 65536) { void reader.cancel().catch(() => {}); throw failure('invalid_response'); }
            text += decoder.decode(value, { stream: true });
          }
          const data = JSON.parse(text + decoder.decode());
          if (!object(data)) throw failure('invalid_response');
          if (!response.ok || object(data.error)) {
            const code = data.error?.code;
            if ([102, 190].includes(code) || response.status === 401) throw reconnect();
            if (code === 10 || code >= 200 && code <= 299 || response.status === 403) throw failure('permission_denied', 403);
            if ([4, 17, 32, 341, 613, 80001].includes(code) || response.status === 429) throw failure('rate_limited', 429);
            throw failure('unavailable');
          }
          return data;
        } finally { reader.releaseLock(); }
      })(), new Promise((_, reject) => {
        abort = () => reject(failure('timeout', 504));
        requestSignal.addEventListener('abort', abort, { once: true });
        timer = setTimeout(() => controller.abort(), 8000);
      })]);
    } catch (error) {
      if (error instanceof CmsError) throw error;
      logger.error('{"event":"facebook_oauth_provider_failed","code":"facebook_oauth_unavailable"}');
      throw failure('unavailable');
    } finally { clearTimeout(timer); if (abort) requestSignal.removeEventListener('abort', abort); controller.abort(); }
  }

  function tokenExpiry(body) {
    const relative = key => {
      if (!Object.hasOwn(body, key) || body[key] === 0) return null;
      if (!Number.isSafeInteger(body[key]) || body[key] < 0 || body[key] > 366 * 86400) throw failure('invalid_response');
      return now() + body[key] * 1000;
    };
    return { token: relative('expires_in'), data: relative('data_access_expires_in') };
  }
  function userToken(body) {
    if (!credential(body.access_token) || typeof body.token_type !== 'string' || body.token_type.toLowerCase() !== 'bearer') throw failure('invalid_response');
    return { value: body.access_token, expiry: tokenExpiry(body) };
  }
  async function status(env) {
    let config;
    try { config = configuration(env); } catch { /* A legacy server token can still supply public reporting. */ }
    const row = await connectionRow(env);
    const empty = { configured: Boolean(config), connected: false, page: null, profileId: null, scopes: [], videoInsights: false,
      connectedAt: null, expiresAt: null, source: row ? (row.disabled === 1 ? 'none' : 'oauth') : credential(env.META_PAGE_ACCESS_TOKEN) ? 'server_token' : 'none' };
    if (!row || !config) return empty;
    try {
      const { scopes, expiresAt } = validateRow(row, config, now());
      await decrypt(row.page_token_encrypted, config);
      return { ...empty, connected: true, page: { id: row.page_id, name: row.page_name }, profileId: row.profile_id, scopes,
        videoInsights: scopes.includes('pages_manage_engagement'), connectedAt: new Date(row.connected_at).toISOString(),
        expiresAt: expiresAt === null ? null : new Date(expiresAt).toISOString(), source: 'oauth' };
    } catch { return empty; }
  }

  async function start(env, identity) {
    owner(identity);
    const config = configuration(env);
    const row = await connectionRow(env);
    const state = random(), browser = random();
    const stateHash = await hash(state), browserHash = await hash(browser);
    const configurationHash = await configHash(config);
    await storage(() => database(env).batch([
      database(env).prepare('DELETE FROM cms_facebook_oauth_states WHERE expires_at<=? OR owner_sub=?').bind(now(), identity.sub),
      database(env).prepare('INSERT INTO cms_facebook_oauth_states(state_hash,owner_sub,browser_hash,config_hash,connection_revision,expires_at,created_at) VALUES(?,?,?,?,?,?,?)')
        .bind(stateHash, identity.sub, browserHash, configurationHash, row?.revision || 0, now() + 600000, now()),
    ]));
    const url = new URL(`https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`);
    for (const [key, value] of Object.entries({ client_id: config.appId, config_id: config.loginConfigId, redirect_uri: FACEBOOK_REDIRECT_URI,
      response_type: 'code', state })) url.searchParams.set(key, value);
    return { authorizationUrl: url.href, cookie: `${COOKIE}=${browser}; ${COOKIE_OPTIONS}; Max-Age=600` };
  }

  async function callback(env, identity, request) {
    owner(identity);
    const config = configuration(env);
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin + url.pathname !== FACEBOOK_REDIRECT_URI) throw failure('callback_invalid', 400);
    const query = url.searchParams;
    if ([...query.keys()].some(key => !['state', 'code', 'error', 'error_reason', 'error_description'].includes(key) || query.getAll(key).length !== 1)) throw failure('callback_invalid', 400);
    const state = query.get('state');
    const cookies = (request.headers.get('Cookie') || '').split(';').map(value => value.trim()).filter(value => value.startsWith(`${COOKIE}=`));
    const browser = cookies.length === 1 ? cookies[0].slice(COOKIE.length + 1) : '';
    if (!/^[A-Za-z0-9_-]{43}$/.test(state || '') || !/^[A-Za-z0-9_-]{43}$/.test(browser)) throw failure('state_invalid', 400);
    const stateHash = await hash(state), browserHash = await hash(browser);
    const saved = await storage(() => database(env).prepare('DELETE FROM cms_facebook_oauth_states WHERE state_hash=? AND owner_sub=? AND browser_hash=? AND expires_at>? RETURNING *')
      .bind(stateHash, identity.sub, browserHash, now()).first());
    if (!saved || saved.config_hash !== await configHash(config)) throw failure('state_invalid', 400);
    if (query.has('error')) throw failure('denied', 400);
    const code = query.get('code');
    if (typeof code !== 'string' || !code || code.length > 4096 || /[\u0000-\u0020\u007f]/u.test(code)) throw failure('code_invalid', 400);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 22000);
    const requestGraph = (path, options = {}) => metaJson(path, { ...options, signal: controller.signal });
    try {
      const exchanged = userToken(await requestGraph('oauth/access_token', { body: { client_id: config.appId, client_secret: config.appSecret,
        code, redirect_uri: FACEBOOK_REDIRECT_URI, grant_type: 'authorization_code' } }));
      // A long-lived user grant reduces needless reconnects; it is never persisted.
      const token = exchanged.expiry.token !== null && exchanged.expiry.token - now() <= 86400000
        ? userToken(await requestGraph('oauth/access_token', { body: { client_id: config.appId, client_secret: config.appSecret,
          grant_type: 'fb_exchange_token', fb_exchange_token: exchanged.value } })) : exchanged;
      const profile = await requestGraph('me', { token: token.value, fields: { fields: 'id' } });
      if (profile.id !== config.profileId) throw failure('profile_mismatch', 403);
      const permissions = await requestGraph('me/permissions', { token: token.value });
      if (!Array.isArray(permissions.data) || permissions.data.length > 100) throw failure('invalid_response');
      const seen = new Set(), scopes = [];
      for (const permission of permissions.data) {
        if (!object(permission) || typeof permission.permission !== 'string' || seen.has(permission.permission)
          || !['granted', 'declined', 'expired'].includes(permission.status)) throw failure('invalid_response');
        seen.add(permission.permission);
        if (permission.status === 'granted' && REPORT_SCOPES.includes(permission.permission)) scopes.push(permission.permission);
      }
      if (!sufficient(scopes)) throw new CmsError('facebook_analytics_scope_required', 403);
      const accounts = await requestGraph('me/accounts', { token: token.value, fields: { fields: 'id,name,access_token,tasks', limit: '100' } });
      if (!Array.isArray(accounts.data) || accounts.data.length > 100) throw failure('invalid_response');
      let page = accounts.data.find(item => object(item) && item.id === config.pageId);
      if (!page || !credential(page.access_token)) page = await requestGraph(config.pageId, { token: token.value, fields: { fields: 'id,name,access_token' } });
      if (page.id !== config.pageId) throw failure('page_mismatch', 403);
      if (Object.hasOwn(page, 'tasks') && (!Array.isArray(page.tasks) || !page.tasks.includes('ANALYZE'))) throw new CmsError('facebook_analytics_scope_required', 403);
      if (!credential(page.access_token) || typeof page.name !== 'string' || !page.name.trim() || page.name.length > 300
        || /[\u0000-\u001f\u007f]/u.test(page.name)) throw failure('invalid_response');
      const verified = await requestGraph('me', { token: page.access_token, fields: { fields: 'id' } });
      if (verified.id !== config.pageId) throw failure('page_mismatch', 403);
      const ciphertext = await encrypt(page.access_token, config);
      const savedConnection = await storage(() => database(env).prepare(`INSERT INTO cms_facebook_oauth_connections(id,disabled,page_id,page_name,profile_id,app_id,scopes_json,page_token_encrypted,token_expires_at,data_access_expires_at,connected_at,updated_at,updated_by)
        VALUES(1,0,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET disabled=0,page_id=excluded.page_id,page_name=excluded.page_name,
        profile_id=excluded.profile_id,app_id=excluded.app_id,scopes_json=excluded.scopes_json,page_token_encrypted=excluded.page_token_encrypted,
        token_expires_at=excluded.token_expires_at,data_access_expires_at=excluded.data_access_expires_at,connected_at=excluded.connected_at,
        revision=revision+1,updated_at=excluded.updated_at,updated_by=excluded.updated_by WHERE revision=?`)
        .bind(config.pageId, page.name.trim(), config.profileId, config.appId, JSON.stringify(scopes), ciphertext,
          token.expiry.token, token.expiry.data ?? exchanged.expiry.data, now(), now(), identity.email, saved.connection_revision).run());
      if (savedConnection.meta?.changes !== 1) throw reconnect();
      return { connected: true };
    } finally { clearTimeout(timer); controller.abort(); }
  }

  async function environment(env) {
    const row = await connectionRow(env);
    if (!row) return env;
    let config;
    try { config = configuration(env); } catch { throw reconnect(); }
    validateRow(row, config, now());
    return { ...env, META_PAGE_ACCESS_TOKEN: await decrypt(row.page_token_encrypted, config) };
  }

  async function disconnect(env, identity) {
    owner(identity);
    await storage(() => database(env).batch([
      database(env).prepare('DELETE FROM cms_facebook_oauth_states'),
      database(env).prepare(`INSERT INTO cms_facebook_oauth_connections(id,disabled,scopes_json,updated_at,updated_by) VALUES(1,1,'[]',?,?)
        ON CONFLICT(id) DO UPDATE SET disabled=1,page_id=NULL,page_name=NULL,profile_id=NULL,app_id=NULL,scopes_json='[]',page_token_encrypted=NULL,
        token_expires_at=NULL,data_access_expires_at=NULL,connected_at=NULL,revision=revision+1,updated_at=excluded.updated_at,updated_by=excluded.updated_by`)
        .bind(now(), identity.email),
    ]));
    return { connected: false };
  }

  return { status, start, callback, environment, disconnect };
}

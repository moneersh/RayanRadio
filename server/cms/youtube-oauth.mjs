import { CmsError } from './errors.mjs';

export const YOUTUBE_CHANNEL_ID = 'UCjCoA6w1QXUVmUfTqhPt8Yw';
export const YOUTUBE_REDIRECT_URI = 'https://admin.rayanfm.net/api/admin/oauth/youtube/callback';
export const YOUTUBE_SCOPES = Object.freeze({
  channel: 'https://www.googleapis.com/auth/youtube.readonly',
  analytics: 'https://www.googleapis.com/auth/yt-analytics.readonly',
  monetary: 'https://www.googleapis.com/auth/yt-analytics-monetary.readonly',
});
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const COOKIE = '__Host-rayan-youtube-oauth';
const cookieOptions = 'Path=/; HttpOnly; Secure; SameSite=Lax';
export const clearYouTubeCookie = `${COOKIE}=; ${cookieOptions}; Max-Age=0`;
const encoder = new TextEncoder();
const b64 = value => btoa(String.fromCharCode(...value)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
const unb64 = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), character => character.charCodeAt(0));
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hash = async value => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
const credential = value => typeof value === 'string' && value.length >= 8 && value.length <= 8192 && /^[\x21-\x7e]+$/.test(value);
const scopesFrom = value => typeof value === 'string' ? [...new Set(value.split(/\s+/).filter(scope => Object.values(YOUTUBE_SCOPES).includes(scope)))] : [];
const sufficient = scopes => scopes.includes(YOUTUBE_SCOPES.channel) && (scopes.includes(YOUTUBE_SCOPES.analytics) || scopes.includes(YOUTUBE_SCOPES.monetary));

function configuration(env) {
  if (env.CMS_YOUTUBE_CHANNEL_ID !== YOUTUBE_CHANNEL_ID
    || typeof env.CMS_YOUTUBE_CLIENT_ID !== 'string' || env.CMS_YOUTUBE_CLIENT_ID.length > 254 || !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(env.CMS_YOUTUBE_CLIENT_ID)
    || !credential(env.CMS_YOUTUBE_CLIENT_SECRET) || !/^[A-Za-z0-9_-]{43}$/.test(env.CMS_OAUTH_ENCRYPTION_KEY || '')) throw new CmsError('youtube_analytics_not_configured');
  return { clientId: env.CMS_YOUTUBE_CLIENT_ID, clientSecret: env.CMS_YOUTUBE_CLIENT_SECRET, encryptionKey: env.CMS_OAUTH_ENCRYPTION_KEY };
}

async function cryptKey(config) {
  return crypto.subtle.importKey('raw', unb64(config.encryptionKey), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function encrypt(value, config, purpose) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(purpose) }, await cryptKey(config), encoder.encode(value));
  return `v1.${b64(iv)}.${b64(new Uint8Array(ciphertext))}`;
}
async function decrypt(value, config, purpose) {
  try {
    if (typeof value !== 'string' || value.length > 16384 || !/^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+$/.test(value)) throw new Error();
    const [, iv, ciphertext] = value.split('.');
    return new TextDecoder('utf-8', { fatal: true }).decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv), additionalData: encoder.encode(purpose) }, await cryptKey(config), unb64(ciphertext)));
  } catch { throw new CmsError('youtube_analytics_reconnect_required', 401); }
}

function database(env) {
  if (!env.CMS_DB?.prepare) throw new CmsError('cms_storage_not_configured');
  return env.CMS_DB;
}
async function storage(operation) {
  try { return await operation(); }
  catch (error) { if (error instanceof CmsError) throw error; throw new CmsError('cms_storage_unavailable'); }
}
const connectionRow = env => storage(() => database(env).prepare("SELECT * FROM cms_oauth_connections WHERE provider='youtube'").first());
function channel(row) { return { id: row.channel_id, title: row.channel_title, thumbnail: row.channel_thumbnail || null }; }
function thumbnail(value) {
  try { const url = new URL(value); return url.protocol === 'https:' && ['yt3.ggpht.com', 'yt3.googleusercontent.com', 'i.ytimg.com'].includes(url.hostname) && !url.username && !url.password ? url.href : null; }
  catch { return null; }
}

/** OAuth credentials and refresh tokens never enter the browser or public catalog. */
export function createYouTubeOAuth({ fetchImpl = globalThis.fetch, now = Date.now, logger = console } = {}) {
  const tokens = new Map();
  const pending = new Map();

  async function googleJson(url, init = {}) {
    const controller = new AbortController();
    let timer;
    try {
      return await Promise.race([(async () => {
        const response = await fetchImpl(url, { ...init, redirect: 'manual', signal: controller.signal });
        if (!response.headers.get('Content-Type')?.toLowerCase().includes('application/json') || !response.body) throw new CmsError('youtube_analytics_invalid_response', 502);
        const reader = response.body.getReader();
        let bytes = 0;
        let text = '';
        const decoder = new TextDecoder('utf-8', { fatal: true });
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > 65536) { void reader.cancel().catch(() => {}); throw new CmsError('youtube_analytics_invalid_response', 502); }
            text += decoder.decode(value, { stream: true });
          }
          const body = JSON.parse(text + decoder.decode());
          if (!object(body)) throw new Error();
          if (!response.ok) {
            if (body.error === 'invalid_grant' || body.error === 'invalid_client' || response.status === 401) {
              const error = new CmsError('youtube_analytics_reconnect_required', 401);
              error.revokedGrant = body.error === 'invalid_grant';
              throw error;
            }
            if (response.status === 403) throw new CmsError('youtube_analytics_permission_denied', 403);
            if (response.status === 429) throw new CmsError('youtube_analytics_rate_limited', 429);
            throw new CmsError('youtube_analytics_unavailable', 502);
          }
          return body;
        } finally { reader.releaseLock(); }
      })(), new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new CmsError('youtube_analytics_timeout', 504)); }, 8000); })]);
    } catch (error) {
      if (error instanceof CmsError) throw error;
      throw new CmsError('youtube_analytics_unavailable', 502);
    } finally { clearTimeout(timer); controller.abort(); }
  }
  function tokenRequest(config, fields) {
    return googleJson(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...fields }).toString() });
  }
  function accessToken(body) {
    if (!credential(body.access_token) || !Number.isSafeInteger(body.expires_in) || body.expires_in < 60 || body.expires_in > 86400
      || typeof body.token_type !== 'string' || body.token_type.toLowerCase() !== 'bearer') throw new CmsError('youtube_analytics_invalid_response', 502);
    return { value: body.access_token, expiresAt: now() + (body.expires_in - 30) * 1000 };
  }

  async function status(env) {
    let config;
    try { config = configuration(env); }
    catch { return { configured: false, connected: false, channel: null, scopes: [], monetary: false, connectedAt: null }; }
    const row = await connectionRow(env);
    const connected = Boolean(row && row.channel_id === YOUTUBE_CHANNEL_ID && row.client_id === config.clientId);
    const scopes = connected ? scopesFrom(JSON.parse(row.scopes_json).join(' ')) : [];
    return { configured: true, connected: connected && sufficient(scopes), channel: connected ? channel(row) : null, scopes,
      monetary: scopes.includes(YOUTUBE_SCOPES.monetary), connectedAt: connected ? new Date(row.connected_at).toISOString() : null };
  }

  async function start(env, identity, { monetary = false } = {}) {
    const config = configuration(env);
    if (typeof monetary !== 'boolean') throw new CmsError('invalid_query', 400);
    const state = random(), browser = random(), verifier = random();
    const stateHash = await hash(state);
    const browserHash = await hash(browser);
    const scopes = [YOUTUBE_SCOPES.channel, YOUTUBE_SCOPES.analytics, ...(monetary ? [YOUTUBE_SCOPES.monetary] : [])];
    const encrypted = await encrypt(verifier, config, `youtube:pkce:${stateHash}`);
    await storage(() => database(env).batch([
      database(env).prepare('DELETE FROM cms_oauth_states WHERE expires_at <= ? OR owner_sub = ?').bind(now(), identity.sub),
      database(env).prepare('INSERT INTO cms_oauth_states(state_hash,owner_sub,browser_hash,verifier_encrypted,scopes_json,expires_at,created_at) VALUES(?,?,?,?,?,?,?)')
        .bind(stateHash, identity.sub, browserHash, encrypted, JSON.stringify(scopes), now() + 600000, now()),
    ]));
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    for (const [key, value] of Object.entries({ client_id: config.clientId, redirect_uri: YOUTUBE_REDIRECT_URI, response_type: 'code',
      scope: scopes.join(' '), access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'false',
      state, code_challenge: await hash(verifier), code_challenge_method: 'S256', login_hint: identity.email })) url.searchParams.set(key, value);
    return { authorizationUrl: url.href, cookie: `${COOKIE}=${browser}; ${cookieOptions}; Max-Age=600` };
  }

  async function callback(env, identity, request) {
    const config = configuration(env);
    const query = new URL(request.url).searchParams;
    const state = query.get('state');
    const cookies = (request.headers.get('Cookie') || '').split(';').map(value => value.trim()).filter(value => value.startsWith(`${COOKIE}=`));
    const browser = cookies.length === 1 ? cookies[0].slice(COOKIE.length + 1) : '';
    if (query.getAll('state').length !== 1 || !/^[A-Za-z0-9_-]{43}$/.test(state || '') || !/^[A-Za-z0-9_-]{43}$/.test(browser)) throw new CmsError('youtube_oauth_state_invalid', 400);
    const stateHash = await hash(state);
    const browserHash = await hash(browser);
    const saved = await storage(() => database(env).prepare('DELETE FROM cms_oauth_states WHERE state_hash=? AND owner_sub=? AND browser_hash=? AND expires_at>? RETURNING *')
      .bind(stateHash, identity.sub, browserHash, now()).first());
    if (!saved) throw new CmsError('youtube_oauth_state_invalid', 400);
    if (query.has('error')) throw new CmsError('youtube_oauth_denied', 400);
    const code = query.get('code');
    if (query.getAll('code').length !== 1 || typeof code !== 'string' || !code || code.length > 4096 || /[\u0000-\u001f\u007f]/u.test(code)) throw new CmsError('youtube_oauth_code_invalid', 400);
    const verifier = await decrypt(saved.verifier_encrypted, config, `youtube:pkce:${stateHash}`);
    const body = await tokenRequest(config, { grant_type: 'authorization_code', code, redirect_uri: YOUTUBE_REDIRECT_URI, code_verifier: verifier });
    const token = accessToken(body);
    const scopes = scopesFrom(body.scope);
    if (!sufficient(scopes)) throw new CmsError('youtube_analytics_scope_required', 403);
    if (!credential(body.refresh_token)) throw new CmsError('youtube_oauth_offline_access_required', 409);
    const channels = await googleJson('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true&maxResults=50', { headers: { Authorization: `Bearer ${token.value}`, Accept: 'application/json' } });
    if (!Array.isArray(channels.items)) throw new CmsError('youtube_analytics_invalid_response', 502);
    const item = channels.items.find(value => value?.id === YOUTUBE_CHANNEL_ID);
    if (!item) throw new CmsError('youtube_analytics_channel_mismatch', 403);
    const title = item.snippet?.title;
    if (typeof title !== 'string' || !title.trim() || title.length > 300 || /[\u0000-\u001f\u007f]/u.test(title)) throw new CmsError('youtube_analytics_invalid_response', 502);
    const encrypted = await encrypt(body.refresh_token, config, `youtube:refresh:${YOUTUBE_CHANNEL_ID}`);
    await storage(() => database(env).prepare(`INSERT INTO cms_oauth_connections(provider,channel_id,channel_title,channel_thumbnail,client_id,scopes_json,refresh_token_encrypted,connected_at,updated_at,updated_by)
      VALUES('youtube',?,?,?,?,?,?,?,?,?) ON CONFLICT(provider) DO UPDATE SET channel_id=excluded.channel_id,channel_title=excluded.channel_title,channel_thumbnail=excluded.channel_thumbnail,
      client_id=excluded.client_id,scopes_json=excluded.scopes_json,refresh_token_encrypted=excluded.refresh_token_encrypted,revision=revision+1,connected_at=excluded.connected_at,updated_at=excluded.updated_at,updated_by=excluded.updated_by`)
      .bind(YOUTUBE_CHANNEL_ID, title.trim(), thumbnail(item.snippet?.thumbnails?.default?.url), config.clientId, JSON.stringify(scopes), encrypted, now(), now(), identity.email).run());
    tokens.clear();
    return { connected: true };
  }

  async function removeConnection(env, row) {
    const deleted = await storage(() => database(env).prepare(
      "DELETE FROM cms_oauth_connections WHERE provider='youtube' AND revision=? AND connected_at=? AND refresh_token_encrypted=? AND client_id=?"
    ).bind(row.revision, row.connected_at, row.refresh_token_encrypted, row.client_id).run());
    tokens.clear();
    return deleted.meta?.changes === 1;
  }

  // Explicit owner request: never require a working credential in order to erase
  // the local connection. If Google cannot confirm revocation, the UI directs
  // the owner to their Google Account permissions instead.
  async function disconnect(env) {
    await storage(() => database(env).prepare('DELETE FROM cms_oauth_states').run());
    const row = await connectionRow(env);
    if (!row) { tokens.clear(); return { connected: false, removed: false, revoked: false }; }
    let revoked = false;
    try {
      const config = configuration(env);
      if (row.client_id === config.clientId && row.channel_id === YOUTUBE_CHANNEL_ID) {
        const token = await decrypt(row.refresh_token_encrypted, config, `youtube:refresh:${YOUTUBE_CHANNEL_ID}`);
        const result = await fetchImpl('https://oauth2.googleapis.com/revoke', {
          method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000),
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token }).toString(),
        });
        revoked = result.status === 200;
        await result.body?.cancel().catch(() => {});
      }
    } catch { /* local removal is still required */ }
    if (!await removeConnection(env, row)) throw new CmsError('youtube_oauth_connection_changed', 409);
    return { connected: false, removed: true, revoked };
  }

  async function connection(env, { forceRefresh = false, maintenance = false } = {}) {
    const config = configuration(env);
    const fingerprintFor = row => hash(JSON.stringify([
      config.clientId, config.clientSecret, config.encryptionKey, row.refresh_token_encrypted,
      row.revision, scopesFrom(JSON.parse(row.scopes_json).join(' ')).sort(),
    ]));
    for (let attempt = 0; attempt < 2; attempt++) {
      const row = await connectionRow(env);
      if (!row) throw new CmsError('youtube_analytics_not_connected', 409);
      if (row.client_id !== config.clientId || row.channel_id !== YOUTUBE_CHANNEL_ID) throw new CmsError('youtube_analytics_reconnect_required', 401);
      const scopes = scopesFrom(JSON.parse(row.scopes_json).join(' '));
      if (!maintenance && !sufficient(scopes)) throw new CmsError('youtube_analytics_scope_required', 403);
      const fingerprint = await fingerprintFor(row);
      let token = tokens.get(fingerprint);
      let resolvedRow = row;
      let resolvedFingerprint = fingerprint;
      if (forceRefresh || !token || token.expiresAt <= now()) {
        if (!pending.has(fingerprint)) pending.set(fingerprint, (async () => {
          const refresh = await decrypt(row.refresh_token_encrypted, config, `youtube:refresh:${YOUTUBE_CHANNEL_ID}`);
          let body;
          try { body = await tokenRequest(config, { grant_type: 'refresh_token', refresh_token: refresh }); }
          catch (error) {
            // Only a definitive invalid_grant from a refresh exchange is proof
            // of lost authorization. Do not erase data on outages/client errors.
            if (error.revokedGrant) await removeConnection(env, row);
            throw error;
          }
          const refreshedToken = accessToken(body);
          const grantedScopes = Object.hasOwn(body, 'scope') ? scopesFrom(body.scope) : scopes;
          let encrypted = row.refresh_token_encrypted;
          if (Object.hasOwn(body, 'refresh_token')) {
            if (!credential(body.refresh_token)) throw new CmsError('youtube_analytics_invalid_response', 502);
            if (body.refresh_token !== refresh) encrypted = await encrypt(body.refresh_token, config, `youtube:refresh:${YOUTUBE_CHANNEL_ID}`);
          }
          const scopesChanged = JSON.stringify([...scopes].sort()) !== JSON.stringify([...grantedScopes].sort());
          let updatedRow = row;
          if (encrypted !== row.refresh_token_encrypted || scopesChanged) {
            updatedRow = { ...row, refresh_token_encrypted: encrypted, scopes_json: JSON.stringify(grantedScopes), revision: row.revision + 1 };
            const saved = await storage(() => database(env).prepare("UPDATE cms_oauth_connections SET refresh_token_encrypted=?,scopes_json=?,revision=revision+1,updated_at=? WHERE provider='youtube' AND revision=? AND connected_at=? AND refresh_token_encrypted=? AND client_id=?")
              .bind(encrypted, updatedRow.scopes_json, now(), row.revision, row.connected_at, row.refresh_token_encrypted, row.client_id).run());
            if (saved.meta?.changes !== 1) return { retry: true };
          } else {
            const current = await connectionRow(env);
            if (!current || current.revision !== row.revision || current.client_id !== row.client_id
              || current.refresh_token_encrypted !== row.refresh_token_encrypted || current.scopes_json !== row.scopes_json) return { retry: true };
          }
          // Even an insufficient narrowed grant is persisted, so status does not claim permissions Google removed.
          if (!sufficient(grantedScopes)) throw new CmsError('youtube_analytics_scope_required', 403);
          const updatedFingerprint = await fingerprintFor(updatedRow);
          const cachedToken = { ...refreshedToken, scopes: grantedScopes };
          if (tokens.size >= 8) tokens.delete(tokens.keys().next().value);
          tokens.delete(fingerprint);
          tokens.set(updatedFingerprint, cachedToken);
          return { token: cachedToken, row: updatedRow, fingerprint: updatedFingerprint };
        })().finally(() => pending.delete(fingerprint)));
        const refreshed = await pending.get(fingerprint);
        if (refreshed.retry) {
          tokens.delete(fingerprint);
          if (attempt === 0) continue;
          throw new CmsError('youtube_analytics_reconnect_required', 401);
        }
        token = refreshed.token;
        resolvedRow = refreshed.row;
        resolvedFingerprint = refreshed.fingerprint;
      }
      if (!token) { logger.error('{"event":"youtube_oauth_refresh_failed"}'); throw new CmsError('youtube_analytics_reconnect_required', 401); }
      return { accessToken: token.value, scopes: token.scopes || scopes, channelId: YOUTUBE_CHANNEL_ID, channel: channel(resolvedRow), cacheIdentity: resolvedFingerprint };
    }
    throw new CmsError('youtube_analytics_reconnect_required', 401);
  }
  // Scheduled independent of dashboard visits. Refresh authorization and
  // stored channel metadata; expired state rows are removed even without users.
  async function reconcile(env) {
    let config;
    try { config = configuration(env); } catch { return; }
    await storage(() => database(env).prepare('DELETE FROM cms_oauth_states WHERE expires_at<=?').bind(now()).run());
    if (!await connectionRow(env)) return;
    try {
      const connected = await connection(env, { forceRefresh: true, maintenance: true });
      const row = await connectionRow(env);
      if (!row) return;
      const fingerprint = await hash(JSON.stringify([config.clientId, config.clientSecret, config.encryptionKey,
        row.refresh_token_encrypted, row.revision, scopesFrom(JSON.parse(row.scopes_json).join(' ')).sort()]));
      if (connected.cacheIdentity !== fingerprint) return;
      const channels = await googleJson('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true&maxResults=50', { headers: { Authorization: `Bearer ${connected.accessToken}`, Accept: 'application/json' } });
      if (!Array.isArray(channels.items)) throw new CmsError('youtube_analytics_invalid_response', 502);
      const item = channels.items.find(value => value?.id === YOUTUBE_CHANNEL_ID);
      if (!item) { await removeConnection(env, row); return; }
      const title = item.snippet?.title;
      if (typeof title !== 'string' || !title.trim() || title.length > 300 || /[\u0000-\u001f\u007f]/u.test(title)) throw new CmsError('youtube_analytics_invalid_response', 502);
      await storage(() => database(env).prepare("UPDATE cms_oauth_connections SET channel_title=?,channel_thumbnail=?,updated_at=? WHERE provider='youtube' AND revision=? AND connected_at=? AND refresh_token_encrypted=? AND client_id=?")
        .bind(title.trim(), thumbnail(item.snippet?.thumbnails?.default?.url), now(), row.revision, row.connected_at, row.refresh_token_encrypted, row.client_id).run());
    } catch (error) {
      if (error.revokedGrant || error.code === 'youtube_analytics_not_connected') return;
      throw error;
    }
  }
  return { status, start, callback, connection, disconnect, reconcile };
}

import { CmsError } from './errors.mjs';
import { loadRadioCountryLookup } from './radio-geo.mjs';

const { AbortController, TextDecoder, TextEncoder, atob, btoa, crypto } = globalThis;
// The owner approved HTTP for these fixed reads: this DNAS build cannot serve authenticated admin JSON over HTTPS.
export const SHOUTCAST_LISTENERS_URL = 'http://broadcast.shoutstream.co.uk:8078/admin.cgi?sid=1&mode=viewjson&page=3';
export const SHOUTCAST_SUMMARY_URL = 'http://broadcast.shoutstream.co.uk:8078/admin.cgi?sid=1&mode=viewjson';
// Preserve the original v1 encryption context when changing the request transport.
const AAD = 'rayan-cms:radio:shoutcast:admin-password:v1:https://broadcast.shoutstream.co.uk:8078/admin.cgi?sid=1&mode=viewjson&page=3';
const DEADLINE_MS = 8000;
const BODY_LIMIT = 2 * 1024 * 1024;
const MAX_CONNECTIONS = 1000;
const encoder = new TextEncoder();
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const b64 = value => btoa(String.fromCharCode(...value)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
const unb64 = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), character => character.charCodeAt(0));
const present = value => value !== undefined && value !== null && value !== '';
const diagnosticStages = new Set(['listener_response', 'summary_response', 'listener_fetch_failed', 'summary_fetch_failed', 'body_decode_failed', 'country_lookup_failed', 'check_failed']);
const diagnosticNames = new Set(['Error', 'TypeError', 'RangeError', 'SyntaxError', 'AbortError', 'TimeoutError', 'DataCloneError', 'InvalidStateError', 'OperationError']);

function diagnosticLogger(logger) {
  return (stage, upstreamStatus, error) => {
    if (!diagnosticStages.has(stage)) return;
    const detail = { event: 'cms_radio_connection_diagnostic', stage };
    if (Number.isSafeInteger(upstreamStatus) && upstreamStatus >= 100 && upstreamStatus <= 599) detail.upstreamStatus = upstreamStatus;
    if (error !== undefined) {
      detail.errorName = diagnosticNames.has(error?.name) ? error.name : 'Unknown';
      detail.errorClass = error instanceof CmsError ? 'cms_error' : error instanceof Error ? 'runtime_error' : 'unknown';
    }
    try { logger?.error?.(JSON.stringify(detail)); } catch { /* Diagnostics never change connection behavior. */ }
  };
}

function numericAddress(value) {
  if (typeof value !== 'string') return null;
  if (/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(value)
    && value.split('.').every(part => Number(part) <= 255)) return value;
  if (!/^[0-9A-Fa-f:.]+$/.test(value) || !value.includes(':')) return null;
  try { return new globalThis.URL(`http://[${value}]/`).hostname.startsWith('[') ? value : null; }
  catch { return null; }
}

export function validRadioPassword(value) {
  // Preserve the exact password, including spaces; never normalize a credential.
  // eslint-disable-next-line no-control-regex -- Reject controls at the secret input boundary.
  return typeof value === 'string' && value.length > 0 && value.length <= 1024 && !/[\u0000-\u001f\u007f]/u.test(value)
    && encoder.encode(value).byteLength <= 1024;
}

function encryptionReady(env) {
  return typeof env?.CMS_OAUTH_ENCRYPTION_KEY === 'string' && /^[A-Za-z0-9_-]{43}$/.test(env.CMS_OAUTH_ENCRYPTION_KEY);
}
async function cryptKey(env) {
  if (!encryptionReady(env)) throw new CmsError('radio_connection_not_configured');
  return crypto.subtle.importKey('raw', unb64(env.CMS_OAUTH_ENCRYPTION_KEY), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function encrypt(password, env) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(AAD) }, await cryptKey(env), encoder.encode(password));
  return `v1.${b64(iv)}.${b64(new Uint8Array(encrypted))}`;
}
async function decrypt(value, env) {
  try {
    if (typeof value !== 'string' || value.length > 2048 || !/^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+$/.test(value)) return null;
    const [, iv, ciphertext] = value.split('.');
    const password = new TextDecoder('utf-8', { fatal: true }).decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv), additionalData: encoder.encode(AAD) }, await cryptKey(env), unb64(ciphertext)));
    return validRadioPassword(password) ? password : null;
  } catch { return null; }
}

async function storage(operation) {
  try { return await operation(); }
  catch { throw new CmsError('cms_storage_unavailable'); }
}
const row = env => storage(() => env.CMS_DB.prepare("SELECT password_encrypted, connected_at FROM cms_radio_connections WHERE id='shoutcast'").first());

/** Only pinned read-only JSON endpoints are read; raw provider fields never escape this boundary. */
export async function readShoutcastConnections(password, { fetchImpl = globalThis.fetch, signal, diagnostic } = {}) {
  if (!validRadioPassword(password)) throw new CmsError('radio_password_invalid', 400);
  const basic = btoa(String.fromCharCode(...encoder.encode(`admin:${password}`)));
  const options = {
    method: 'GET', headers: { Accept: 'application/json', Authorization: `Basic ${basic}` },
    credentials: 'omit', redirect: 'manual', signal,
  };
  const observe = (stage, status, error) => { try { diagnostic?.(stage, status, error); } catch { /* Keep diagnostics optional. */ } };
  const fetchResponse = async (url, summary) => {
    let response;
    try { response = await fetchImpl(url, options); }
    catch (error) { observe(summary ? 'summary_fetch_failed' : 'listener_fetch_failed', undefined, error); throw error; }
    observe(summary ? 'summary_response' : 'listener_response', response.status);
    return response;
  };
  let expectedUrl = SHOUTCAST_LISTENERS_URL;
  let response = await fetchResponse(expectedUrl, false);
  let summary = false;
  if (response.status === 401 || response.status === 403) {
    // Some DNAS builds permit source-password reads only through the full viewjson response.
    // This is another fixed read, never a retry with a different or elevated credential.
    void response.body?.cancel().catch(() => {});
    expectedUrl = SHOUTCAST_SUMMARY_URL;
    summary = true;
    response = await fetchResponse(expectedUrl, true);
  }
  if (response.status === 401 || response.status === 403) throw new CmsError('radio_credentials_rejected', 422);
  if (!response.ok) throw new CmsError('radio_connection_unavailable', 502);
  if (response.redirected || response.url && response.url !== expectedUrl
    || !response.headers.get('Content-Type')?.toLowerCase().includes('application/json') || !response.body) throw new CmsError('radio_connection_invalid_response', 502);
  const declared = response.headers.get('Content-Length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > BODY_LIMIT)) throw new CmsError('radio_connection_invalid_response', 502);
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', cancel, { once: true });
  let content = '';
  let bytes = 0;
  try {
    while (true) {
      if (signal?.aborted) throw new CmsError('radio_connection_timeout', 504);
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > BODY_LIMIT) { cancel(); throw new CmsError('radio_connection_invalid_response', 502); }
      content += decoder.decode(value, { stream: true });
    }
    if (signal?.aborted) throw new CmsError('radio_connection_timeout', 504);
    let data;
    try { data = JSON.parse(content + decoder.decode()); }
    catch { throw new CmsError('radio_connection_invalid_response', 502); }
    if (summary) {
      if (!object(data) || !Object.hasOwn(data, 'listeners') || !Array.isArray(data.listeners)) throw new CmsError('radio_connection_invalid_response', 502);
      data = data.listeners;
    }
    if (!Array.isArray(data)) throw new CmsError('radio_connection_invalid_response', 502);
    if (data.length > MAX_CONNECTIONS) throw new CmsError('radio_connection_capacity_exceeded', 502);
    return data.map(item => {
      if (!object(item) || item.hostname !== undefined && typeof item.hostname !== 'string'
        || typeof item.hostname === 'string' && item.hostname.length > 256
        || item.useragent !== undefined && item.useragent !== null && typeof item.useragent !== 'string'
        // eslint-disable-next-line no-control-regex -- Validate only the agent used for coarse classification.
        || typeof item.useragent === 'string' && (item.useragent.length > 4096 || /[\u0000-\u001f\u007f]/u.test(item.useragent))) throw new CmsError('radio_connection_invalid_response', 502);
      // Never forward hostnames, XFF, referrers, identifiers, durations or other fields.
      const address = numericAddress(item.hostname);
      return { address, agent: item.useragent ?? null };
    });
  } catch (error) {
    observe('body_decode_failed', response.status, error);
    throw error;
  } finally { signal?.removeEventListener('abort', cancel); reader.releaseLock(); }
}

/** The browser receives connection state only; decrypted credentials stay inside the Worker. */
export function createRadioConnection({ fetchImpl = globalThis.fetch, now = Date.now,
  countryLookup = loadRadioCountryLookup, setTimer = globalThis.setTimeout, clearTimer = globalThis.clearTimeout, logger = globalThis.console } = {}) {
  const diagnostic = diagnosticLogger(logger);
  async function resolve(env) {
    if (present(env?.MEDIACP_API_KEY)) return { source: 'mediacp', credential: env.MEDIACP_API_KEY, connectedAt: null, managedBy: 'environment' };
    if (present(env?.SHOUTCAST_SOURCE_PASSWORD)) return { source: 'shoutcast', credential: env.SHOUTCAST_SOURCE_PASSWORD, connectedAt: null, managedBy: 'environment' };
    if (!env?.CMS_DB?.prepare || !encryptionReady(env)) return null;
    const saved = await row(env);
    if (!saved || !Number.isSafeInteger(saved.connected_at) || saved.connected_at < 0 || saved.connected_at > now() + 300000) return null;
    const credential = await decrypt(saved.password_encrypted, env);
    return credential ? { source: 'shoutcast', credential, connectedAt: new Date(saved.connected_at).toISOString(), managedBy: 'cms' } : null;
  }
  async function status(env) {
    const connection = await resolve(env);
    const managed = connection?.managedBy === 'environment';
    const valid = connection?.source === 'mediacp'
      ? typeof connection.credential === 'string' && connection.credential.length <= 512 && /^[\x21-\x7e]+$/.test(connection.credential)
      : validRadioPassword(connection?.credential);
    return {
      canConnect: Boolean(!managed && env?.CMS_DB?.prepare && encryptionReady(env)), connected: Boolean(connection && valid),
      source: connection?.source ?? null, connectedAt: connection?.connectedAt ?? null, managedBy: connection?.managedBy ?? null,
    };
  }
  async function connect(env, input) {
    if (!object(input) || Object.keys(input).some(key => key !== 'password') || !validRadioPassword(input.password)) throw new CmsError('radio_password_invalid', 400);
    if (present(env?.MEDIACP_API_KEY) || present(env?.SHOUTCAST_SOURCE_PASSWORD)) throw new CmsError('radio_connection_managed_by_environment', 409);
    if (!env?.CMS_DB?.prepare || !encryptionReady(env)) throw new CmsError('radio_connection_not_configured');
    const controller = new AbortController();
    let timer;
    try {
      await Promise.race([(async () => {
        await readShoutcastConnections(input.password, { fetchImpl, signal: controller.signal, diagnostic });
        // A valid password alone must not save a connection whose country database is unavailable.
        try { await countryLookup(env); }
        catch (error) { diagnostic('country_lookup_failed', undefined, error); throw error; }
      })(), new Promise((_, reject) => {
        timer = setTimer(() => { controller.abort(); reject(new CmsError('radio_connection_timeout', 504)); }, DEADLINE_MS);
      })]);
    } catch (error) {
      diagnostic('check_failed', undefined, error);
      if (error instanceof CmsError) throw error;
      if (error?.code === 'radio_country_database_unavailable') throw new CmsError('radio_country_database_unavailable', 503);
      throw new CmsError('radio_connection_unavailable', 502);
    } finally { clearTimer(timer); controller.abort(); }
    const encrypted = await encrypt(input.password, env);
    const connectedAt = now();
    await storage(() => env.CMS_DB.prepare("INSERT INTO cms_radio_connections(id,password_encrypted,connected_at,updated_at) VALUES('shoutcast',?,?,?) ON CONFLICT(id) DO UPDATE SET password_encrypted=excluded.password_encrypted,connected_at=excluded.connected_at,updated_at=excluded.updated_at")
      .bind(encrypted, connectedAt, connectedAt).run());
    return status(env);
  }
  async function disconnect(env) {
    if (!env?.CMS_DB?.prepare) throw new CmsError('cms_storage_not_configured');
    await storage(() => env.CMS_DB.prepare("DELETE FROM cms_radio_connections WHERE id='shoutcast'").run());
    return status(env);
  }
  return { status, connect, disconnect, resolve };
}

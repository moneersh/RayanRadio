import { createRadioConnection, readShoutcastConnections, validRadioPassword } from './radio-connection.mjs';
import { loadRadioCountryLookup } from './radio-geo.mjs';

const SOURCE = 'https://broadcast.shoutstream.co.uk:2020/api/332/media-service/connections';
const FRESH_MS = 60000;
const STALE_MS = 120000;
const DEADLINE_MS = 8000;
const BODY_LIMIT = 2 * 1024 * 1024;
const MAX_CONNECTIONS = 1000;
const MAX_PAGES = 20;
const isoCountries = new Set(('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW').split(' '));
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
let countryNames;
try { countryNames = new Intl.DisplayNames(['en'], { type: 'region' }); } catch { /* ISO codes remain usable without display names. */ }

class ListenerError extends Error {
  constructor(reason) { super(reason); this.reason = reason; }
}
const fail = reason => { throw new ListenerError(reason); };
const safeInteger = value => {
  if (typeof value === 'string' && /^(?:0|[1-9]\d*)$/.test(value)) value = Number(value);
  if (!Number.isSafeInteger(value) || value < 0) fail('invalid_response');
  return value;
};
const empty = (availability, reason, source = 'mediacp') => ({
  availability, reason, source, ...(source === 'shoutcast' ? { countrySource: 'dbip-lite', countryDatabaseDate: null } : {}), updatedAt: null, stale: false, totalListeners: null,
  countries: [], platforms: [], devices: [], unknownCountryListeners: null, unknownPlatformListeners: null, unknownDeviceListeners: null,
});

/** User-agent hints identify a player or device, never the website that embedded it. */
export function classifyRadioListener(agent) {
  if (agent === undefined || agent === null || agent === '') return { platform: null, device: null };
  // eslint-disable-next-line no-control-regex -- Reject unsafe provider values before inspecting user-agent hints.
  if (typeof agent !== 'string' || agent.length > 4096 || /[\u0000-\u001f\u007f]/u.test(agent)) fail('invalid_response');
  const speakers = /\b(?:Sonos|Alexa|Amazon[ -]?Echo|Echo(?:Dot|Show|Plus)|Google[ -]?Home|Nest[ -]?(?:Audio|Mini|Hub))\b/i;
  let platform = null;
  for (const [pattern, key, name] of [
    [/\btunein(?:[\s/_-]|$)/i, 'tunein', 'TuneIn'],
    [/\bradio[ ._-]?garden\b/i, 'radio-garden', 'Radio Garden'],
    [/\bzeno(?:[ ._-]?(?:radio|fm))\b/i, 'zeno', 'Zeno.FM'],
    [/\b(?:vlc|libvlc)(?:[\s/]|$)/i, 'vlc', 'VLC'],
    [/\bitunes(?:[\s/]|$)/i, 'itunes', 'iTunes'],
    [/\bwinamp(?:[\s/]|$)/i, 'winamp', 'Winamp'],
    [/\bfoobar2000\b/i, 'foobar2000', 'foobar2000'],
    [/\baimp(?:[\s/]|$)/i, 'aimp', 'AIMP'],
    [/\baudacious\b/i, 'audacious', 'Audacious'],
    [/\bmpv(?:[\s/]|$)/i, 'mpv', 'mpv'],
    [/\b(?:Windows[ -]?Media[ -]?Player|WMPlayer|NSPlayer)\b/i, 'windows-media-player', 'Windows Media Player'],
    [/\bQuickTime\b/i, 'quicktime', 'QuickTime'],
    [/\bSonos\b/i, 'sonos', 'Sonos'],
    [/\b(?:Alexa|Amazon[ -]?Echo|Echo(?:Dot|Show|Plus))\b/i, 'alexa', 'Amazon Alexa'],
    [/\b(?:Google[ -]?Home|Nest[ -]?(?:Audio|Mini|Hub))\b/i, 'google-home', 'Google Home'],
    [/\b(?:Chromecast|CrKey)\b/i, 'chromecast', 'Chromecast'],
    [/\b(?:Firefox|Chrome|Chromium|Safari|Edg|OPR)\//i, 'web-browser', 'Web browser'],
  ]) {
    if (pattern.test(agent)) { platform = { key, name }; break; }
  }
  let device = null;
  for (const [pattern, key, name] of [
    [speakers, 'smart-speaker', 'Smart speaker'],
    [/\bAndroid\b/i, 'android', 'Android'],
    [/\biPad\b/i, 'ipad', 'iPad'],
    [/\biPhone\b/i, 'iphone', 'iPhone'],
    [/\b(?:iPod|iOS)\b/i, 'ios', 'iOS device'],
    [/\bWindows\b/i, 'windows', 'Windows'],
    [/\b(?:Macintosh|Mac OS X|macOS)\b/i, 'macos', 'macOS'],
    [/\b(?:Linux|X11)\b/i, 'linux', 'Linux'],
  ]) {
    if (pattern.test(agent)) { device = { key, name }; break; }
  }
  return { platform, device };
}

function country(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > 20) fail('invalid_response');
  const code = value.toUpperCase();
  return isoCountries.has(code) ? { code, name: countryNames?.of(code) || code } : null;
}

function add(counts, key, value) {
  const current = counts.get(key);
  if (current) current.listeners++;
  else counts.set(key, { ...value, listeners: 1 });
}

function aggregatePage(rows, aggregate) {
  for (const row of rows) {
    if (!object(row)) fail('invalid_response');
    const location = country(row.country_code);
    const { platform, device } = classifyRadioListener(row.agent);
    if (location) add(aggregate.countries, location.code, location);
    else aggregate.unknownCountryListeners++;
    if (platform) add(aggregate.platforms, platform.key, platform);
    else aggregate.unknownPlatformListeners++;
    if (device) add(aggregate.devices, device.key, device);
    else aggregate.unknownDeviceListeners++;
    aggregate.count++;
    // hostname/IP, connection time and the raw user-agent are discarded here.
  }
}

function page(data, requested) {
  if (!object(data) || !Array.isArray(data.data)) fail('invalid_response');
  const current = safeInteger(data.page);
  const pages = safeInteger(data.pages);
  const total = safeInteger(data.total);
  if (pages > MAX_PAGES || total > MAX_CONNECTIONS || data.data.length > MAX_CONNECTIONS) fail('capacity_exceeded');
  if (current !== requested || total === 0 && pages > 1 || total > 0 && pages > total
    || pages < 1 && !(current === 1 && total === 0 && data.data.length === 0)
    || pages > 0 && current > pages || data.data.length > total) fail('incomplete_snapshot');
  if (total > 0 && data.data.length === 0) fail('incomplete_snapshot');
  return { rows: data.data, pages, total };
}

async function jsonBody(response, signal) {
  if (!response.headers.get('Content-Type')?.toLowerCase().includes('application/json') || !response.body) fail('invalid_response');
  const declared = response.headers.get('Content-Length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > BODY_LIMIT)) fail('invalid_response');
  const reader = response.body.getReader();
  const decoder = new globalThis.TextDecoder('utf-8', { fatal: true });
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  let size = 0;
  let content = '';
  try {
    while (true) {
      if (signal.aborted) fail('provider_timeout');
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > BODY_LIMIT) { cancel(); fail('invalid_response'); }
      content += decoder.decode(value, { stream: true });
    }
    if (signal.aborted) fail('provider_timeout');
    try { return JSON.parse(content + decoder.decode()); }
    catch { fail('invalid_response'); }
  } catch (error) {
    if (error instanceof ListenerError) throw error;
    fail('invalid_response');
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

/** Private current-connection aggregates only: no listener records or persistence. */
export function createRadioListeners({ fetchImpl = globalThis.fetch, now = Date.now, logger = globalThis.console,
  setTimer = globalThis.setTimeout, clearTimer = globalThis.clearTimeout,
  connection = createRadioConnection({ now }), countryLookup = loadRadioCountryLookup } = {}) {
  const entries = new Map();
  const usable = (snapshot, ageLimit) => snapshot && now() - Date.parse(snapshot.updatedAt) >= 0 && now() - Date.parse(snapshot.updatedAt) < ageLimit;

  async function load(source, key, entry, env) {
    const controller = new globalThis.AbortController();
    let timer;
    try {
      const operation = (async () => {
        const aggregate = { countries: new Map(), platforms: new Map(), devices: new Map(), count: 0, unknownCountryListeners: 0, unknownPlatformListeners: 0, unknownDeviceListeners: 0 };
        let countryDatabaseDate;
        if (source === 'shoutcast') {
          let lookup;
          try { lookup = await countryLookup(env); }
          catch { fail('country_database_unavailable'); }
          if (typeof lookup?.countryForAddress !== 'function' || !/^\d{4}-\d{2}-\d{2}$/.test(lookup.databaseDate)) fail('country_database_unavailable');
          countryDatabaseDate = lookup.databaseDate;
          const rows = await readShoutcastConnections(key, { fetchImpl, signal: controller.signal });
          for (const row of rows) {
            // Offline numeric-address lookup only. Raw rows/addresses are not cached or returned.
            const code = row.address ? lookup.countryForAddress(row.address) : null;
            aggregatePage([{ country_code: code, agent: row.agent }], aggregate);
          }
        } else {
          let expected;
          for (let number = 1; number <= (expected?.pages || 1); number++) {
            const url = `${SOURCE}?page=${number}`;
            const response = await fetchImpl(url, { method: 'GET', headers: { Accept: 'application/json', Authorization: `Bearer ${key}` }, credentials: 'omit', redirect: 'manual', signal: controller.signal });
            if (response.status === 401 || response.status === 403) fail('invalid_api_key');
            if (!response.ok) fail('provider_unavailable');
            if (response.redirected || response.url && response.url !== url) fail('invalid_response');
            const parsed = page(await jsonBody(response, controller.signal), number);
            if (expected && (expected.pages !== parsed.pages || expected.total !== parsed.total)) fail('incomplete_snapshot');
            expected ||= { pages: parsed.pages, total: parsed.total };
            aggregatePage(parsed.rows, aggregate);
            if (aggregate.count > expected.total) fail('incomplete_snapshot');
          }
          if (aggregate.count !== expected.total) fail('incomplete_snapshot');
        }
        const sorted = values => [...values.values()].sort((a, b) => b.listeners - a.listeners || a.name.localeCompare(b.name));
        return {
          availability: 'available', reason: null, source, ...(source === 'shoutcast' ? { countrySource: 'dbip-lite', countryDatabaseDate } : {}), updatedAt: new Date(now()).toISOString(), stale: false,
          totalListeners: aggregate.count, countries: sorted(aggregate.countries), platforms: sorted(aggregate.platforms), devices: sorted(aggregate.devices),
          unknownCountryListeners: aggregate.unknownCountryListeners, unknownPlatformListeners: aggregate.unknownPlatformListeners, unknownDeviceListeners: aggregate.unknownDeviceListeners,
        };
      })();
      const snapshot = await Promise.race([operation, new Promise((_, reject) => {
        timer = setTimer(() => { controller.abort(); reject(new ListenerError('provider_timeout')); }, DEADLINE_MS);
      })]);
      entry.snapshot = snapshot;
      return snapshot;
    } catch (error) {
      const shoutcastReasons = {
        radio_credentials_rejected: 'invalid_api_key', radio_password_invalid: 'invalid_api_key',
        radio_connection_invalid_response: 'invalid_response', radio_connection_capacity_exceeded: 'capacity_exceeded',
        radio_connection_timeout: 'provider_timeout',
      };
      const reason = error instanceof ListenerError ? error.reason : Object.hasOwn(shoutcastReasons, error?.code) ? shoutcastReasons[error.code] : 'provider_unavailable';
      try { logger?.error?.(JSON.stringify({ event: 'cms_radio_listeners_failed', reason })); } catch { /* Diagnostics must never affect the report. */ }
      if (reason === 'invalid_api_key') entry.snapshot = undefined;
      if (usable(entry.snapshot, STALE_MS)) return { ...entry.snapshot, stale: true, reason };
      return empty('unavailable', reason, source);
    } finally { clearTimer(timer); controller.abort(); }
  }

  return async (env, context) => {
    const resolved = await connection.resolve(env);
    if (!resolved) return empty('not_configured', 'api_key_required');
    const { source, credential: key } = resolved;
    if (source === 'shoutcast' ? !validRadioPassword(key) : typeof key !== 'string' || key.length > 512 || !/^[\x21-\x7e]+$/.test(key)) return empty('not_configured', 'invalid_api_key', source);
    // Only sanitized aggregates are cached; credentials are never serialized.
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new globalThis.TextEncoder().encode(`${source}\n${key}`));
    const id = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    let entry = entries.get(id);
    if (!entry) {
      if (entries.size >= 8) entries.delete(entries.keys().next().value);
      entry = {};
      entries.set(id, entry);
    }
    if (usable(entry.snapshot, FRESH_MS)) return globalThis.structuredClone(entry.snapshot);
    if (!entry.pending) {
      entry.pending = load(source, key, entry, env).finally(() => { entry.pending = undefined; });
      // Other requests can share this refresh after its first client disconnects.
      context?.waitUntil?.(entry.pending.catch(() => {}));
    }
    return globalThis.structuredClone(await entry.pending);
  };
}

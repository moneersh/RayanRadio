import { CmsError } from './errors.mjs';

const FRESH_MS = 30000;
const STALE_MS = 120000;
const MAX_COUNTRIES = 250;
const MAX_COUNT = 2147483647;
const columns = 'revision, snapshot_json, updated_at';
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const unavailable = () => { throw new CmsError('radio_audience_unavailable', 502); };

function count(value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_COUNT) return unavailable();
  return value;
}

function country(value) {
  if (!object(value) || typeof value.country !== 'string') return unavailable();
  const name = value.country.trim().normalize('NFKC');
  if (!name || name.length > 120 || [...name].some(character => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  })) return unavailable();
  let countryCode;
  if (value.countryCode !== undefined) {
    if (typeof value.countryCode !== 'string' || !/^[a-z]{2}$/i.test(value.countryCode.trim())) return unavailable();
    countryCode = value.countryCode.trim().toLowerCase();
  }
  return { country: name, ...(countryCode ? { countryCode } : {}) };
}

const identity = row => row.countryCode ? `code:${row.countryCode}`
  : `name:${row.country.toLowerCase().replace(/\s+/gu, ' ')}`;
function rows(value, stored = false) {
  if (!Array.isArray(value) || value.length > MAX_COUNTRIES) return unavailable();
  const keys = new Set();
  return value.map(item => {
    const row = country(item);
    const key = identity(row);
    if (keys.has(key)) return unavailable();
    keys.add(key);
    const rawListeners = count(stored ? item.rawListeners : item.listeners);
    if (!stored) return { ...row, rawListeners };
    if (!Number.isInteger(item.multiplier) || item.multiplier < 2 || item.multiplier > 6) return unavailable();
    return { ...row, rawListeners, multiplier: item.multiplier };
  });
}

function total(countries) {
  const value = countries.reduce((sum, row) => sum + row.rawListeners * row.multiplier, 0);
  if (!Number.isSafeInteger(value)) return unavailable();
  return value;
}

function state(row) {
  if (!object(row) || !Number.isSafeInteger(row.revision) || row.revision < 0) return unavailable();
  if (row.revision === 0 && row.snapshot_json === null && row.updated_at === null) {
    return { revision: 0, observedAt: null, countries: [], totalListeners: null };
  }
  if (row.revision === 0 || !Number.isSafeInteger(row.updated_at) || row.updated_at < 0
    || typeof row.snapshot_json !== 'string' || row.snapshot_json.length > 131072) return unavailable();
  const data = JSON.parse(row.snapshot_json);
  if (!object(data)) return unavailable();
  const countries = rows(data.countries, true);
  const totalListeners = total(countries);
  if (data.totalListeners !== totalListeners) return unavailable();
  return { revision: row.revision, observedAt: row.updated_at, countries, totalListeners };
}

function published(snapshot, stale = false) {
  return {
    countries: snapshot.countries.map(row => ({
      country: row.country, listeners: row.rawListeners * row.multiplier,
      ...(row.countryCode ? { countryCode: row.countryCode } : {}),
    })),
    totalListeners: snapshot.totalListeners,
    updatedAt: new Date(snapshot.observedAt).toISOString(),
    stale,
  };
}

/** One persisted public snapshot keeps every route and visitor on the same factors. */
export function createRadioAudience({ countries, now = Date.now, random = Math.random, logger = globalThis.console } = {}) {
  const entries = new WeakMap();
  const usable = (snapshot, ageLimit) => {
    if (!snapshot || snapshot.observedAt === null) return false;
    const age = now() - snapshot.observedAt;
    return age >= 0 && age < ageLimit;
  };
  const remember = (entry, value) => {
    if (!entry.state || value.revision >= entry.state.revision) entry.state = value;
    return entry.state;
  };
  const readState = async database => state(await database.prepare(`SELECT ${columns} FROM cms_radio_audience WHERE id=1`).first());

  async function refresh(database, entry) {
    try {
      let previous = await readState(database);
      remember(entry, previous);
      if (usable(previous, FRESH_MS)) { entry.retryAt = 0; return published(previous); }
      const source = await countries();
      if (!object(source)) return unavailable();
      const current = rows(source.countries);
      for (let attempt = 0; attempt < 3; attempt++) {
        const old = new Map(previous.countries.map(row => [identity(row), row]));
        const adjusted = current.map(row => {
          const prior = old.get(identity(row));
          let multiplier = prior?.rawListeners === row.rawListeners ? prior.multiplier : null;
          if (multiplier === null) {
            const draw = random();
            if (typeof draw !== 'number' || !Number.isFinite(draw) || draw < 0 || draw >= 1) return unavailable();
            multiplier = 2 + Math.floor(draw * 5);
          }
          return { ...row, multiplier };
        });
        const next = { countries: adjusted, totalListeners: total(adjusted) };
        const serialized = JSON.stringify(next);
        if (serialized.length > 131072) return unavailable();
        const observedAt = now();
        if (!Number.isSafeInteger(observedAt) || observedAt < 0) return unavailable();
        const result = await database.prepare(`UPDATE cms_radio_audience SET snapshot_json=?, updated_at=?, revision=revision+1
          WHERE id=1 AND revision=? RETURNING ${columns}`)
          .bind(serialized, observedAt, previous.revision).first();
        if (result) { entry.retryAt = 0; return published(remember(entry, state(result))); }
        // A different isolate won the refresh. Its factors are authoritative.
        previous = await readState(database);
        remember(entry, previous);
        if (usable(previous, FRESH_MS)) { entry.retryAt = 0; return published(previous); }
      }
      return unavailable();
    } catch {
      entry.retryAt = now() + FRESH_MS;
      logger.error(JSON.stringify({ event: 'cms_radio_audience_failed', code: 'radio_audience_unavailable' }));
      if (usable(entry.state, STALE_MS)) return published(entry.state, true);
      return unavailable();
    }
  }

  return {
    async read(env, context) {
      const database = env?.CMS_DB;
      if (!database || typeof database.prepare !== 'function') return unavailable();
      let entry = entries.get(database);
      if (!entry) { entry = {}; entries.set(database, entry); }
      if (usable(entry.state, FRESH_MS)) return published(entry.state);
      if (now() < (entry.retryAt || 0)) {
        if (usable(entry.state, STALE_MS)) return published(entry.state, true);
        return unavailable();
      }
      if (!entry.pending) {
        entry.pending = refresh(database, entry).finally(() => { entry.pending = undefined; });
        context?.waitUntil?.(entry.pending.catch(() => {}));
      }
      return globalThis.structuredClone(await entry.pending);
    },
  };
}

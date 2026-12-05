import { CmsError } from './errors.mjs';
import { createRadioStatus } from './radio.mjs';

const INTERVAL_MINUTES = 15;
const INTERVAL_MS = INTERVAL_MINUTES * 60_000;
const RETENTION_DAYS = 90;
const RETENTION_MS = RETENTION_DAYS * 86_400_000;
const MAX_COUNT = 2_147_483_647;
const MAX_AGE_MS = 120_000;
const DAYS = [1, 7, 30, 90];
const count = value => value === null || Number.isSafeInteger(value) && value >= 0 && value <= MAX_COUNT;
const unavailable = () => new CmsError('radio_history_unavailable', 503);
const timestamp = value => Number.isSafeInteger(value) && value >= 0;
const iso = value => new Date(value).toISOString();
const bucket = (value, width) => Math.floor(value / width) * width;

function database(env) {
  if (!env?.CMS_DB?.prepare) throw new CmsError('cms_storage_not_configured');
  return env.CMS_DB;
}

async function storage(action) {
  try { return await action(); }
  catch (error) { if (error instanceof CmsError) throw error; throw unavailable(); }
}

export function parseRadioHistoryQuery(query) {
  if ([...query.keys()].some(key => key !== 'days') || query.getAll('days').length > 1
    || query.has('days') && !['1', '7', '30', '90'].includes(query.get('days'))) throw new CmsError('invalid_query', 400);
  return { days: Number(query.get('days') ?? 7) };
}

/** Raw provider observations survive worker reloads and never depend on an open dashboard. */
export function createRadioHistory({ now = Date.now, logger = globalThis.console,
  radioStatus = createRadioStatus({ now, logger, cache: null }),
} = {}) {
  const record = async (env, snapshot) => {
    const db = database(env), at = now();
    if (!timestamp(at)) throw unavailable();
    // Cached failure fallbacks and absent counters must remain gaps, not new samples.
    if (!snapshot || snapshot.stale !== false || snapshot.station !== 'Rayan FM'
      || typeof snapshot.updatedAt !== 'string' || !Number.isFinite(Date.parse(snapshot.updatedAt))) return { stored: false };
    const observedAt = Date.parse(snapshot.updatedAt);
    if (!timestamp(observedAt) || iso(observedAt) !== snapshot.updatedAt || observedAt > at || at - observedAt >= MAX_AGE_MS) return { stored: false };
    if (!count(snapshot.currentListeners) || !count(snapshot.peakListeners)) throw new CmsError('radio_history_invalid_snapshot', 502);
    if (snapshot.currentListeners === null && snapshot.peakListeners === null) return { stored: false };
    const result = await storage(() => db.prepare(`INSERT INTO cms_radio_listener_history
      (sampled_at,observed_at,current_listeners,peak_listeners) VALUES(?,?,?,?)
      ON CONFLICT(sampled_at) DO NOTHING`).bind(bucket(observedAt, INTERVAL_MS), observedAt, snapshot.currentListeners, snapshot.peakListeners).run());
    return { stored: result?.meta?.changes === 1 };
  };

  const prune = async env => {
    const db = database(env), at = now();
    if (!timestamp(at)) throw unavailable();
    await storage(() => db.prepare('DELETE FROM cms_radio_listener_history WHERE observed_at<=?').bind(at - RETENTION_MS).run());
  };

  const collect = async (env, context) => {
    database(env);
    // Retention cleanup and sampling are independent, including during provider outages.
    const [cleanup, sample] = await Promise.allSettled([
      prune(env), Promise.resolve().then(() => radioStatus(context)).then(snapshot => record(env, snapshot)),
    ]);
    if (sample.status === 'rejected') throw sample.reason;
    if (cleanup.status === 'rejected') throw cleanup.reason;
    return sample.value;
  };

  const read = async (env, { days = 7 } = {}) => {
    if (!DAYS.includes(days)) throw new CmsError('invalid_query', 400);
    const db = database(env), at = now();
    if (!timestamp(at)) throw unavailable();
    const bucketMinutes = days <= 7 ? INTERVAL_MINUTES : 60;
    const width = bucketMinutes * 60_000;
    const first = bucket(at, width) - days * 86_400_000, last = bucket(at, width);
    const maximum = days * 1440 / bucketMinutes + 1;
    const result = await storage(() => db.prepare(`SELECT CAST(sampled_at/? AS INTEGER)*? AS bucket_at,
      AVG(current_listeners) AS current_listeners, MAX(peak_listeners) AS peak_listeners, COUNT(*) AS sample_count
      FROM cms_radio_listener_history WHERE sampled_at>=? AND observed_at>? AND observed_at<=?
      GROUP BY bucket_at ORDER BY bucket_at LIMIT ?`).bind(width, width, first, at - RETENTION_MS, at, maximum).all());
    if (!Array.isArray(result?.results) || result.results.length > maximum) throw unavailable();
    const rows = new Map();
    let sampleCount = 0;
    for (const row of result.results) {
      const average = row.current_listeners;
      if (!timestamp(row.bucket_at) || row.bucket_at < first || row.bucket_at > last || row.bucket_at % width !== 0 || rows.has(row.bucket_at)
        || average !== null && (typeof average !== 'number' || !Number.isFinite(average) || average < 0 || average > MAX_COUNT)
        || !count(row.peak_listeners) || !Number.isSafeInteger(row.sample_count) || row.sample_count < 1 || row.sample_count > bucketMinutes / INTERVAL_MINUTES) throw unavailable();
      rows.set(row.bucket_at, { currentListeners: average === null ? null : Math.round(average), peakListeners: row.peak_listeners, sampleCount: row.sample_count });
      sampleCount += row.sample_count;
    }
    const points = [];
    for (let point = first; point <= last; point += width) {
      points.push({ at: iso(point), ...(rows.get(point) || { currentListeners: null, peakListeners: null, sampleCount: 0 }) });
    }
    return { source: 'shoutcast', fetchedAt: iso(at), retentionDays: RETENTION_DAYS, intervalMinutes: INTERVAL_MINUTES,
      bucketMinutes, days, from: iso(first), to: iso(at), sampleCount, points };
  };

  return { record, prune, collect, read };
}

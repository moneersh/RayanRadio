import { CmsError } from './errors.mjs';

const { URL, AbortController, TextDecoder, structuredClone, console } = globalThis;
const SOURCE = 'https://broadcast.shoutstream.co.uk/controller/Event/332/upcomingEvents';
const TIME_ZONE = 'Asia/Damascus';
const DAY_MS = 86400000;
const FRESH_MS = 60000;
const STALE_MS = 120000;
const DEADLINE_MS = 6000;
const BODY_LIMIT = 512 * 1024;
const ROW_LIMIT = 1000;
const CACHE_LIMIT = 16;
const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const unavailable = () => new CmsError('radio_schedule_unavailable', 502);
const invalidDate = () => new CmsError('radio_schedule_invalid_date', 400);
// eslint-disable-next-line no-control-regex -- Reject controls at the provider text boundary.
const controls = /[\u0000-\u001f\u007f]/u;

function calendarDate(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return null;
  const at = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === value ? at : null;
}

function stationParts(at) {
  return Object.fromEntries(formatter.formatToParts(at).filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
}

function stationDate(at) {
  const parts = stationParts(at);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function stationOffset(at) {
  const parts = stationParts(at);
  return Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}.000Z`) - at;
}

export function radioScheduleMidnight(date) {
  const wall = calendarDate(date);
  if (wall === null) throw invalidDate();
  let at = wall;
  for (let attempt = 0; attempt < 3; attempt++) at = wall - stationOffset(at);
  const parts = stationParts(at);
  if (stationDate(at) !== date || parts.hour !== '00' || parts.minute !== '00' || parts.second !== '00') throw invalidDate();
  const offset = stationOffset(at) / 60000;
  if (!Number.isInteger(offset)) throw invalidDate();
  const absolute = Math.abs(offset);
  const suffix = `${offset < 0 ? '-' : '+'}${String(Math.floor(absolute / 60)).padStart(2, '0')}:${String(absolute % 60).padStart(2, '0')}`;
  return { at, query: `${date}T00:00:00${suffix}` };
}

function requestedDay(date, now) {
  const day = calendarDate(date);
  if (day === null) throw invalidDate();
  const today = calendarDate(stationDate(now));
  const distance = (day - today) / DAY_MS;
  if (distance < -31 || distance > 6) throw invalidDate();
  const nextDate = new Date(day + DAY_MS).toISOString().slice(0, 10);
  return { start: radioScheduleMidnight(date), end: radioScheduleMidnight(nextDate) };
}

function timestamp(value) {
  if (typeof value !== 'string') throw unavailable();
  const match = value.match(/^([1-9]\d{3}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-](\d{2}):(\d{2}))$/);
  if (!match || calendarDate(match[1]) === null || Number(match[2]) > 23 || Number(match[3]) > 59 || Number(match[4]) > 59
    || match[5] !== 'Z' && (Number(match[6]) > 23 || Number(match[7]) > 59)) throw unavailable();
  const at = Date.parse(value);
  if (!Number.isFinite(at)) throw unavailable();
  return at;
}

function eventId(value) {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) throw unavailable();
    return String(value);
  }
  if (typeof value !== 'string' || !value.trim() || value.length > 128 || controls.test(value)) throw unavailable();
  return value;
}

function projectEvents(data, day) {
  if (!Array.isArray(data) || data.length > ROW_LIMIT) throw unavailable();
  const events = new Map();
  for (const row of data) {
    if (!object(row) || typeof row.title !== 'string' || !row.title.trim() || row.title.length > 500
      || controls.test(row.title) || !['playlist', 'dj', 'event'].includes(row.type)) throw unavailable();
    const id = eventId(row.event_id ?? row.id);
    const start = timestamp(row.start);
    const end = timestamp(row.end);
    if (end <= start || end - start > 31 * DAY_MS) throw unavailable();
    // MediaCP can return neighboring occurrences outside the requested date.
    if (start >= day.end.at || end <= day.start.at) continue;
    const event = { id, title: row.title, startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString(), type: row.type };
    const key = `${id}\u0000${event.startsAt}\u0000${event.endsAt}`;
    const previous = events.get(key);
    if (!previous || `${event.type}\u0000${event.title}` < `${previous.type}\u0000${previous.title}`) events.set(key, event);
  }
  const compare = (left, right) => left < right ? -1 : left > right ? 1 : 0;
  return [...events.values()].sort((left, right) => compare(left.startsAt, right.startsAt)
    || compare(left.endsAt, right.endsAt) || compare(left.id, right.id) || compare(left.type, right.type) || compare(left.title, right.title));
}

async function jsonBody(response, signal) {
  if (!response.body || !response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) throw unavailable();
  const declared = response.headers.get('Content-Length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > BODY_LIMIT)) throw unavailable();
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  let bytes = 0;
  let body = '';
  try {
    while (true) {
      if (signal.aborted) throw new CmsError('radio_schedule_timeout', 504);
      const { done, value } = await reader.read();
      if (signal.aborted) throw new CmsError('radio_schedule_timeout', 504);
      if (done) break;
      bytes += value.byteLength;
      if (bytes > BODY_LIMIT) { cancel(); throw unavailable(); }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

/** Public provider reads only; the Worker route controls who may view the report. */
export function createRadioSchedule({ fetchImpl = globalThis.fetch, now = Date.now, logger = console,
  setTimer = globalThis.setTimeout, clearTimer = globalThis.clearTimeout } = {}) {
  const entries = new Map();
  const usable = (snapshot, maximumAge, inclusive = false) => {
    if (!snapshot) return false;
    const age = now() - Date.parse(snapshot.updatedAt);
    return age >= 0 && (inclusive ? age <= maximumAge : age < maximumAge);
  };

  async function load(date, day) {
    const url = new URL(SOURCE);
    url.searchParams.set('start', day.start.query);
    url.searchParams.set('end', day.end.query);
    const controller = new AbortController();
    let timer;
    try {
      const operation = (async () => {
        const response = await fetchImpl(url.href, {
          method: 'GET', headers: { Accept: 'application/json' }, credentials: 'omit', redirect: 'manual', signal: controller.signal,
        });
        if (!response.ok || response.redirected || response.url && response.url !== url.href) {
          void response.body?.cancel().catch(() => {});
          throw unavailable();
        }
        const events = projectEvents(await jsonBody(response, controller.signal), day);
        return { source: 'mediacp', timeZone: TIME_ZONE, date, updatedAt: new Date(now()).toISOString(), stale: false, events };
      })();
      return await Promise.race([operation, new Promise((_, reject) => {
        timer = setTimer(() => { controller.abort(); reject(new CmsError('radio_schedule_timeout', 504)); }, DEADLINE_MS);
      })]);
    } catch (error) {
      const failure = controller.signal.aborted || error instanceof CmsError && error.code === 'radio_schedule_timeout'
        ? new CmsError('radio_schedule_timeout', 504) : unavailable();
      try { logger?.error?.(JSON.stringify({ event: 'cms_radio_schedule_failed', code: failure.code })); } catch { /* Diagnostics must not affect reports. */ }
      throw failure;
    } finally { clearTimer(timer); controller.abort(); }
  }

  return async (date, context) => {
    const day = requestedDay(date, now());
    let entry = entries.get(date);
    if (!entry) {
      if (entries.size >= CACHE_LIMIT) {
        const oldest = [...entries].find(([, value]) => !value.pending)?.[0];
        if (oldest === undefined) throw unavailable();
        entries.delete(oldest);
      }
      entry = {};
    }
    entries.delete(date);
    entries.set(date, entry);
    if (usable(entry.snapshot, FRESH_MS)) return structuredClone(entry.snapshot);
    if (!entry.pending) {
      entry.pending = load(date, day).then(snapshot => { entry.snapshot = snapshot; return snapshot; })
        .finally(() => { entry.pending = undefined; });
    }
    context?.waitUntil?.(entry.pending.catch(() => {}));
    try { return structuredClone(await entry.pending); }
    catch (error) {
      if (usable(entry.snapshot, STALE_MS, true)) return { ...structuredClone(entry.snapshot), stale: true };
      throw error;
    }
  };
}

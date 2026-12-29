import { ApiError } from '../api';
import { CMS_TIME_ZONE } from '../time';

export const RADIO_SCHEDULE_TIME_ZONE = CMS_TIME_ZONE;
const DAY = 86400000;
const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: RADIO_SCHEDULE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const timeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: RADIO_SCHEDULE_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const invalid = () => { throw new ApiError(502, 'radio_schedule_invalid_response'); };
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const parts = (at: number) => Object.fromEntries(dateFormatter.formatToParts(at).filter(part => part.type !== 'literal').map(part => [part.type, part.value]));

export interface RadioScheduleEvent {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  type: 'playlist' | 'dj' | 'event';
}
export interface RadioScheduleReport {
  source: 'mediacp';
  timeZone: typeof RADIO_SCHEDULE_TIME_ZONE;
  date: string;
  updatedAt: string;
  stale: boolean;
  events: RadioScheduleEvent[];
}

export function validScheduleDate(value: string): boolean {
  const at = Date.parse(`${value}T00:00:00.000Z`);
  return /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) && Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === value;
}
export function stationScheduleDate(at = Date.now()): string {
  const value = parts(at);
  return `${value.year}-${value.month}-${value.day}`;
}
export function shiftScheduleDate(value: string, days: number): string {
  if (!validScheduleDate(value)) return invalid();
  return new Date(Date.parse(`${value}T00:00:00.000Z`) + days * DAY).toISOString().slice(0, 10);
}
export function scheduleDayBounds(value: string): { start: number; end: number } {
  const midnight = (date: string) => {
    if (!validScheduleDate(date)) return invalid();
    const wall = Date.parse(`${date}T00:00:00.000Z`);
    let at = wall;
    for (let index = 0; index < 3; index++) {
      const value = parts(at);
      const offset = Date.parse(`${value.year}-${value.month}-${value.day}T${value.hour}:${value.minute}:${value.second}.000Z`) - at;
      at = wall - offset;
    }
    return at;
  };
  return { start: midnight(value), end: midnight(shiftScheduleDate(value, 1)) };
}
function timestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}
export function parseRadioSchedule(value: unknown, date: string, now = Date.now()): RadioScheduleReport {
  if (!object(value) || value.source !== 'mediacp' || value.timeZone !== RADIO_SCHEDULE_TIME_ZONE
    || value.date !== date || !validScheduleDate(date) || !timestamp(value.updatedAt)
    || Date.parse(value.updatedAt) > now + 300000 || typeof value.stale !== 'boolean'
    || !Array.isArray(value.events) || value.events.length > 1000) return invalid();
  const bounds = scheduleDayBounds(date);
  const seen = new Set<string>();
  const events = value.events.map(row => {
    if (!object(row) || typeof row.id !== 'string' || !row.id.trim() || row.id.length > 128
      || typeof row.title !== 'string' || !row.title.trim() || row.title.length > 500
      || !timestamp(row.startsAt) || !timestamp(row.endsAt)
      || typeof row.type !== 'string' || !['playlist', 'dj', 'event'].includes(row.type)) return invalid();
    const start = Date.parse(row.startsAt);
    const end = Date.parse(row.endsAt);
    const key = `${row.id}\n${row.startsAt}\n${row.endsAt}`;
    if (end <= start || end - start > 31 * DAY || start >= bounds.end || end <= bounds.start || seen.has(key)) return invalid();
    seen.add(key);
    return { id: row.id, title: row.title, startsAt: row.startsAt, endsAt: row.endsAt, type: row.type as RadioScheduleEvent['type'] };
  }).sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.endsAt.localeCompare(b.endsAt) || a.id.localeCompare(b.id));
  return { source: 'mediacp', timeZone: RADIO_SCHEDULE_TIME_ZONE, date, updatedAt: value.updatedAt, stale: value.stale, events };
}
export function scheduleEventTimes(event: RadioScheduleEvent, date: string) {
  const bounds = scheduleDayBounds(date);
  const start = Date.parse(event.startsAt);
  const end = Date.parse(event.endsAt);
  return {
    start: start <= bounds.start ? '00:00' : timeFormatter.format(start),
    end: end >= bounds.end ? '24:00' : timeFormatter.format(end),
    previousDay: start < bounds.start,
    nextDay: end > bounds.end,
  };
}
export function scheduleDateLabel(date: string): string {
  return new Intl.DateTimeFormat('en', { timeZone: RADIO_SCHEDULE_TIME_ZONE, weekday: 'long', year: 'numeric', month: 'short', day: 'numeric' }).format(scheduleDayBounds(date).start + 12 * 3600000);
}

export const CMS_TIME_ZONE = 'Asia/Damascus';
export const CMS_TIME_ZONE_LABEL = 'As-Suwayda';
export const CMS_TIME_ZONE_LABEL_AR = 'السويداء';

export function cmsTimeZoneLabel(locale = 'en'): string {
  return locale.startsWith('ar') ? CMS_TIME_ZONE_LABEL_AR : CMS_TIME_ZONE_LABEL;
}

const inputPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const inputFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: CMS_TIME_ZONE,
  calendar: 'iso8601',
  numberingSystem: 'latn',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** Format an instant for a datetime-local field in the station's timezone. */
export function cmsDateTimeInput(value: string | number | Date | null | undefined): string {
  if (value == null || value === '') return '';
  // Offsetless strings are wall times, not instants; never parse them in the device timezone.
  if (typeof value === 'string' && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = Object.fromEntries(inputFormatter.formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** Convert a Damascus wall time to an instant, rejecting invalid dates and DST gaps. */
export function cmsDateTimeIso(value: string): string | null {
  if (!inputPattern.test(value)) return null;
  const wallTime = Date.parse(`${value}:00.000Z`);
  if (!Number.isFinite(wallTime) || new Date(wallTime).toISOString().slice(0, 16) !== value) return null;

  // Read IANA offsets on either side of the date, including historical transitions.
  // Trying both offsets also makes repeated wall times deterministic (the earlier instant).
  const candidates = [-86400000, 0, 86400000].map(delta => {
    const probe = wallTime + delta;
    const stationTime = Date.parse(`${cmsDateTimeInput(probe)}:00.000Z`);
    return wallTime - (stationTime - probe);
  });
  const instant = candidates.sort((a, b) => a - b).find(candidate => cmsDateTimeInput(candidate) === value);
  return instant === undefined ? null : new Date(instant).toISOString();
}

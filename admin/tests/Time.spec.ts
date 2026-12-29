import { describe, expect, it } from 'vitest';
import { CMS_TIME_ZONE, cmsDateTimeInput, cmsDateTimeIso } from '../src/time';

describe('CMS Damascus time', () => {
  it('shows the Damascus day across midnight regardless of the device timezone', () => {
    expect(CMS_TIME_ZONE).toBe('Asia/Damascus');
    expect(cmsDateTimeInput('2026-12-28T21:30:00.000Z')).toBe('2026-12-29T00:30');
    expect(cmsDateTimeInput('2026-12-29T00:30:00+03:00')).toBe('2026-12-29T00:30');
    expect(cmsDateTimeInput(new Date('2026-12-28T21:30:00.000Z'))).toBe('2026-12-29T00:30');
    expect(cmsDateTimeInput(Date.parse('2026-12-28T21:30:00.000Z'))).toBe('2026-12-29T00:30');
  });

  it('saves Damascus inputs as the correct UTC instant across day and year boundaries', () => {
    expect(cmsDateTimeIso('2026-12-29T00:30')).toBe('2026-12-28T21:30:00.000Z');
    expect(cmsDateTimeIso('2027-01-01T01:15')).toBe('2026-12-31T22:15:00.000Z');
    expect(cmsDateTimeIso('2027-07-01T15:30')).toBe('2027-07-01T12:30:00.000Z');
    expect(cmsDateTimeIso('2028-02-29T12:00')).toBe('2028-02-29T09:00:00.000Z');
  });

  it('uses the timezone rules for the selected date', () => {
    expect(cmsDateTimeIso('2021-01-15T12:00')).toBe('2021-01-15T10:00:00.000Z');
    expect(cmsDateTimeIso('2021-07-15T12:00')).toBe('2021-07-15T09:00:00.000Z');
    expect(cmsDateTimeIso('2021-03-26T00:30')).toBeNull();
    expect(cmsDateTimeIso('2021-10-28T23:30')).toBe('2021-10-28T20:30:00.000Z');
  });

  it.each(['', '2027-02-29T12:00', '2027-02-30T12:00', '2026-04-31T10:00', '2026-13-01T12:00',
    '2026-12-29T24:00', '2026-12-29T12:60', '2026-12-29', '2026-12-29T12:00Z', 'not a date'])('rejects invalid wall time %j', value => {
    expect(cmsDateTimeIso(value)).toBeNull();
  });

  it('leaves empty, invalid and offsetless instants blank', () => {
    for (const value of [null, undefined, '', 'bad', '2026-12-29T12:00', NaN]) expect(cmsDateTimeInput(value)).toBe('');
  });
});

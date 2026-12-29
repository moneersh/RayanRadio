export interface SeasonalConfig {
  enabled: boolean;
  start: string;
  end: string;
  timeZone: string;
  snowfall: boolean;
  festiveLights: boolean;
  countdown: boolean;
}

/** Explicit Damascus offsets keep the same window for listeners worldwide. */
export const seasonalConfig: Readonly<SeasonalConfig> = {
  enabled: true,
  start: '2026-12-29T00:00:00+03:00',
  end: '2027-01-01T00:00:00+03:00',
  timeZone: 'Asia/Damascus',
  snowfall: true,
  festiveLights: true,
  countdown: true,
};

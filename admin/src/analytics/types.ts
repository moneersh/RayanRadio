export type AnalyticsRange = '7d' | '28d' | '90d';
export type ChartMetric = 'activeUsers' | 'screenPageViews' | 'sessions';
export type MetricValue = number | null;

export interface AnalyticsSummary {
  activeUsers: MetricValue;
  totalUsers: MetricValue;
  screenPageViews: MetricValue;
  sessions: MetricValue;
  newUsers: MetricValue;
  engagementRate: MetricValue;
  averageSessionDuration: MetricValue;
}

export interface DailyActivity {
  date: string;
  activeUsers: MetricValue;
  screenPageViews: MetricValue;
  sessions: MetricValue;
}

export interface WebsiteAnalyticsReport {
  propertyId: string | null;
  range: AnalyticsRange;
  period: { days: number; startDate: string | null; endDate: string | null; timeZone: string | null };
  summary: AnalyticsSummary;
  daily: DailyActivity[];
  pages: { pagePath: string; screenPageViews: MetricValue; activeUsers: MetricValue; averageSessionDuration: MetricValue }[];
  countries: { country: string; activeUsers: MetricValue }[];
  channels: { channel: string; sessions: MetricValue }[];
  sources: { sourceMedium: string; sessions: MetricValue }[];
  events: { eventName: string; eventCount: MetricValue }[];
  languages: { pagePath: string; language: string; screenPageViews: MetricValue }[];
  generatedAt: string;
  cache: { cached: boolean; expiresAt: string | null; refreshAvailableAt: string | null };
  dataQuality: {
    subjectToThresholding: boolean;
    dataLossFromOtherRow: boolean;
    sampling: { report: string; samplesReadCount: string | null; samplingSpaceSize: string | null }[];
    currencyCode: string | null;
  };
}

import { sendAnalyticsEvent } from '../../../services/analytics/analyticsTransport';

export type RadioEventName = 'radio_share' | 'radio_copy_link' | 'radio_copy_stream' | 'radio_shared_visit' | 'radio_play' | 'radio_autoplay_blocked' | 'radio_buffering' | 'radio_playback_failure' | 'radio_reconnect' | 'radio_recovery_success' | 'radio_recovery_exhausted' | 'radio_schedule_view' | 'radio_schedule_tab_change' | 'radio_country_stats_view' | 'radio_news_click' | 'radio_widget_error' | 'radio_direct_stream_open' | 'radio_status_view' | 'radio_status_error';

export interface RadioDiagnosticParameters {
  startup_ms?: number;
  recovery_ms?: number;
  recovery_attempts?: number;
  retry_delay_ms?: number;
  reason?: string;
  online?: boolean;
  browser_family?: 'chrome' | 'edge' | 'firefox' | 'safari' | 'samsung' | 'other';
}

const RADIO_DIAGNOSTIC_REASONS = new Set([
  'waiting', 'stalled', 'buffering', 'interruption', 'native-pause', 'resume', 'restart', 'media-error', 'media-error-1', 'media-error-2',
  'media-error-3', 'media-error-4', 'media-error-unknown', 'ended', 'network-error',
  'play-rejected', 'playback', 'online', 'offline', 'missing-stream-url',
  'NotAllowedError', 'NotSupportedError', 'NetworkError', 'AbortError', 'PlaybackError', 'Error',
]);
const RADIO_BROWSER_FAMILIES = new Set(['chrome', 'edge', 'firefox', 'safari', 'samsung', 'other']);

/** Copy only bounded technical measurements, never arbitrary diagnostic details. */
function radioDiagnosticParameters(input: RadioDiagnosticParameters): RadioDiagnosticParameters {
  const safe: RadioDiagnosticParameters = {};
  for (const key of ['startup_ms', 'recovery_ms', 'retry_delay_ms', 'recovery_attempts'] as const) {
    const value = input[key];
    const maximum = key === 'recovery_attempts' ? 1000 : 86400000;
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= maximum) {
      safe[key] = Math.round(value);
    }
  }
  if (typeof input.reason === 'string' && RADIO_DIAGNOSTIC_REASONS.has(input.reason)) safe.reason = input.reason;
  if (typeof input.online === 'boolean') safe.online = input.online;
  if (typeof input.browser_family === 'string' && RADIO_BROWSER_FAMILIES.has(input.browser_family)) safe.browser_family = input.browser_family;
  return safe;
}

/** Public radio metrics without importing the site's routes, stores or locales. */
export function trackRadioEvent(eventName: RadioEventName, input: RadioDiagnosticParameters = {}): void {
  if (typeof window === 'undefined') return;
  sendAnalyticsEvent('event', eventName, {
    page_location: window.location.href.split(/[?#]/, 1)[0],
    page_title: document.title || '',
    language: document.documentElement.lang === 'en' ? 'en' : 'ar',
    ...radioDiagnosticParameters(input),
  });
}

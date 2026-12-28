import { trackRadioEvent, type RadioDiagnosticParameters, type RadioEventName } from './radioAnalytics';
import type { PlayerDiagnosticEvent } from './player-diagnostics';

function browserFamily(): RadioDiagnosticParameters['browser_family'] {
  // Report a broad family only; never transmit the user-agent string or version.
  let agent = '';
  try { agent = navigator.userAgent || ''; } catch { return 'other'; }
  if (/SamsungBrowser\//i.test(agent)) return 'samsung';
  if (/Edg(?:A|iOS)?\//i.test(agent)) return 'edge';
  if (/(?:Firefox|FxiOS)\//i.test(agent)) return 'firefox';
  if (/(?:Chrome|CriOS)\//i.test(agent)) return 'chrome';
  if (/Version\/[^ ]+.*Safari\//i.test(agent)) return 'safari';
  return 'other';
}

/** Share the existing Google tag across the Vue player and the News radio island. */
export function trackRadioPlaybackDiagnostic(event: PlayerDiagnosticEvent): void {
  let name: RadioEventName;
  const details = event.details;
  const metrics: RadioDiagnosticParameters = { browser_family: browserFamily() };
  if (typeof details.reason === 'string') metrics.reason = details.reason;
  if (typeof details.online === 'boolean') metrics.online = details.online;

  switch (event.event) {
    case 'playback-started':
      // Recovery has its own success event. The accompanying native-started
      // confirmation must not count the same recovery as another listener Play.
      if (details.recoveryConfirmation === true) return;
      name = 'radio_play';
      if (typeof details.startupMs === 'number') metrics.startup_ms = details.startupMs;
      break;
    case 'buffering':
      name = 'radio_buffering';
      break;
    case 'playback-failed':
      // Terminal UI summaries follow the native error diagnostic. Count the
      // actual failure once rather than counting both representations.
      if (details.reason === 'pressPlay' || details.reason === 'streamError') return;
      name = details.reason === 'NotAllowedError' ? 'radio_autoplay_blocked' : 'radio_playback_failure';
      break;
    case 'recovery-scheduled':
      name = 'radio_reconnect';
      if (typeof details.attempt === 'number') metrics.recovery_attempts = details.attempt;
      if (typeof details.delayMs === 'number') metrics.retry_delay_ms = details.delayMs;
      break;
    case 'recovery-succeeded':
      name = 'radio_recovery_success';
      if (typeof details.attempts === 'number') metrics.recovery_attempts = details.attempts;
      if (typeof details.downtimeMs === 'number') metrics.recovery_ms = details.downtimeMs;
      break;
    case 'recovery-exhausted':
      name = 'radio_recovery_exhausted';
      if (typeof details.attempts === 'number') metrics.recovery_attempts = details.attempts;
      if (typeof details.downtimeMs === 'number') metrics.recovery_ms = details.downtimeMs;
      break;
    default:
      return;
  }

  try { trackRadioEvent(name, metrics); } catch { /* Analytics never controls playback. */ }
}

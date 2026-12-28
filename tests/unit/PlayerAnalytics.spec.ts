import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackRadioPlaybackDiagnostic } from '../../src/features/radio/analytics/player-analytics';
import type { PlayerDiagnosticEvent, PlayerDiagnosticEventName } from '../../src/features/radio/analytics/player-diagnostics';
import { trackRadioEvent, type RadioDiagnosticParameters } from '../../src/services/analytics/analytics';

const diagnostic = (
  event: PlayerDiagnosticEventName,
  details: PlayerDiagnosticEvent['details'] = {},
): PlayerDiagnosticEvent => ({ timestamp: '2026-12-15T00:00:00.000Z', event, level: 'info', details });

describe('radio performance analytics', () => {
  const gtag = vi.fn();
  let previousUrl: string;
  let previousTitle: string;
  let previousLanguage: string;

  beforeEach(() => {
    previousUrl = window.location.href;
    previousTitle = document.title;
    previousLanguage = document.documentElement.lang;
    window.history.replaceState({}, '', '/en/live/?email=private@example.com#listener-private');
    document.title = 'Listen Live | Rayan FM';
    document.documentElement.lang = 'en';
    gtag.mockReset();
    vi.stubGlobal('gtag', gtag);
    vi.stubGlobal('dataLayer', []);
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 Chrome/143.0.0.0 Safari/537.36');
  });

  afterEach(() => {
    window.history.replaceState({}, '', previousUrl);
    document.title = previousTitle;
    document.documentElement.lang = previousLanguage;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('records startup, buffering and actual playback failures with bounded technical data', () => {
    trackRadioPlaybackDiagnostic(diagnostic('playback-started', { startupMs: 1240.4, confirmedPlayback: true }));
    trackRadioPlaybackDiagnostic(diagnostic('buffering', { reason: 'waiting', online: true, readyState: 2 }));
    trackRadioPlaybackDiagnostic(diagnostic('playback-failed', { reason: 'media-error-2', online: false }));

    expect(gtag.mock.calls.map(call => [call[1], call[2]])).toEqual([
      ['radio_play', expect.objectContaining({ startup_ms: 1240, browser_family: 'chrome' })],
      ['radio_buffering', expect.objectContaining({ reason: 'waiting', online: true })],
      ['radio_playback_failure', expect.objectContaining({ reason: 'media-error-2', online: false })],
    ]);
    expect(gtag.mock.calls[0][2]).toEqual({
      page_location: window.location.origin + '/en/live/',
      page_title: 'Listen Live | Rayan FM', language: 'en', browser_family: 'chrome', startup_ms: 1240,
    });
  });

  it.each(['stalled', 'buffering', 'native-pause', 'resume', 'restart'])('records %s retry, success duration and exhausted recovery for recovery-rate comparisons', reason => {
    trackRadioPlaybackDiagnostic(diagnostic('recovery-scheduled', { reason, attempt: 2, delayMs: 2000, online: true }));
    trackRadioPlaybackDiagnostic(diagnostic('recovery-succeeded', { reason, attempts: 2, downtimeMs: 4250 }));
    trackRadioPlaybackDiagnostic(diagnostic('recovery-exhausted', { reason: 'network-error', attempts: 5, online: true }));
    expect(gtag.mock.calls.map(call => [call[1], call[2]])).toEqual([
      ['radio_reconnect', expect.objectContaining({ recovery_attempts: 2, retry_delay_ms: 2000, reason, online: true })],
      ['radio_recovery_success', expect.objectContaining({ recovery_attempts: 2, recovery_ms: 4250, reason })],
      ['radio_recovery_exhausted', expect.objectContaining({ recovery_attempts: 5, reason: 'network-error', online: true })],
    ]);
  });

  it('counts recovery success once when it is followed by its playback-started confirmation', () => {
    trackRadioPlaybackDiagnostic(diagnostic('recovery-succeeded', { reason: 'restart', attempts: 1, downtimeMs: 1500 }));
    trackRadioPlaybackDiagnostic(diagnostic('playback-started', { confirmedPlayback: true, recoveryConfirmation: true }));
    expect(gtag.mock.calls.map(call => call[1])).toEqual(['radio_recovery_success']);
  });

  it('counts autoplay rejection once and omits duplicate terminal UI summaries', () => {
    trackRadioPlaybackDiagnostic(diagnostic('playback-failed', { reason: 'NotAllowedError' }));
    trackRadioPlaybackDiagnostic(diagnostic('playback-failed', { reason: 'pressPlay' }));
    trackRadioPlaybackDiagnostic(diagnostic('playback-failed', { reason: 'streamError' }));
    trackRadioPlaybackDiagnostic(diagnostic('playback-attempt'));
    trackRadioPlaybackDiagnostic(diagnostic('playback-paused'));
    trackRadioPlaybackDiagnostic(diagnostic('interruption'));
    expect(gtag).toHaveBeenCalledOnce();
    expect(gtag).toHaveBeenCalledWith('event', 'radio_autoplay_blocked', expect.objectContaining({ reason: 'NotAllowedError' }));
  });

  it('never sends raw user agents, song metadata, URLs, timestamps or arbitrary diagnostic details', () => {
    const privateAgent = 'Mozilla/5.0 (private-device-model) Version/18.0 Mobile/15 Safari/604.1';
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(privateAgent);
    trackRadioPlaybackDiagnostic(diagnostic('playback-failed', {
      reason: 'https://stream.example/private?token=secret',
      title: 'Private song', artist: 'Private artist', artwork: 'https://cover.example/private.webp',
      userAgent: privateAgent, secret: 'private-detail', startupMs: 300,
    }));
    expect(gtag.mock.calls[0][2]).toEqual({
      page_location: window.location.origin + '/en/live/',
      page_title: 'Listen Live | Rayan FM', language: 'en', browser_family: 'safari',
    });
    const payload = JSON.stringify(gtag.mock.calls);
    for (const privateValue of ['private@example.com', 'listener-private', 'private-device-model', 'Private song', 'Private artist', 'stream.example', 'cover.example', 'private-detail', '2026-12-15']) {
      expect(payload).not.toContain(privateValue);
    }
  });

  it('sanitizes optional radio fields at the analytics boundary as well as the adapter', () => {
    trackRadioEvent('radio_playback_failure', {
      startup_ms: -1, recovery_ms: Number.POSITIVE_INFINITY, recovery_attempts: 1001,
      retry_delay_ms: 86400001, reason: 'unexpected-private-message', online: 'yes',
      browser_family: 'device-specific-agent', page_location: 'https://private.example/',
      secret: 'never-copy',
    } as unknown as RadioDiagnosticParameters);
    expect(gtag.mock.calls[0][2]).toEqual({
      page_location: window.location.origin + '/en/live/',
      page_title: 'Listen Live | Rayan FM', language: 'en',
    });
    trackRadioPlaybackDiagnostic(diagnostic('playback-started', { startupMs: Number.NaN }));
    expect(gtag.mock.calls[1][2]).not.toHaveProperty('startup_ms');
  });

  it.each([
    ['Mozilla/5.0 SamsungBrowser/28.0 Chrome/125.0', 'samsung'],
    ['Mozilla/5.0 Chrome/143.0 Edg/143.0', 'edge'],
    ['Mozilla/5.0 FxiOS/135.0 Mobile/15 Safari/605.1', 'firefox'],
    ['Mozilla/5.0 CriOS/143.0 Mobile/15 Safari/605.1', 'chrome'],
    ['an unrecognized private device', 'other'],
  ])('reports only the browser family for %s', (agent, family) => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent);
    trackRadioPlaybackDiagnostic(diagnostic('buffering'));
    expect(gtag.mock.calls[0][2].browser_family).toBe(family);
    expect(JSON.stringify(gtag.mock.calls)).not.toContain(agent);
  });

  it('queues through the existing Google tag without a second service or destination', () => {
    vi.stubGlobal('gtag', undefined);
    const existing = { event: 'gtm.js' };
    const layer: unknown[] = [existing];
    vi.stubGlobal('dataLayer', layer);
    trackRadioPlaybackDiagnostic(diagnostic('recovery-succeeded', { attempts: 1, downtimeMs: 1234 }));
    expect(layer).toHaveLength(2);
    expect(layer[0]).toBe(existing);
    expect(Object.prototype.toString.call(layer[1])).toBe('[object Arguments]');
    expect(Array.from(layer[1] as IArguments)).toEqual(['event', 'radio_recovery_success', expect.objectContaining({ recovery_attempts: 1, recovery_ms: 1234 })]);
  });

  it.each(['/careers/host/apply/', '/en/careers/success/'])('does not send or queue playback data on private recruitment route %s', path => {
    window.history.replaceState({}, '', path);
    trackRadioPlaybackDiagnostic(diagnostic('playback-started', { startupMs: 800 }));
    expect(gtag).not.toHaveBeenCalled();
    vi.stubGlobal('gtag', undefined);
    const layer: unknown[] = [];
    vi.stubGlobal('dataLayer', layer);
    trackRadioPlaybackDiagnostic(diagnostic('buffering'));
    expect(layer).toEqual([]);
  });

  it('keeps playback diagnostics harmless when the analytics provider throws', () => {
    gtag.mockImplementationOnce(() => { throw new Error('Analytics unavailable'); });
    expect(() => trackRadioPlaybackDiagnostic(diagnostic('buffering'))).not.toThrow();
  });
});

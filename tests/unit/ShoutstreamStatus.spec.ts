import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import ShoutstreamStatus from '../../src/features/radio/components/ShoutstreamStatus.vue';
import { radioVisualization } from '../../src/features/radio/stores/radioVisualization';
import { IDLE_VISUALIZER_BARS } from '../../src/features/radio/services/shoutstream-player';
import { STATION_DIAL_WAVE } from '../../shared/station-hero.mjs';
import { parseShoutstreamStatus } from '../../src/features/radio/services/shoutstream-status';
import { radioConfig } from '../../src/features/radio/config/radio';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

const response = (value: unknown) => new Response(JSON.stringify(value), {
  status: 200,
  headers: { 'Content-Type': 'application/json' },
});
const providerFixture = {
  status: true,
  nowplaying: 'Rayan FM | مباشر الآن | LIVE NOW',
  coverart: 'https://broadcast.shoutstream.co.uk:2020/covers/test.png',
  servername: 'Rayan FM',
  trackhistory: ['Song 1', 'Song 2'],
  connections: 56,
  bitrate: '128',
  format: 'audio/aacp',
};
const fixture = {
  station: 'Rayan FM', online: true, currentSong: providerFixture.nowplaying,
  coverArt: providerFixture.coverart, trackHistory: providerFixture.trackhistory,
  currentListeners: 56, bitrateKbps: 128, format: 'audio/aacp', sampleRateHz: 44100,
  updatedAt: new Date().toISOString(), stale: false,
  historyUpdatedAt: new Date().toISOString(), historyStale: false,
};

let wrapper: VueWrapper | undefined;

beforeEach(() => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  vi.stubGlobal('fetch', vi.fn(async () => response(fixture)));
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  radioVisualization.value = IDLE_VISUALIZER_BARS;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Shoutstream native status', () => {
  it('parses the verified JSON fields and rejects unsafe or incomplete data', () => {
    expect(parseShoutstreamStatus(providerFixture)).toEqual({
      nowPlaying: providerFixture.nowplaying,
      serverName: providerFixture.servername,
      coverArt: providerFixture.coverart,
      connections: 56,
      bitrate: '128',
      format: 'audio/aacp',
      trackHistory: ['Song 1', 'Song 2'],
    });
    expect(parseShoutstreamStatus({ ...providerFixture, status: false })).toBeNull();
    expect(parseShoutstreamStatus({ ...providerFixture, nowplaying: '' })).toBeNull();
    expect(parseShoutstreamStatus({ ...providerFixture, coverart: 'javascript:alert(1)' })?.coverArt).toBe('');
  });

  it('renders the listener estimate while preserving raw server data', async () => {
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { ar, en } });
    wrapper = mount(ShoutstreamStatus, {
      props: {
        fallbackTitle: 'Fallback title',
        fallbackStation: 'Fallback station',
      },
      global: {
        plugins: [i18n],
      },
    });
    await flushPromises();
    expect(fetch).toHaveBeenCalledWith(
      radioConfig.jsonUrl,
      expect.objectContaining({ credentials: 'omit', cache: 'no-store' }),
    );
    expect(wrapper.get('h2').text()).toBe(fixture.currentSong);
    expect(wrapper.get('.shoutstream-status-stats dd').text()).toBe('56');
    expect(wrapper.emitted('load')?.[0]?.[0]).toEqual(expect.objectContaining({ currentListeners: 56 }));
    expect(wrapper.text()).toContain('128 kbps');
    expect(wrapper.get('.shoutstream-status-stats dd[dir="ltr"]').text()).toBe('audio/aacp');
    expect(wrapper.text()).toContain('44.1 kHz');
    expect(wrapper.get('summary').text()).toBe('Recently played');
    expect(wrapper.findAll('.shoutstream-history li').map(item => item.text())).toEqual(['Song 1', 'Song 2']);

    i18n.global.locale.value = 'ar';
    await flushPromises();
    expect(wrapper.get('.shoutstream-status-stats dd').text()).toBe('٥٦');
  });

  it('shows the shared waveform inside the now-playing card', async () => {
    wrapper = mount(ShoutstreamStatus, {
      global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { ar, en } })] },
    });
    await flushPromises();
    const wave = wrapper.get('.shoutstream-status-wave');
    expect(wave.attributes('aria-hidden')).toBe('true');
    expect(wave.get('path').attributes('d')).toBe(STATION_DIAL_WAVE);
    radioVisualization.value = [{ height: 31, opacity: 1 }];
    await flushPromises();
    expect(wave.get('path').attributes('d')).not.toBe(STATION_DIAL_WAVE);
    radioVisualization.value = IDLE_VISUALIZER_BARS;
    await flushPromises();
    expect(wave.get('path').attributes('d')).toBe(STATION_DIAL_WAVE);
  });

  it('shows a fallback error state when the endpoint fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('unavailable', { status: 503 })));
    wrapper = mount(ShoutstreamStatus, {
      global: {
        plugins: [createI18n({ legacy: false, locale: 'en', messages: { ar, en } })],
      },
    });
    await flushPromises();
    expect(wrapper.get('.shoutstream-status-message').text()).toBe('Station status is temporarily unavailable.');
  });

  it('shows real station status when the metadata route is missing from the deployed backend', async () => {
    const fetcher = vi.fn()
      // A missing cross-origin route has no CORS headers, so the browser rejects fetch.
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(response({
        station: 'Rayan FM', online: true, currentSong: 'Current broadcast',
        currentListeners: 56, activeSource: null, updatedAt: new Date().toISOString(), stale: false,
      }));
    vi.stubGlobal('fetch', fetcher);
    wrapper = mount(ShoutstreamStatus, {
      props: { endpoint: 'https://admin.rayanfm.net/api/radio/metadata' },
      global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { ar, en } })] },
    });
    await flushPromises();
    expect(fetcher).toHaveBeenLastCalledWith('https://admin.rayanfm.net/api/radio/status',
      expect.objectContaining({ credentials: 'omit', cache: 'no-store' }));
    expect(wrapper.get('h2').text()).toBe('Current broadcast');
    expect(wrapper.get('.shoutstream-status-stats dd').text()).toBe('56');
    expect(wrapper.text()).not.toContain(en.radio.statusUnavailable);
    expect(wrapper.text()).not.toContain('kbps');
    expect(wrapper.emitted('load')).toHaveLength(1);
    expect(wrapper.emitted('error')).toBeUndefined();
  });

  it('honors hidden counts and labels stale history without rendering provider markup', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response({ ...fixture, currentListeners: null, stale: true,
      trackHistory: ['<img src=x onerror=alert(1)>'], historyStale: true })));
    wrapper = mount(ShoutstreamStatus, {
      props: { fallbackTitle: 'Live Stream' },
      global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { ar, en } })] },
    });
    await flushPromises();
    expect(wrapper.get('h2').text()).toBe('Live Stream');
    expect(wrapper.text()).not.toContain('Estimated listeners');
    expect(wrapper.text()).toContain('Station data is delayed');
    expect(wrapper.text()).toContain('Recent tracks may be out of date.');
    expect(wrapper.get('.shoutstream-history li').text()).toBe('<img src=x onerror=alert(1)>');
    expect(wrapper.find('.shoutstream-history img').exists()).toBe(false);
  });

  it('aborts hidden requests, ignores late results, and polls without overlap', async () => {
    vi.useFakeTimers();
    try {
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
      const pending: { signal: AbortSignal; resolve: (value: Response) => void }[] = [];
      const fetcher = vi.fn((_url: string, init: RequestInit) => new Promise<Response>(resolve => {
        pending.push({ signal: init.signal!, resolve });
      }));
      vi.stubGlobal('fetch', fetcher);
      wrapper = mount(ShoutstreamStatus, {
        global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { ar, en } })] },
      });
      await vi.advanceTimersByTimeAsync(5000);
      expect(fetcher).toHaveBeenCalledOnce();
      visibility.mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      expect(pending[0].signal.aborted).toBe(true);
      pending[0].resolve(response(fixture));
      await flushPromises();
      expect(wrapper.emitted('load')).toBeUndefined();
      visibility.mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      pending[1].resolve(response(fixture));
      await flushPromises();
      await vi.advanceTimersByTimeAsync(15000);
      expect(fetcher).toHaveBeenCalledTimes(3);
      wrapper.unmount();
      wrapper = undefined;
      expect(pending[2].signal.aborted).toBe(true);
      pending[2].resolve(response(fixture));
      await flushPromises();
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
});

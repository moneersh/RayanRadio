import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import ShoutstreamStatus from '../../src/features/radio/components/ShoutstreamStatus.vue';
import { radioVisualization } from '../../src/features/radio/stores/radioVisualization';
import { IDLE_VISUALIZER_BARS } from '../../src/features/radio/services/shoutstream-player';
import { STATION_DIAL_WAVE } from '../../shared/station-hero.mjs';
import { parseShoutstreamStatus } from '../../src/features/radio/services/shoutstream-status';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

const response = (value: unknown) => new Response(JSON.stringify(value), {
  status: 200,
  headers: { 'Content-Type': 'application/json' },
});
const fixture = {
  status: true,
  nowplaying: 'Rayan FM | مباشر الآن | LIVE NOW',
  coverart: 'https://broadcast.shoutstream.co.uk:2020/covers/test.png',
  servername: 'Rayan FM',
  trackhistory: ['Song 1', 'Song 2'],
  connections: 56,
  bitrate: '128',
  format: 'audio/aacp',
};

let wrapper: VueWrapper | undefined;

beforeEach(() => {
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
    expect(parseShoutstreamStatus(fixture)).toEqual({
      nowPlaying: fixture.nowplaying,
      serverName: fixture.servername,
      coverArt: fixture.coverart,
      connections: 56,
      bitrate: '128',
      format: 'audio/aacp',
      trackHistory: ['Song 1', 'Song 2'],
    });
    expect(parseShoutstreamStatus({ ...fixture, status: false })).toBeNull();
    expect(parseShoutstreamStatus({ ...fixture, nowplaying: '' })).toBeNull();
    expect(parseShoutstreamStatus({ ...fixture, coverart: 'javascript:alert(1)' })?.coverArt).toBe('');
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
      'https://broadcast.shoutstream.co.uk:2020/json/stream/8078',
      expect.objectContaining({ credentials: 'omit', cache: 'no-store' }),
    );
    expect(wrapper.get('h2').text()).toBe(fixture.nowplaying);
    expect(wrapper.get('.shoutstream-status-stats dd').text()).toBe('392');
    expect(wrapper.emitted('load')?.[0]?.[0]).toEqual(expect.objectContaining({ connections: 56 }));
    expect(wrapper.text()).toContain('128 kbps');
    expect(wrapper.get('.shoutstream-status-stats dd[dir="ltr"]').text()).toBe('audio/aacp');

    i18n.global.locale.value = 'ar';
    await flushPromises();
    expect(wrapper.get('.shoutstream-status-stats dd').text()).toBe('٣٩٢');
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
});

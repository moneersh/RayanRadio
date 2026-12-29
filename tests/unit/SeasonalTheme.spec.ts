import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createSSRApp, defineComponent, h } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { seasonalConfig, type SeasonalConfig } from '../../src/features/seasonal/seasonal.config';
import { useSeasonalTheme } from '../../src/features/seasonal/useSeasonalTheme';

const start = Date.parse(seasonalConfig.start);
const end = Date.parse(seasonalConfig.end);
let wrapper: VueWrapper | undefined;

function mountTheme(config: Readonly<SeasonalConfig> = seasonalConfig) {
  let state!: ReturnType<typeof useSeasonalTheme>;
  wrapper = mount(defineComponent({
    setup() {
      state = useSeasonalTheme(config);
      return () => h('span', String(state.isActive.value));
    },
  }));
  return state;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(start);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('scheduled seasonal theme', () => {
  it('uses the same Damascus activation window for every listener', () => {
    expect(new Date(start).toISOString()).toBe('2026-12-28T21:00:00.000Z');
    expect(new Date(end).toISOString()).toBe('2026-12-31T21:00:00.000Z');
    expect(seasonalConfig.timeZone).toBe('Asia/Damascus');
  });

  it('activates an already-open app at the inclusive start boundary', () => {
    vi.setSystemTime(start - 1);
    const state = mountTheme();
    expect(state.isActive.value).toBe(false);
    expect(state.remainingSeconds.value).toBe(0);
    expect(vi.getTimerCount()).toBe(1);

    vi.advanceTimersByTime(1);
    expect(state.isActive.value).toBe(true);
    expect(state.remainingSeconds.value).toBe(3 * 24 * 60 * 60);
  });

  it('expires at midnight Damascus time without a page refresh', () => {
    vi.setSystemTime(end - 1001);
    const state = mountTheme();
    expect(state.isActive.value).toBe(true);
    expect(state.remainingSeconds.value).toBe(2);
    vi.advanceTimersByTime(1);
    expect(state.remainingSeconds.value).toBe(1);
    vi.advanceTimersByTime(999);
    expect(state.isActive.value).toBe(true);
    vi.advanceTimersByTime(1);
    expect(state.isActive.value).toBe(false);
    expect(state.remainingSeconds.value).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([end, end + 24 * 60 * 60 * 1000])('does no timed work when loaded at or after expiry (%s)', now => {
    vi.setSystemTime(now);
    const state = mountTheme();
    expect(state.isActive.value).toBe(false);
    expect(state.remainingSeconds.value).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('pauses countdown ticks in hidden tabs while keeping the expiry deadline', () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    vi.setSystemTime(end - 5000);
    const state = mountTheme();
    expect(state.isActive.value).toBe(true);
    expect(state.isDocumentVisible.value).toBe(false);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(state.remainingSeconds.value).toBe(5);
    vi.advanceTimersByTime(4000);
    expect(state.isActive.value).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resumes the visible countdown from wall-clock time', () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    vi.setSystemTime(end - 10000);
    const state = mountTheme();
    vi.setSystemTime(end - 6000);
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(state.isDocumentVisible.value).toBe(true);
    expect(state.remainingSeconds.value).toBe(6);
    expect(vi.getTimerCount()).toBe(2);
    vi.advanceTimersByTime(1000);
    expect(state.remainingSeconds.value).toBe(5);
    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(vi.getTimerCount()).toBe(1);
  });

  it.each(['visibilitychange', 'focus', 'pageshow'])('resynchronizes after suspended timers on %s', event => {
    vi.setSystemTime(end - 5000);
    const state = mountTheme();
    vi.setSystemTime(end + 60000);
    (event === 'visibilitychange' ? document : window).dispatchEvent(new Event(event));
    expect(state.isActive.value).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('caps distant activation timers without activating early', () => {
    const maxDelay = 2_147_483_647;
    vi.setSystemTime(start - maxDelay - 60000);
    const state = mountTheme();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(maxDelay);
    expect(state.isActive.value).toBe(false);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(60000);
    expect(state.isActive.value).toBe(true);
  });

  it.each([
    { enabled: false },
    { start: 'invalid' },
    { end: 'invalid' },
    { end: seasonalConfig.start },
    { start: seasonalConfig.end, end: seasonalConfig.start },
  ])('does no timed work for disabled or invalid configuration: %o', overrides => {
    const state = mountTheme({ ...seasonalConfig, ...overrides });
    expect(state.isActive.value).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uses only a boundary timer when the countdown is disabled', () => {
    const state = mountTheme({ ...seasonalConfig, countdown: false });
    expect(state.isActive.value).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('removes timers and browser listeners when unmounted', () => {
    const removeDocument = vi.spyOn(document, 'removeEventListener');
    const removeWindow = vi.spyOn(window, 'removeEventListener');
    mountTheme();
    expect(vi.getTimerCount()).toBe(2);
    wrapper!.unmount();
    wrapper = undefined;
    expect(vi.getTimerCount()).toBe(0);
    expect(removeDocument).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    expect(removeWindow).toHaveBeenCalledWith('focus', expect.any(Function));
    expect(removeWindow).toHaveBeenCalledWith('pageshow', expect.any(Function));
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('renders inactive on the server without scheduling browser work', async () => {
    const component = defineComponent({
      setup() {
        const state = useSeasonalTheme();
        return () => h('span', String(state.isActive.value));
      },
    });
    expect(await renderToString(createSSRApp(component))).toBe('<span>false</span>');
    expect(vi.getTimerCount()).toBe(0);
  });
});

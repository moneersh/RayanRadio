import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, nextTick, ref } from 'vue';
import RadioListenerAnalytics from '../src/analytics/RadioListenerAnalytics.vue';
import {
  parseRadioListeners,
  type RadioListenerReport,
  type RadioListenerConnectionStatus,
} from '../src/analytics/radioReport';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const snapshot = (changes: Partial<RadioListenerReport> = {}): RadioListenerReport => ({
  availability: 'available',
  reason: null,
  source: 'mediacp',
  updatedAt: '2026-11-22T12:00:00.000Z',
  stale: false,
  totalListeners: 5,
  countries: [
    { code: 'US', name: 'United States', listeners: 3 },
    { code: 'SY', name: 'Syria', listeners: 1 },
  ],
  platforms: [
    { key: 'web-browser', name: 'Web browser', listeners: 2 },
    { key: 'vlc', name: 'VLC', listeners: 1 },
  ],
  devices: [
    { key: 'android', name: 'Android', listeners: 2 },
    { key: 'windows', name: 'Windows', listeners: 1 },
    { key: 'iphone', name: 'iPhone', listeners: 1 },
  ],
  unknownCountryListeners: 1,
  unknownPlatformListeners: 2,
  unknownDeviceListeners: 1,
  ...changes,
});
const unavailable = (
  availability: 'not_configured' | 'unavailable' = 'not_configured',
): RadioListenerReport => ({
  availability,
  reason: availability === 'not_configured' ? 'api_key_required' : 'provider_unavailable',
  source: 'mediacp',
  updatedAt: null,
  stale: false,
  totalListeners: null,
  countries: [],
  platforms: [],
  devices: [],
  unknownCountryListeners: null,
  unknownPlatformListeners: null,
  unknownDeviceListeners: null,
});

describe('private radio listener reporting', () => {
  let wrapper: VueWrapper | undefined;
  let fetcher: ReturnType<typeof vi.fn>;
  let connectionStatus: RadioListenerConnectionStatus;
  let connectionMutation: ReturnType<typeof vi.fn>;
  let hidden: boolean;
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    vi.setSystemTime(new Date('2026-11-22T12:00:00.000Z'));
    hidden = false;
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() =>
      hidden ? 'hidden' : 'visible',
    );
    fetcher = vi.fn(async () => json(snapshot()));
    connectionStatus = {
      canConnect: false,
      connected: true,
      source: 'mediacp',
      connectedAt: null,
      managedBy: 'environment',
    };
    connectionMutation = vi.fn(async () => json({ ok: true }));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, options: RequestInit = {}) => {
        if (path === '/api/admin/session') return json({ csrfToken: 'fresh-csrf' });
        if (path === '/api/admin/analytics/radio/connection') {
          if (options.method) return connectionMutation(path, options);
          return json(connectionStatus);
        }
        return fetcher(path, options);
      }),
    );
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  async function open() {
    wrapper = mount(RadioListenerAnalytics, { props: { canManageConnection: true } });
    await flushPromises();
    return wrapper;
  }
  async function advance(ms: number) {
    await vi.advanceTimersByTimeAsync(ms);
    await flushPromises();
  }

  it('keeps aggregate listener reporting without requesting or exposing connection controls in read-only mode', async () => {
    wrapper = mount(RadioListenerAnalytics); await flushPromises();
    expect(wrapper.get('[data-listener-total]').text()).toBe('5');
    expect(wrapper.get('[data-breakdown="devices"]').text()).toContain('Android');
    expect(wrapper.find('input').exists()).toBe(false);
    expect(wrapper.find('a[href="https://broadcast.shoutstream.co.uk:2020"]').exists()).toBe(false);
    expect(vi.mocked(fetch).mock.calls.map(([path]) => path)).toEqual(['/api/admin/analytics/radio/listeners']);
  });

  it('directs read-only viewers to the Owner when listener setup is unavailable', async () => {
    fetcher.mockResolvedValueOnce(json(unavailable()));
    wrapper = mount(RadioListenerAnalytics); await flushPromises();
    expect(wrapper.text()).toContain('Ask the site owner');
    expect(wrapper.text()).not.toContain('Connect private listener reporting');
    expect(wrapper.find('a[href="https://broadcast.shoutstream.co.uk:2020"]').exists()).toBe(false);
    expect(vi.mocked(fetch).mock.calls.map(([path]) => path)).toEqual(['/api/admin/analytics/radio/listeners']);
  });

  it('shows setup instructions without inventing listener countries, platforms or zero totals', async () => {
    fetcher.mockResolvedValueOnce(json(unavailable()));
    const view = await open();
    expect(view.text()).toContain('Connect private listener reporting');
    expect(view.get('a[href="https://broadcast.shoutstream.co.uk:2020"]').text()).toBe(
      'Open Shoutstream control panel',
    );
    expect(view.get('[data-listener-total]').text()).toBe('—');
    expect(view.findAll('.country-marker')).toHaveLength(0);
    expect(view.find('[data-breakdown="platforms"]').exists()).toBe(false);
    expect(view.find('input').exists()).toBe(false);
    expect(fetcher.mock.calls[0][0]).toBe('/api/admin/analytics/radio/listeners');
    expect(fetcher.mock.calls[0][1]).toMatchObject({
      credentials: 'same-origin',
      redirect: 'manual',
    });
  });

  it('renders reported country, app and device aggregates with unknowns kept separate', async () => {
    const view = await open();
    expect(view.get('[data-listener-total]').text()).toBe('5');
    expect(view.findAll('.country-marker')).toHaveLength(2);
    expect(view.get('.map-land').findAll('path').length).toBeGreaterThan(100);
    expect(view.get('[data-breakdown="platforms"]').text()).toContain('Web browser');
    expect(view.get('[data-breakdown="platforms"]').text()).toContain('Unknown app or player2');
    expect(view.get('[data-breakdown="devices"]').text()).toContain('Android');
    expect(view.get('[data-breakdown="devices"]').text()).toContain('Unknown device1');
    expect(view.get('.listener-source').text()).toContain('not unique people or website visits');
    expect(view.get('.listener-source').text()).toContain(
      'does not reveal whether someone came from Rayan FM',
    );
    expect(view.find('a[href="https://db-ip.com"]').exists()).toBe(false);
    expect(view.get('.listener-country-card .listener-note').text()).toContain(
      'Country reported by the provider',
    );
  });

  it('attributes local SHOUTcast country estimates and preserves unknown geography', async () => {
    fetcher.mockResolvedValueOnce(
      json(
        snapshot({
          source: 'shoutcast',
          countrySource: 'dbip-lite',
          countryDatabaseDate: '2026-12-01',
        }),
      ),
    );
    const view = await open();
    expect(view.get('a[href="https://db-ip.com"]').text()).toBe('IP Geolocation by DB-IP');
    expect(view.get('.listener-country-card .listener-note').text()).toContain(
      'Approximate country estimated locally',
    );
    expect(view.get('.listener-country-card .listener-note').text()).toContain(
      'Proxies and relays may obscure',
    );
    expect(view.get('.listener-country-card .listener-note').text()).toContain('2026-12-01');
    expect(view.get('.country-table').text()).toContain('Unknown country');
    expect(view.get('.listener-source').text()).toContain('SHOUTcast current connections');
  });

  it('reloads the map immediately after a successful direct connection', async () => {
    connectionStatus = {
      canConnect: true,
      connected: false,
      source: null,
      connectedAt: null,
      managedBy: null,
    };
    fetcher.mockResolvedValueOnce(json(unavailable()));
    connectionMutation.mockImplementation(async () => {
      connectionStatus = {
        canConnect: true,
        connected: true,
        source: 'shoutcast',
        connectedAt: '2026-11-22T12:00:00.000Z',
        managedBy: 'cms',
      };
      return json({ ok: true });
    });
    const view = await open();
    expect(fetcher).toHaveBeenCalledTimes(1);
    fetcher.mockResolvedValueOnce(
      json(
        snapshot({
          source: 'shoutcast',
          countrySource: 'dbip-lite',
          countryDatabaseDate: '2026-12-01',
        }),
      ),
    );
    await view.get('input[type="password"]').setValue('fixture-password');
    await view.get('.radio-connection-form').trigger('submit');
    await flushPromises();
    expect(connectionMutation).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(view.get('[data-listener-total]').text()).toBe('5');
    expect(view.findAll('.country-marker')).toHaveLength(2);
    expect(view.get('a[href="https://db-ip.com"]').text()).toBe('IP Geolocation by DB-IP');
  });

  it('does not misidentify a provider rejection as an expired manager session', async () => {
    fetcher.mockResolvedValueOnce(json({ error: 'invalid_api_key' }, 403));
    const view = await open();
    expect(view.find('a[href="/api/admin/login"]').exists()).toBe(false);
    expect(view.text()).toContain('Listener breakdowns unavailable');
  });

  it('keeps countries without a small-scale map anchor in the sortable country table', async () => {
    fetcher.mockResolvedValueOnce(
      json(
        snapshot({
          countries: [
            { code: 'BQ', name: 'Caribbean Netherlands', listeners: 4 },
            { code: 'US', name: 'United States', listeners: 1 },
          ],
          unknownCountryListeners: 0,
        }),
      ),
    );
    const view = await open();
    expect(view.findAll('.country-marker')).toHaveLength(1);
    expect(view.get('.map-note').text()).toContain('1 country has no map anchor');
    expect(view.get('.country-table').text()).toContain('Caribbean Netherlands');
    await view.get('.country-table-heading select').setValue('name');
    expect(view.findAll('.country-table tbody tr')[0].text()).toContain('Caribbean Netherlands');
  });

  it('supports keyboard country selection and reports an equivalent table', async () => {
    const view = await open();
    const marker = view.get('.country-marker[aria-label^="United States:"]');
    expect(marker.attributes('tabindex')).toBe('0');
    await marker.trigger('keydown', { key: 'Enter' });
    expect(view.get('.map-selection').text()).toContain('United States: 3 connections (60%');
    expect(marker.attributes('aria-pressed')).toBe('true');
    const syria = view
      .findAll('.country-table tbody button')
      .find((button) => button.text().includes('Syria'))!;
    await syria.trigger('click');
    expect(view.get('.map-selection').text()).toContain('Syria: 1 connection');
  });

  it('shows actual zero connections separately from unavailable reporting', async () => {
    fetcher.mockResolvedValueOnce(
      json(
        snapshot({
          totalListeners: 0,
          countries: [],
          platforms: [],
          devices: [],
          unknownCountryListeners: 0,
          unknownPlatformListeners: 0,
          unknownDeviceListeners: 0,
        }),
      ),
    );
    const view = await open();
    expect(view.get('[data-listener-total]').text()).toBe('0');
    expect(view.get('.map-empty').text()).toBe('No listener connections in this snapshot.');
    expect(view.get('.country-table tbody th').text()).toBe('Unknown country');
    expect(view.get('.country-table tbody td').text()).toBe('0');
  });

  it('polls at 60 seconds and pauses while the browser tab is hidden', async () => {
    await open();
    await advance(59999);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await flushPromises();
    await advance(120000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await flushPromises();
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('aborts a deactivated section and ignores its late response', async () => {
    let finish: (value: Response) => void = () => {};
    fetcher.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
    );
    const visible = ref(true);
    const host = defineComponent({
      components: { RadioListenerAnalytics },
      setup: () => ({ visible }),
      template: '<KeepAlive><RadioListenerAnalytics v-if="visible" /></KeepAlive>',
    });
    wrapper = mount(host);
    await nextTick();
    const signal = fetcher.mock.calls[0][1].signal as AbortSignal;
    visible.value = false;
    await nextTick();
    expect(signal.aborted).toBe(true);
    await advance(120000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    finish(json(snapshot()));
    await flushPromises();
    visible.value = true;
    await nextTick();
    await flushPromises();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('labels retained snapshots as stale and hides figures after two minutes', async () => {
    fetcher.mockResolvedValueOnce(
      json(
        snapshot({
          stale: true,
          reason: 'provider_timeout',
          updatedAt: '2026-11-22T11:59:30.000Z',
        }),
      ),
    );
    const view = await open();
    expect(view.get('.listener-stale').text()).toContain('not a current live reading');
    expect(view.get('[data-listener-total]').text()).toBe('5');
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(120000);
    hidden = false;
    fetcher.mockResolvedValueOnce(json(unavailable('unavailable')));
    document.dispatchEvent(new Event('visibilitychange'));
    await flushPromises();
    expect(view.get('[data-listener-total]').text()).toBe('—');
    expect(view.findAll('.country-marker')).toHaveLength(0);
  });

  it('clears private aggregates and stops polling when authentication expires', async () => {
    const view = await open();
    fetcher.mockResolvedValueOnce(json({ error: 'sign_in_required' }, 401));
    await view.get('.listener-heading button').trigger('click');
    await flushPromises();
    expect(view.get('a[href="/api/admin/login"]').text()).toBe('Continue with Google');
    expect(view.get('[data-listener-total]').text()).toBe('—');
    expect(view.findAll('.country-marker')).toHaveLength(0);
    await advance(180000);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('rejects partial aggregates and treats failures as unavailable instead of zero', async () => {
    fetcher.mockResolvedValueOnce(json(snapshot({ unknownCountryListeners: 0 })));
    const view = await open();
    expect(view.text()).toContain('Listener breakdowns unavailable');
    expect(view.get('[data-listener-total]').text()).toBe('—');
    expect(view.findAll('.country-marker')).toHaveLength(0);
  });
});

describe('listener aggregate validation', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-22T12:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  it('accepts real zero and unknown counts and strips unapproved record details', () => {
    const input = snapshot();
    input.countries[0] = {
      ...input.countries[0],
      hostname: 'discard.invalid',
    } as (typeof input.countries)[number];
    const parsed = parseRadioListeners(input);
    expect(parsed.countries[0]).not.toHaveProperty('hostname');
    expect(parsed.unknownPlatformListeners).toBe(2);
  });
  it('requires valid DB-IP provenance for available direct snapshots', () => {
    expect(
      parseRadioListeners(
        snapshot({
          source: 'shoutcast',
          countrySource: 'dbip-lite',
          countryDatabaseDate: '2026-12-01',
        }),
      ).countryDatabaseDate,
    ).toBe('2026-12-01');
    expect(() =>
      parseRadioListeners(
        snapshot({
          source: 'shoutcast',
          countrySource: 'dbip-lite',
          countryDatabaseDate: '2026-02-30',
        }),
      ),
    ).toThrow();
    expect(
      parseRadioListeners({
        ...snapshot(),
        countrySource: 'dbip-lite',
        countryDatabaseDate: '2026-12-01',
      }),
    ).not.toHaveProperty('countrySource');
  });
  it.each([
    { totalListeners: -1 },
    { totalListeners: null },
    { source: 'shoutcast' },
    { reason: '<script>unsafe</script>' },
    { countries: [{ code: 'US', name: 'United States', listeners: 1.5 }] },
    {
      countries: [
        { code: 'US', name: 'United States', listeners: 2 },
        { code: 'US', name: 'United States', listeners: 2 },
      ],
    },
  ])('rejects invalid aggregate data %#', (changes) => {
    expect(() => parseRadioListeners({ ...snapshot(), ...changes })).toThrow();
  });
  it('never accepts measurements attached to a setup state', () => {
    expect(() => parseRadioListeners({ ...unavailable(), totalListeners: 0 })).toThrow();
  });
});

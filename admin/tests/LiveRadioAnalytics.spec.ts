import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, nextTick, ref } from 'vue';
import LiveRadioAnalytics from '../src/analytics/LiveRadioAnalytics.vue';
import type { RadioAnalyticsReport } from '../src/analytics/radioReport';

vi.mock('../src/analytics/RadioListenerAnalytics.vue', () => ({ default: { name: 'RadioListenerAnalytics', props: ['canManageConnection'], template: '<section>Private listener breakdown</section>' } }));
vi.mock('../src/analytics/RadioListenerVisibility.vue', () => ({ default: { name: 'RadioListenerVisibility', template: '<section>Website listener count visibility</section>' } }));
vi.mock('../src/analytics/RadioBroadcastSchedule.vue', () => ({ default: { name: 'RadioBroadcastSchedule', template: '<section>Broadcast schedule</section>' } }));
vi.mock('../src/analytics/RadioTransferMonitor.vue', () => ({ default: { name: 'RadioTransferMonitor', template: '<section>Transfer monitor</section>' } }));
vi.mock('../src/analytics/RadioListenerHistory.vue', () => ({ default: { name: 'RadioListenerHistory', template: '<section>Listener history</section>' } }));

const json = (value: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const ownerSession = { email: 'rayanfm90.2@gmail.com', csrfToken: 'test-csrf', cmsAccess: true };
const broadcasterSession = { email: 'host@example.test', csrfToken: 'test-csrf', cmsAccess: false, newsroomRole: 'broadcaster', newsroomPermissions: ['newsroom.access', 'newsroom.analytics.radio.read'] };
const snapshot = (changes: Partial<RadioAnalyticsReport> = {}): RadioAnalyticsReport => ({
  station: 'Rayan FM', online: true, directoryListed: true,
  currentListeners: 12, uniqueListeners: 9, peakListeners: 24, maxListeners: 100,
  currentSong: 'Rayan FM — Live broadcast', reportedStation: 'Rayan FM 90.2',
  bitrateKbps: 128, uptimeSeconds: 90120,
  updatedAt: '2026-11-22T12:00:00.000Z', stale: false,
  ...changes,
});

function deferred() {
  let resolve: (response: Response) => void = () => {};
  const promise = new Promise<Response>(done => { resolve = done; });
  return { promise, resolve };
}

describe('live radio analytics', () => {
  let wrapper: VueWrapper | undefined;
  let fetcher: ReturnType<typeof vi.fn>;
  let hidden: boolean;
  const metric = (key: string) => wrapper!.get(`[data-metric="${key}"] > p`).text();
  const detail = (key: string) => wrapper!.get(`[data-metric="${key}"] dd`).text();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-11-22T12:00:00.000Z'));
    hidden = false;
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => hidden ? 'hidden' : 'visible');
    fetcher = vi.fn(async () => json(snapshot()));
    vi.stubGlobal('fetch', fetcher);
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function open() { wrapper = mount(LiveRadioAnalytics, { props: { session: ownerSession } }); await flushPromises(); return wrapper; }
  async function advance(milliseconds: number) { await vi.advanceTimersByTimeAsync(milliseconds); await flushPromises(); }
  async function visibility(value: boolean) { hidden = value; document.dispatchEvent(new Event('visibilitychange')); await flushPromises(); }

  it('keeps website visibility controls alongside private metrics and forwards session loss', async () => {
    const view = await open();
    const control = view.getComponent({ name: 'RadioListenerVisibility' });
    expect(control.text()).toContain('Website listener count visibility');
    expect(metric('currentListeners')).toBe('12');
    control.vm.$emit('auth-required');
    expect(view.emitted('auth-required')).toHaveLength(1);
  });

  it.each([null, broadcasterSession])('keeps reports and history without website or connection controls for a read-only session %#', async session => {
    wrapper = mount(LiveRadioAnalytics, { props: { session } }); await flushPromises();
    expect(metric('currentListeners')).toBe('12');
    expect(metric('peakListeners')).toBe('24');
    expect(wrapper.findComponent({ name: 'RadioListenerHistory' }).exists()).toBe(true);
    expect(wrapper.findComponent({ name: 'RadioListenerAnalytics' }).props('canManageConnection')).toBe(false);
    for (const name of ['RadioListenerVisibility', 'RadioBroadcastConfiguration', 'RadioTransferMonitor', 'RadioBroadcastSchedule']) expect(wrapper.findComponent({ name }).exists()).toBe(false);
    expect(wrapper.text()).not.toContain('Website listener count');
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual(['/api/admin/analytics/radio']);
  });

  it('keeps the broadcast schedule alongside live metrics and forwards schedule session loss', async () => {
    const view = await open();
    const schedule = view.getComponent({ name: 'RadioBroadcastSchedule' });
    expect(schedule.text()).toContain('Broadcast schedule');
    expect(metric('currentListeners')).toBe('12');
    expect(fetcher).toHaveBeenCalledTimes(1);
    schedule.vm.$emit('auth-required');
    expect(view.emitted('auth-required')).toHaveLength(1);
  });

  it('keeps transfer monitoring alongside live metrics and forwards monitor session loss', async () => {
    const view = await open();
    const monitor = view.getComponent({ name: 'RadioTransferMonitor' });
    expect(monitor.text()).toContain('Transfer monitor');
    expect(metric('currentListeners')).toBe('12');
    expect(fetcher).toHaveBeenCalledTimes(1);
    monitor.vm.$emit('auth-required');
    expect(view.emitted('auth-required')).toHaveLength(1);
  });

  it('keeps listener history alongside actual live counts and forwards history session loss', async () => {
    const view = await open();
    const history = view.getComponent({ name: 'RadioListenerHistory' });
    expect(history.text()).toContain('Listener history');
    expect(metric('currentListeners')).toBe('12');
    expect(metric('peakListeners')).toBe('24');
    history.vm.$emit('auth-required');
    expect(view.emitted('auth-required')).toHaveLength(1);
  });

  it('starts with unavailable figures and renders only the protected stream snapshot', async () => {
    const pending = deferred();
    fetcher.mockReturnValueOnce(pending.promise);
    wrapper = mount(LiveRadioAnalytics);
    await nextTick();
    expect(wrapper.element.tagName).toBe('MAIN');
    expect(wrapper.get('h1').text()).toBe('Live radio analytics');
    expect(wrapper.findAll('.lr-metric > p').map(item => item.text())).toEqual(Array(4).fill('—'));
    expect(wrapper.get('[data-metric="status"]').text()).toContain('Unavailable');
    expect(detail('station')).toBe('—');
    expect(wrapper.get('.lr-refresh').attributes('disabled')).toBeDefined();
    expect(fetcher.mock.calls[0][0]).toBe('/api/admin/analytics/radio');
    expect(fetcher.mock.calls[0][1]).toMatchObject({ credentials: 'same-origin', redirect: 'manual' });
    pending.resolve(json(snapshot()));
    await flushPromises();
    expect(metric('currentListeners')).toBe('12');
    expect(metric('peakListeners')).toBe('24');
    expect(metric('uniqueListeners')).toBe('9');
    expect(metric('maxListeners')).toBe('100');
    expect(detail('bitrateKbps')).toBe('128 kbps');
    expect(detail('uptimeSeconds')).toBe('1d 1h 2m');
    expect(detail('directoryListed')).toBe('Listed');
    expect(detail('station')).toBe('Rayan FM');
    expect(wrapper.get('.lr-track').text()).toContain('Live broadcast');
    expect(wrapper.get('.lr-updated time').attributes('datetime')).toBe(snapshot().updatedAt);
    expect(wrapper.get('.lr-source').text()).toContain('separate from website visits');
  });

  it('keeps null measurements unavailable and waits for an empty current title', async () => {
    fetcher.mockResolvedValueOnce(json(snapshot({ currentListeners: null, uniqueListeners: null, peakListeners: null, maxListeners: null, bitrateKbps: null, uptimeSeconds: null, directoryListed: null, currentSong: '', reportedStation: null })));
    const view = await open();
    expect(view.findAll('.lr-metric > p').map(item => item.text())).toEqual(Array(4).fill('—'));
    expect(detail('bitrateKbps')).toBe('—');
    expect(detail('uptimeSeconds')).toBe('—');
    expect(detail('directoryListed')).toBe('—');
    expect(detail('reportedStation')).toBe('—');
    expect(view.get('.lr-track').text()).toBe('Waiting for a track title');
    expect(view.find('.lr-metadata-notice').exists()).toBe(false);
  });

  it('shows genuine zero values and an offline state without inventing other measurements', async () => {
    fetcher.mockResolvedValueOnce(json(snapshot({ online: false, currentListeners: 0, uniqueListeners: 0, peakListeners: 0, maxListeners: 0, bitrateKbps: 0, uptimeSeconds: 0, directoryListed: false })));
    const view = await open();
    expect(view.findAll('.lr-metric > p').map(item => item.text())).toEqual(Array(4).fill('0'));
    expect(view.get('[data-metric="status"]').text()).toContain('Offline');
    expect(detail('bitrateKbps')).toBe('0 kbps');
    expect(detail('uptimeSeconds')).toBe('0s');
    expect(detail('directoryListed')).toBe('Not listed');
  });

  it('polls every 30 seconds and provides a separate 30-second manual refresh cooldown', async () => {
    const view = await open();
    await advance(29999);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(view.get('.lr-refresh').attributes('disabled')).toBeUndefined();
    await view.get('.lr-refresh').trigger('click');
    await flushPromises();
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls[2][0]).toBe('/api/admin/analytics/radio');
    expect(view.get('.lr-refresh-note').text()).toContain('30s');
    expect(view.get('.lr-refresh').attributes('disabled')).toBeDefined();
    await view.get('.lr-refresh').trigger('click');
    expect(fetcher).toHaveBeenCalledTimes(3);
    await advance(30000);
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(view.get('.lr-refresh').attributes('disabled')).toBeUndefined();
  });

  it('stops polling in hidden tabs and resumes once when visible without overlapping requests', async () => {
    await open();
    await visibility(true);
    await advance(90000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const pending = deferred();
    fetcher.mockReturnValueOnce(pending.promise);
    await visibility(false);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await advance(60000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    pending.resolve(json(snapshot({ currentListeners: 18 })));
    await flushPromises();
    await advance(0);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('does not request statistics while initially hidden and aborts work when hidden', async () => {
    hidden = true;
    wrapper = mount(LiveRadioAnalytics);
    await flushPromises();
    expect(fetcher).not.toHaveBeenCalled();
    const pending = deferred();
    fetcher.mockReturnValueOnce(pending.promise);
    await visibility(false);
    const signal = fetcher.mock.calls[0][1].signal as AbortSignal;
    await visibility(true);
    expect(signal.aborted).toBe(true);
    pending.resolve(json(snapshot({ currentListeners: 999 })));
    await flushPromises();
    expect(metric('currentListeners')).toBe('—');
    expect(wrapper.emitted('loaded')).toBeUndefined();
  });

  it('marks an aged snapshot as last known immediately when returning from a hidden tab', async () => {
    const view = await open();
    await visibility(true);
    await advance(120000);
    const pending = deferred();
    fetcher.mockReturnValueOnce(pending.promise);
    await visibility(false);
    expect(view.get('[data-metric="status"]').text()).toContain('Last known: Online');
    expect(view.find('.lr-online').exists()).toBe(false);
    expect(view.get('.lr-stale time').attributes('datetime')).toBe(snapshot().updatedAt);
    expect(metric('currentListeners')).toBe('12');
    pending.resolve(json(snapshot({ updatedAt: new Date().toISOString(), currentListeners: 16 })));
    await flushPromises();
    expect(view.find('.lr-stale').exists()).toBe(false);
    expect(view.get('[data-metric="status"]').text()).not.toContain('Last known');
    expect(metric('currentListeners')).toBe('16');
  });

  it('stops in a deactivated KeepAlive section and ignores its late response after reactivation', async () => {
    const first = deferred();
    fetcher.mockReturnValueOnce(first.promise);
    const visible = ref(true);
    const host = defineComponent({ components: { LiveRadioAnalytics }, setup: () => ({ visible }), template: '<KeepAlive><LiveRadioAnalytics v-if="visible" /></KeepAlive>' });
    wrapper = mount(host);
    const firstSignal = fetcher.mock.calls[0][1].signal as AbortSignal;
    visible.value = false;
    await nextTick();
    expect(firstSignal.aborted).toBe(true);
    await advance(90000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    fetcher.mockResolvedValueOnce(json(snapshot({ currentListeners: 42 })));
    visible.value = true;
    await nextTick();
    await flushPromises();
    expect(fetcher).toHaveBeenCalledTimes(2);
    first.resolve(json(snapshot({ currentListeners: 999 })));
    await flushPromises();
    expect(metric('currentListeners')).toBe('42');
    expect(wrapper.findComponent(LiveRadioAnalytics).emitted('loaded')).toHaveLength(1);
    expect(wrapper.find('.lr-error').exists()).toBe(false);
  });

  it('retains the original snapshot and timestamp after a failed update, then recovers on polling', async () => {
    const view = await open();
    fetcher.mockResolvedValueOnce(json({ error: 'radio_unavailable' }, 502));
    await view.get('.lr-refresh').trigger('click');
    await flushPromises();
    expect(metric('currentListeners')).toBe('12');
    expect(view.get('.lr-error').text()).toContain('statistics are unavailable');
    expect(view.get('.lr-stale').text()).toContain('not a current live reading');
    expect(view.get('.lr-stale time').attributes('datetime')).toBe(snapshot().updatedAt);
    expect(view.get('[data-metric="status"]').text()).toContain('Last known: Online');
    fetcher.mockResolvedValueOnce(json(snapshot({ currentListeners: 20, updatedAt: '2026-11-22T12:00:30.000Z' })));
    await advance(30000);
    expect(metric('currentListeners')).toBe('20');
    expect(view.find('.lr-error').exists()).toBe(false);
    expect(view.find('.lr-stale').exists()).toBe(false);
    expect(view.get('.lr-updated time').attributes('datetime')).toBe('2026-11-22T12:00:30.000Z');
  });

  it('labels a server fallback snapshot as stale using its actual successful update time', async () => {
    fetcher.mockResolvedValueOnce(json(snapshot({ stale: true, updatedAt: '2026-11-22T11:59:00.000Z' })));
    const view = await open();
    expect(view.get('.lr-stale time').attributes('datetime')).toBe('2026-11-22T11:59:00.000Z');
    expect(view.get('.lr-updated').text()).toContain('Last successful update');
    expect(view.get('[data-metric="status"]').text()).toContain('Last known: Online');
    expect(view.find('.lr-online').exists()).toBe(false);
    expect(metric('currentListeners')).toBe('12');
  });

  it('shows Rayan FM as the station while keeping different broadcast metadata in collapsed diagnostics', async () => {
    fetcher.mockResolvedValueOnce(json(snapshot({ reportedStation: 'Dynamic Resonance Radio - Classic Rock' })));
    const view = await open();
    expect(detail('station')).toBe('Rayan FM');
    expect(view.get('[data-metric="station"] dt').text()).toBe('Station');
    expect(view.find('.lr-mismatch').exists()).toBe(false);
    expect(view.get('.lr-description').text()).toContain('Rayan FM');
    expect(view.get('h1').text()).toBe('Live radio analytics');
    const diagnostics = view.get('details.lr-diagnostics');
    expect((diagnostics.element as HTMLDetailsElement).open).toBe(false);
    expect(diagnostics.get('summary').text()).toBe('Provider metadata diagnostics');
    await diagnostics.get('summary').trigger('click');
    expect((diagnostics.element as HTMLDetailsElement).open).toBe(true);
    expect(detail('reportedStation')).toBe('Dynamic Resonance Radio - Classic Rock');
    expect(diagnostics.get('[data-metric="reportedStation"]').text()).toContain('Dynamic Resonance Radio - Classic Rock');
    expect(diagnostics.get('.lr-metadata-notice').text()).toContain('provider name is set to Rayan FM');
    expect(diagnostics.get('.lr-metadata-notice').text()).toContain('metadata update is pending');
    expect(metric('currentListeners')).toBe('12');
  });

  it('offers approved Google sign-in and stops automatic retries after authentication expires', async () => {
    fetcher.mockResolvedValueOnce(json({ error: 'sign_in_required' }, 401));
    const view = await open();
    expect(view.get('a[href="/api/admin/login"]').text()).toBe('Continue with Google');
    expect(view.emitted('auth-required')).toHaveLength(1);
    expect(view.findAll('.lr-metric > p').every(item => item.text() === '—')).toBe(true);
    await advance(90000);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('honors a bounded Retry-After without replacing unavailable data with zeros', async () => {
    fetcher.mockResolvedValueOnce(json({ error: 'radio_unavailable' }, 429, { 'Retry-After': '60' }));
    const view = await open();
    expect(view.get('.lr-refresh-note').text()).toContain('60s');
    expect(metric('currentListeners')).toBe('—');
    await advance(59999);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('rejects unreasonable future snapshot times rather than calling the figures current', async () => {
    fetcher.mockResolvedValueOnce(json(snapshot({ updatedAt: '2026-11-22T12:10:00.000Z' })));
    const view = await open();
    expect(view.get('.lr-error').text()).toContain('statistics are unavailable');
    expect(view.get('[data-metric="status"]').text()).toContain('Unavailable');
    expect(metric('currentListeners')).toBe('—');
    expect(view.emitted('loaded')).toBeUndefined();
  });

  it('rejects malformed snapshots and cleans up pending requests and timers on unmount', async () => {
    fetcher.mockResolvedValueOnce(json({ ...snapshot(), online: 'yes' }));
    const view = await open();
    expect(view.get('.lr-error').text()).toContain('statistics are unavailable');
    expect(metric('currentListeners')).toBe('—');
    const pending = deferred();
    fetcher.mockReturnValueOnce(pending.promise);
    await advance(30000);
    const signal = fetcher.mock.calls[1][1].signal as AbortSignal;
    view.unmount();
    wrapper = undefined;
    expect(signal.aborted).toBe(true);
    pending.resolve(json(snapshot()));
    await advance(90000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(view.emitted('loaded')).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});

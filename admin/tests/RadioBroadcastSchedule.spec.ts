import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, nextTick, ref } from 'vue';
import RadioBroadcastSchedule from '../src/analytics/RadioBroadcastSchedule.vue';
import { parseRadioSchedule, scheduleEventTimes, stationScheduleDate, type RadioScheduleEvent } from '../src/analytics/radioScheduleReport';

const at = '2026-12-03T22:30:00.000Z';
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const event = (changes: Partial<RadioScheduleEvent> = {}): RadioScheduleEvent => ({ id: 'first', title: 'BACKUP — Morning program', startsAt: '2026-12-04T21:00:00.000Z', endsAt: '2026-12-04T23:00:00.000Z', type: 'playlist', ...changes });
const report = (date = '2026-12-04', events: RadioScheduleEvent[] = []) => ({ source: 'mediacp', timeZone: 'Asia/Damascus', date, updatedAt: at, stale: false, events });
function deferred() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>(done => { resolve = done; });
  return { promise, resolve };
}

describe('MediaCP broadcast schedule', () => {
  let wrapper: VueWrapper | undefined;
  let fetcher: ReturnType<typeof vi.fn>;
  let reply: ReturnType<typeof vi.fn>;
  let hidden: boolean;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(at));
    hidden = false;
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => hidden ? 'hidden' : 'visible');
    reply = vi.fn(async (date: string) => json(report(date)));
    fetcher = vi.fn(async (path: string, options: RequestInit) => reply(new URL(path, 'https://admin.rayanfm.net').searchParams.get('date'), options));
    vi.stubGlobal('fetch', fetcher);
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  async function open() { wrapper = mount(RadioBroadcastSchedule); await flushPromises(); return wrapper; }
  async function select(date: string) { await wrapper!.get('input[type="date"]').setValue(date); await flushPromises(); }
  function button(label: string) { return wrapper!.findAll('button').find(item => item.text() === label)!; }
  async function advance(ms: number) { await vi.advanceTimersByTimeAsync(ms); await flushPromises(); }

  it('defaults to the current As-Suwayda date rather than the UTC date and shows a valid empty day', async () => {
    const view = await open();
    expect(stationScheduleDate()).toBe('2026-12-04');
    expect((view.get('input').element as HTMLInputElement).value).toBe('2026-12-04');
    expect(view.get('input').attributes('min')).toBe('2026-11-03');
    expect(view.get('input').attributes('max')).toBe('2026-12-10');
    expect(view.text()).toContain('No scheduled events for 2026-12-04 in As-Suwayda time.');
    expect(view.find('table').exists()).toBe(false);
    expect(view.text()).toContain('Upcoming dates are limited to the next seven days by MediaCP.');
    expect(fetcher.mock.calls[0]).toEqual(['/api/admin/analytics/radio/schedule?date=2026-12-04', expect.objectContaining({ method: 'GET', credentials: 'same-origin', redirect: 'manual' })]);
    expect(view.get('a[target="_blank"]').attributes()).toMatchObject({ href: 'https://broadcast.shoutstream.co.uk:2020/controller/Event/332', rel: 'noopener noreferrer' });
    expect(view.find('iframe').exists()).toBe(false);
  });

  it('navigates within the provider date bounds and returns to As-Suwayda Today', async () => {
    await open();
    await select('2026-11-03');
    expect(button('Previous day').attributes('disabled')).toBeDefined();
    await select('2026-12-10');
    expect(button('Next day').attributes('disabled')).toBeDefined();
    const calls = fetcher.mock.calls.length;
    await select('2026-12-11');
    expect(fetcher).toHaveBeenCalledTimes(calls);
    expect((wrapper!.get('input').element as HTMLInputElement).value).toBe('2026-12-10');
    await select('');
    expect(fetcher).toHaveBeenCalledTimes(calls);
    expect((wrapper!.get('input').element as HTMLInputElement).value).toBe('2026-12-10');
    await button('Today').trigger('click');
    await flushPromises();
    expect((wrapper!.get('input').element as HTMLInputElement).value).toBe('2026-12-04');
    expect(button('Today').attributes('disabled')).toBeDefined();
  });

  it('orders entries in As-Suwayda time and clips cross-midnight intervals to the selected day', async () => {
    await open();
    reply.mockResolvedValueOnce(json(report('2026-12-05', [
      event({ id: 'last', title: 'BACKUP — Night', startsAt: '2026-12-05T19:00:00.000Z', endsAt: '2026-12-05T22:00:00.000Z', type: 'dj' }),
      event({ id: 'continued', startsAt: '2026-12-04T20:00:00.000Z' }),
    ])));
    await select('2026-12-05');
    const rows = wrapper!.findAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[0].get('.schedule-time').text()).toContain('00:00 – 02:00');
    expect(rows[0].text()).toContain('Continued from previous day');
    expect(rows[1].get('.schedule-time').text()).toContain('22:00 – 24:00');
    expect(rows[1].text()).toContain('Continues next day');
    expect(rows[1].text()).toContain('DJ');
    expect(wrapper!.text()).toContain('Entries marked BACKUP are placeholders until matching audio is assigned.');
    expect(wrapper!.text()).toContain('Scheduled entries do not confirm what is currently on air.');
    expect(scheduleEventTimes(event({ endsAt: '2026-12-05T21:00:00.000Z' }), '2026-12-05')).toMatchObject({ end: '24:00', nextDay: false });
  });

  it('renders provider titles as plain text', async () => {
    await open();
    reply.mockResolvedValueOnce(json(report('2026-12-05', [event({ title: '<script>unsafe()</script> BACKUP' })])));
    await select('2026-12-05');
    expect(wrapper!.get('.schedule-title').text()).toBe('<script>unsafe()</script> BACKUP');
    expect(wrapper!.find('script').exists()).toBe(false);
  });

  it('clears old-date entries immediately and never presents an unavailable day as empty', async () => {
    reply.mockResolvedValueOnce(json(report('2026-12-04', [event({ title: 'Previous day program', startsAt: '2026-12-03T21:00:00.000Z', endsAt: '2026-12-03T23:00:00.000Z' })])));
    const view = await open();
    expect(view.text()).toContain('Previous day program');
    const pending = deferred();
    reply.mockReturnValueOnce(pending.promise);
    await select('2026-12-05');
    expect(view.text()).not.toContain('Previous day program');
    pending.resolve(json({ error: 'radio_schedule_unavailable' }, 502));
    await flushPromises();
    expect(view.get('[role="alert"]').text()).toContain('could not be refreshed');
    expect(view.find('.schedule-empty').exists()).toBe(false);
    expect(view.find('table').exists()).toBe(false);
  });

  it('retains same-date entries with an explicit stale notice after a failed refresh', async () => {
    reply.mockResolvedValueOnce(json(report('2026-12-04', [event({ title: 'Saved program', startsAt: '2026-12-03T21:00:00.000Z', endsAt: '2026-12-03T23:00:00.000Z' })])));
    const view = await open();
    reply.mockResolvedValueOnce(json({ error: 'radio_schedule_unavailable' }, 502));
    await button('Refresh schedule').trigger('click');
    await flushPromises();
    expect(view.text()).toContain('Saved program');
    expect(view.get('.schedule-stale').text()).toContain('last successful schedule for this date');
    expect(view.find('.schedule-updated').exists()).toBe(false);
    expect(button('Refresh schedule').attributes('disabled')).toBeDefined();
    await advance(15000);
    expect(button('Refresh schedule').attributes('disabled')).toBeUndefined();
  });

  it('aborts old-date requests and ignores their late response', async () => {
    const first = deferred();
    reply.mockReturnValueOnce(first.promise);
    wrapper = mount(RadioBroadcastSchedule);
    await nextTick();
    const signal = fetcher.mock.calls[0][1].signal as AbortSignal;
    reply.mockResolvedValueOnce(json(report('2026-12-05', [event()])));
    await select('2026-12-05');
    expect(signal.aborted).toBe(true);
    first.resolve(json(report('2026-12-04')));
    await flushPromises();
    expect(wrapper.get('.schedule-title').text()).toBe('BACKUP — Morning program');
    expect(wrapper.get('h3').text()).toContain('Dec 5');
  });

  it('polls only while visible and cleans up requests and timers on unmount', async () => {
    const view = await open();
    await advance(60000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(120000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const pending = deferred();
    reply.mockReturnValueOnce(pending.promise);
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await flushPromises();
    expect(fetcher).toHaveBeenCalledTimes(3);
    const signal = fetcher.mock.calls[2][1].signal as AbortSignal;
    view.unmount();
    wrapper = undefined;
    expect(signal.aborted).toBe(true);
    pending.resolve(json(report()));
    await flushPromises();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('suspends a deactivated KeepAlive view and ignores its late result after reactivation', async () => {
    const show = ref(true);
    const pending = deferred();
    reply.mockReturnValueOnce(pending.promise);
    const host = defineComponent({ components: { RadioBroadcastSchedule }, setup: () => ({ show }), template: '<KeepAlive><RadioBroadcastSchedule v-if="show" /></KeepAlive>' });
    wrapper = mount(host);
    await nextTick();
    const signal = fetcher.mock.calls[0][1].signal as AbortSignal;
    show.value = false;
    await nextTick();
    expect(signal.aborted).toBe(true);
    await advance(120000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    show.value = true;
    await nextTick();
    await flushPromises();
    expect(fetcher).toHaveBeenCalledTimes(2);
    pending.resolve(json(report('2026-12-04', [event({ title: 'Late stale program', startsAt: '2026-12-03T21:00:00.000Z', endsAt: '2026-12-03T23:00:00.000Z' })])));
    await flushPromises();
    expect(wrapper.text()).not.toContain('Late stale program');
  });

  it.each([401, 403])('requests manager sign-in and stops schedule polling after session rejection (%s)', async status => {
    reply.mockResolvedValueOnce(json({ error: status === 401 ? 'sign_in_required' : 'access_denied' }, status));
    const view = await open();
    expect(view.emitted('auth-required')).toHaveLength(1);
    expect(view.get('a[href="/api/admin/login"]').text()).toBe('Continue with Google');
    await advance(180000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(view.find('.schedule-empty').exists()).toBe(false);
  });

  it.each([
    { ...report(), date: '2026-12-05' },
    { ...report(), timeZone: 'UTC' },
    { ...report(), events: 'bad' },
    { ...report(), updatedAt: 'invalid' },
    report('2026-12-04', [event({ startsAt: 'invalid' })]),
  ])('rejects malformed or wrong-day schedule responses (%#)', value => {
    expect(() => parseRadioSchedule(value, '2026-12-04')).toThrow();
  });
});

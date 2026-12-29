import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, nextTick, ref } from 'vue';
import RadioTransferMonitor from '../src/analytics/RadioTransferMonitor.vue';
import { parseRadioTransferReport, TRANSFER_STATUSES, transferDirection, type RadioTransferCounts, type RadioTransferItem, type RadioTransferReport, type RadioTransferSnapshot } from '../src/analytics/radioTransferReport';

const at = '2026-12-04T10:00:00.000Z';
const item = (changes: Partial<RadioTransferItem> = {}): RadioTransferItem => ({
  id: 'a'.repeat(16), path: 'Recorded_Programs/Morning show.mp3', from: null, type: 'copy', side: 'ftp', sourceSide: 'drive', status: 'queued', bytes: 12345, reason: null, ...changes,
});
const counts = (items: RadioTransferItem[]): RadioTransferCounts => ({ total: items.length, ...Object.fromEntries(TRANSFER_STATUSES.map(status => [status, items.filter(row => row.status === status).length])) } as RadioTransferCounts);
const snapshot = (changes: Partial<RadioTransferSnapshot> = {}): RadioTransferSnapshot => ({
  version: 1, serviceId: 332, runId: '47270000000', attempt: 1, sequence: 1, mode: 'apply', status: 'running', phase: 'copy', startedAt: at, updatedAt: at, finishedAt: null,
  scanAt: at, receivedAt: at, url: 'https://github.com/moneersh/RayanRadio/actions/runs/47270000000', checkpointRevision: 11,
  items: [item()], counts: counts([item()]), truncated: false, error: null, storage: { usedBytes: 12345, warning: false }, ...changes,
});
const dto = (latest: RadioTransferSnapshot | null = snapshot(), changes: Partial<RadioTransferReport> = {}): RadioTransferReport => ({
  source: 'broadcast-sync', serviceId: 332, fetchedAt: at, schedule: { minutes: [7, 22, 37, 52], timeZone: 'UTC', requestedIntervalMinutes: 15 }, staleAfterSeconds: 120,
  latest, selected: null, runs: latest ? [latest] : [], ...changes,
});
const json = (value: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...headers } });
function deferred() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>(done => { resolve = done; });
  return { promise, resolve };
}

describe('transfer report display boundary', () => {
  const parse = (value: unknown) => parseRadioTransferReport(value, Date.parse(at));

  it('preserves unknown reporting separately from a genuine zero-operation scan', () => {
    expect(parse(dto(null))).toMatchObject({ latest: null, selected: null, runs: [] });
    expect(parse(dto(snapshot({ items: [], counts: counts([]), status: 'complete', phase: 'complete', finishedAt: at })))).toMatchObject({ latest: { counts: { total: 0, verified: 0 }, items: [] } });
  });

  it('projects allowlisted display fields without provider data, secrets or mutable input references', () => {
    const input = dto();
    Object.assign(input, { credentials: 'PRIVATE_TOKEN' });
    Object.assign(input.latest!, { provider: 'PRIVATE_PROVIDER', inventory: 'PRIVATE_INVENTORY' });
    Object.assign(input.latest!.items[0], { token: 'PRIVATE_ITEM_TOKEN' });
    const result = parse(input);
    expect(JSON.stringify(result)).not.toContain('PRIVATE_');
    expect(JSON.stringify(result.runs)).not.toContain('items');
    input.latest!.items[0].path = 'Changed.mp3';
    expect(result.latest!.items[0].path).toBe('Recorded_Programs/Morning show.mp3');
  });

  it('keeps dry-run tasks queued and gives two-sided conflicts an honest direction', () => {
    const rows = [item({ bytes: 0 }), item({ id: 'b'.repeat(16), type: 'blocked', side: 'both', sourceSide: null, status: 'blocked', reason: 'conflict' })];
    const result = parse(dto(snapshot({ mode: 'dry-run', status: 'complete', phase: 'complete', finishedAt: at, items: rows, counts: counts(rows) })));
    expect(result.latest!.counts).toMatchObject({ queued: 1, verified: 0, blocked: 1 });
    expect(result.latest!.items[0].bytes).toBe(0);
    expect(transferDirection(result.latest!.items[1])).toBe('Google Drive ↔ MediaCP');
    expect(transferDirection(item({ side: 'drive', sourceSide: 'ftp' }))).toBe('MediaCP → Google Drive');
    expect(transferDirection(item({ side: 'drive', sourceSide: 'approved' }))).toBe('Approved folder → Google Drive');
  });

  it('validates selected details and permits a terminal update after its recorded finish', () => {
    const selected = snapshot({ runId: '47269999999', url: 'https://github.com/moneersh/RayanRadio/actions/runs/47269999999', status: 'failed', finishedAt: '2026-12-04T09:59:00.000Z', startedAt: '2026-12-04T09:58:00.000Z', error: { code: 'job_failed', phase: 'setup', class: 'unknown' } });
    expect(parse(dto(snapshot(), { selected })).selected).toMatchObject({ runId: '47269999999', status: 'failed' });
    expect(() => parse({ ...dto(), selected: { ...selected, url: 'https://example.com/private' } })).toThrow('radio_transfer_invalid_response');
  });

  it('rejects unsafe or private paths while allowing filenames to remain plain text', () => {
    for (const path of ['../secret.mp3', '/absolute.mp3', '.rayan-sync/HEAD.json', 'recovery/file.mp3', 'tmp/file.mp3', 'folder/file.partial', 'folder\\file.mp3', 'ftp:password.mp3', 'folder/%2e%2e/file.mp3', 'folder /file.mp3', `file${String.fromCharCode(10)}.mp3`, `file\u202e.mp3`, 'x'.repeat(513)]) {
      expect(() => parse(dto(snapshot({ items: [item({ path })] })))).toThrow('radio_transfer_invalid_response');
    }
    const path = '<img onerror=alert(1)>.mp3';
    expect(parse(dto(snapshot({ items: [item({ path })] }))).latest!.items[0].path).toBe(path);
  });

  it('rejects inconsistent counts, malformed timestamps, unknown statuses and unsafe links', () => {
    const invalidSnapshots = [
      { counts: { ...counts([item()]), total: 2 } },
      { counts: { ...counts([item()]), queued: -1 } },
      { counts: { ...counts([item()]), queued: 0, running: 1 } },
      { truncated: true },
      { items: [item(), item()], counts: { ...counts([item(), item()]) } },
      { items: Array.from({ length: 101 }, (_, index) => item({ id: index.toString(16).padStart(16, '0') })), counts: { ...counts(Array.from({ length: 101 }, () => item())) } },
      { updatedAt: '2026-02-30T10:00:00.000Z' },
      { updatedAt: '2026-12-04T10:00:00+00:00' },
      { receivedAt: '2026-12-04T10:06:00.000Z' },
      { finishedAt: at },
      { phase: 'PRIVATE_PROVIDER_PHASE' },
      { status: 'PRIVATE_PROVIDER_STATUS' },
      { url: 'https://github.com/another/repo/actions/runs/47270000000' },
      { items: [item({ type: 'copy', side: 'both' })] },
      { items: [{ ...item(), reason: 'PRIVATE_PROVIDER_ERROR' }] },
    ];
    for (const changes of invalidSnapshots) expect(() => parse(dto({ ...snapshot(), ...changes } as RadioTransferSnapshot))).toThrow('radio_transfer_invalid_response');
    expect(() => parse({ ...dto(), runs: Array.from({ length: 21 }, () => snapshot()) })).toThrow();
    expect(() => parse({ ...dto(), runs: [snapshot(), snapshot()] })).toThrow();
    expect(() => parse({ ...dto(), schedule: { minutes: [0, 15, 30, 45], timeZone: 'UTC', requestedIntervalMinutes: 15 } })).toThrow();
  });
});

describe('CMS transfer monitor', () => {
  let wrapper: VueWrapper | undefined;
  let fetcher: ReturnType<typeof vi.fn>;
  let hidden: boolean;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(at));
    hidden = false;
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => hidden ? 'hidden' : 'visible');
    fetcher = vi.fn(async () => json(dto()));
    vi.stubGlobal('fetch', fetcher);
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  async function open() { wrapper = mount(RadioTransferMonitor); await flushPromises(); return wrapper; }
  async function advance(ms: number) { await vi.advanceTimersByTimeAsync(ms); await flushPromises(); }
  const count = (status: string) => wrapper!.get(`[data-transfer-count="${status}"] dd`).text();

  it('loads only the protected endpoint and shows real operation counts, paths, direction and run links', async () => {
    const rows = [item(), item({ id: 'b'.repeat(16), path: 'intro/station.aac', side: 'drive', sourceSide: 'ftp', status: 'running' }), item({ id: 'c'.repeat(16), path: 'Jingles/Ready.mp3', status: 'verified' })];
    fetcher.mockResolvedValueOnce(json(dto(snapshot({ items: rows, counts: counts(rows) }))));
    const view = await open();
    expect(fetcher.mock.calls[0]).toEqual(['/api/admin/analytics/radio/transfers', expect.objectContaining({ method: 'GET', credentials: 'same-origin', redirect: 'manual', cache: 'no-store' })]);
    expect(count('queued')).toBe('1');
    expect(count('running')).toBe('1');
    expect(count('verified')).toBe('1');
    expect(view.get('progress').attributes()).toMatchObject({ value: '1', max: '3', 'aria-labelledby': 'transfer-progress-label' });
    expect(view.get('#transfer-progress-label').text()).toBe('1 of 3 operations verified');
    expect(view.text()).toContain('Google Drive → MediaCP');
    expect(view.text()).toContain('MediaCP → Google Drive');
    expect(view.get('.tm-operations caption').text()).toContain('latest library scan');
    expect(view.get('.tm-run-link').attributes()).toMatchObject({ href: snapshot().url, target: '_blank', rel: 'noopener noreferrer' });
    expect(view.get('.tm-times').text()).toContain('Last report received');
    expect(view.get('.tm-footer').text()).toContain('each hour (As-Suwayda time)');
    expect(view.text()).not.toContain('%');
  });

  it('updates queued, current and verified operations from later reports without treating a plan as done', async () => {
    const view = await open();
    expect(count('queued')).toBe('1');
    const running = item({ status: 'running' });
    fetcher.mockResolvedValueOnce(json(dto(snapshot({ sequence: 2, items: [running], counts: counts([running]) }))));
    await advance(15000);
    expect(count('running')).toBe('1');
    expect(count('verified')).toBe('0');
    const verified = item({ status: 'verified' });
    fetcher.mockResolvedValueOnce(json(dto(snapshot({ sequence: 3, status: 'complete', phase: 'complete', finishedAt: at, items: [verified], counts: counts([verified]) }))));
    await advance(15000);
    expect(count('verified')).toBe('1');
    expect(view.get('.tm-run-status').text()).toBe('Complete');
    fetcher.mockResolvedValueOnce(json(dto(snapshot({ mode: 'dry-run', status: 'complete', phase: 'complete', finishedAt: at }))));
    await advance(15000);
    expect(view.get('.tm-run-status').text()).toBe('Plan checked');
    expect(view.get('.tm-plan-note').text()).toContain('No library changes were applied');
    expect(count('queued')).toBe('1');
    expect(count('verified')).toBe('0');
  });

  it('distinguishes no report, an unfinished scan and a confirmed idle scan', async () => {
    fetcher.mockResolvedValueOnce(json(dto(null)));
    const view = await open();
    expect(view.get('.tm-no-data').text()).toContain('queue and sync result are unknown');
    expect(view.find('.tm-counts').exists()).toBe(false);
    fetcher.mockResolvedValueOnce(json(dto(snapshot({ items: [], counts: counts([]), scanAt: null, phase: 'inventory' }))));
    await advance(15000);
    expect(count('queued')).toBe('—');
    expect(view.text()).toContain('No queue has been reported');
    expect(view.find('progress').exists()).toBe(false);
    fetcher.mockResolvedValueOnce(json(dto(snapshot({ items: [], counts: counts([]), status: 'complete', phase: 'complete', finishedAt: at }))));
    await advance(15000);
    expect(count('queued')).toBe('0');
    expect(view.get('.tm-idle').text()).toContain('No operations were needed');
  });

  it('escapes filenames, labels safe failure reasons and filters bounded reported rows', async () => {
    const rows = [item({ path: '<img onerror=alert(1)>.mp3', status: 'failed', reason: 'verification_failed' }), item({ id: 'b'.repeat(16), type: 'blocked', status: 'blocked', side: 'both', sourceSide: null, path: 'Jingles/Conflict.mp3', reason: 'conflict' })];
    fetcher.mockResolvedValueOnce(json(dto(snapshot({ status: 'failed', finishedAt: at, items: rows, truncated: true, error: { code: 'sync_failed', phase: 'copy', class: 'connection' }, counts: { ...counts(rows), total: 3, waiting: 1 } }))));
    const view = await open();
    expect(view.get('.tm-path').text()).toBe('<img onerror=alert(1)>.mp3');
    expect(view.find('img').exists()).toBe(false);
    expect(view.find('script').exists()).toBe(false);
    expect(view.text()).toContain('The operation could not be verified');
    expect(view.get('.tm-run-error').text()).toContain('The connection to a library failed.');
    expect(view.text()).toContain('Google Drive ↔ MediaCP');
    expect(view.get('.tm-truncated').text()).toContain('2 of 3 operations');
    await view.get('select').setValue('blocked');
    expect(view.findAll('.tm-operations tbody tr')).toHaveLength(1);
    await view.get('input[type="search"]').setValue('missing');
    expect(view.text()).toContain('No reported operations match these filters');
    await view.get('input[type="search"]').setValue('Conflict');
    expect(view.get('.tm-operations').text()).toContain('Conflict.mp3');
  });

  it('uses receipt time for unknown active state and warns separately about old scans', async () => {
    const receivedAt = '2026-12-04T09:57:59.000Z';
    const scanAt = '2026-12-04T09:14:59.000Z';
    fetcher.mockResolvedValueOnce(json(dto(snapshot({ receivedAt, scanAt, startedAt: '2026-12-04T09:00:00.000Z' }))));
    const view = await open();
    expect(view.get('.tm-run-status').text()).toBe('Update delayed');
    expect(view.get('.tm-stale').text()).toContain('current state is unknown');
    expect(view.get('.tm-scan-stale').text()).toContain('queue may have changed');
    expect(view.get('.tm-run-status').text()).not.toBe('Failed');
  });

  it('retains last received rows on refresh failure and never shows an initial failure as an empty queue', async () => {
    const view = await open();
    fetcher.mockResolvedValueOnce(json({ error: 'PRIVATE_PROVIDER_ERROR' }, 502));
    await advance(15000);
    expect(view.get('[role="alert"]').text()).toContain('Showing the last received report');
    expect(view.get('.tm-path').text()).toContain('Morning show');
    expect(view.text()).not.toContain('PRIVATE_');
    view.unmount();
    wrapper = undefined;
    fetcher.mockResolvedValueOnce(json({ error: 'PRIVATE_PROVIDER_ERROR' }, 502));
    const empty = await open();
    expect(empty.get('[role="alert"]').text()).toContain('could not be loaded');
    expect(empty.find('.tm-counts').exists()).toBe(false);
    expect(empty.find('.tm-no-data').exists()).toBe(false);
  });

  it.each([401, 403])('clears private filenames on session loss (%s), emits auth-required and stops polling', async status => {
    const view = await open();
    fetcher.mockResolvedValueOnce(json({ error: status === 401 ? 'sign_in_required' : 'access_denied' }, status));
    await advance(15000);
    expect(view.text()).not.toContain('Morning show');
    expect(view.find('.tm-runs').exists()).toBe(false);
    expect(view.get('a[href="/api/admin/login"]').text()).toBe('Continue with Google');
    expect(view.emitted('auth-required')).toHaveLength(1);
    await advance(60000);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('keeps historical details selected while polling and returns to the live latest run', async () => {
    const older = snapshot({ runId: '47269999999', url: 'https://github.com/moneersh/RayanRadio/actions/runs/47269999999', status: 'complete', phase: 'complete', finishedAt: at, items: [item({ path: 'Jingles/Previous.mp3', status: 'verified' })], counts: counts([item({ status: 'verified' })]) });
    fetcher.mockResolvedValueOnce(json(dto(snapshot(), { runs: [snapshot(), older] })));
    const view = await open();
    fetcher.mockResolvedValueOnce(json(dto(snapshot(), { selected: older, runs: [snapshot(), older] })));
    await view.get('button[aria-label="View details for run 47269999999, attempt 1"]').trigger('click');
    await flushPromises();
    expect(fetcher.mock.calls[1][0]).toBe('/api/admin/analytics/radio/transfers?runId=47269999999&attempt=1');
    expect(view.get('.tm-previous-run').text()).toContain('Viewing previous run #47269999999');
    expect(view.get('.tm-path').text()).toBe('Jingles/Previous.mp3');
    fetcher.mockResolvedValueOnce(json(dto(snapshot(), { selected: older, runs: [snapshot(), older] })));
    await advance(15000);
    expect(fetcher.mock.calls[2][0]).toContain('runId=47269999999&attempt=1');
    fetcher.mockResolvedValueOnce(json(dto()));
    await view.get('.tm-previous-run button').trigger('click');
    await flushPromises();
    expect(fetcher.mock.calls[3][0]).toBe('/api/admin/analytics/radio/transfers');
    expect(view.find('.tm-previous-run').exists()).toBe(false);
    expect(view.get('.tm-path').text()).toContain('Morning show');
  });

  it('aborts obsolete detail requests, ignores late results and handles an expired historical row', async () => {
    const view = await open();
    const pending = deferred();
    fetcher.mockReturnValueOnce(pending.promise);
    await view.get('.tm-history-detail').trigger('click');
    const signal = fetcher.mock.calls[1][1].signal as AbortSignal;
    fetcher.mockResolvedValueOnce(json(dto()));
    await view.get('.tm-previous-run button').trigger('click');
    await flushPromises();
    expect(signal.aborted).toBe(true);
    pending.resolve(json({ invalid: 'PRIVATE_LATE_RESPONSE' }));
    await flushPromises();
    expect(view.find('.tm-previous-run').exists()).toBe(false);
    expect(view.find('[role="alert"]').exists()).toBe(false);
    fetcher.mockResolvedValueOnce(json({ error: 'broadcast_run_not_found' }, 404));
    await view.get('.tm-history-detail').trigger('click');
    await flushPromises();
    expect(view.get('[role="alert"]').text()).toContain('Details for this run are no longer available');
    expect(view.find('.tm-operations').exists()).toBe(false);
  });

  it('respects Retry-After and the manual refresh cooldown', async () => {
    const view = await open();
    fetcher.mockResolvedValueOnce(json({ error: 'rate_limited' }, 429, { 'Retry-After': '60' }));
    await view.get('.tm-refresh button').trigger('click');
    await flushPromises();
    expect(view.get('.tm-refresh button').attributes('disabled')).toBeDefined();
    await advance(59000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await advance(1000);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('polls only while visible and aborts in-flight work and timers on unmount', async () => {
    const view = await open();
    await advance(15000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(60000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const pending = deferred();
    fetcher.mockReturnValueOnce(pending.promise);
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await flushPromises();
    const signal = fetcher.mock.calls[2][1].signal as AbortSignal;
    view.unmount();
    wrapper = undefined;
    expect(signal.aborted).toBe(true);
    pending.resolve(json(dto()));
    await flushPromises();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('suspends cached views and ignores a late result after reactivation', async () => {
    const visible = ref(true);
    const pending = deferred();
    fetcher.mockReturnValueOnce(pending.promise);
    const host = defineComponent({ components: { RadioTransferMonitor }, setup: () => ({ visible }), template: '<KeepAlive><RadioTransferMonitor v-if="visible" /></KeepAlive>' });
    wrapper = mount(host);
    await nextTick();
    const signal = fetcher.mock.calls[0][1].signal as AbortSignal;
    visible.value = false;
    await nextTick();
    expect(signal.aborted).toBe(true);
    await advance(30000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    visible.value = true;
    await nextTick();
    await flushPromises();
    pending.resolve(json(dto(snapshot({ items: [item({ path: 'PRIVATE_OLD_RESPONSE.mp3' })] }))));
    await flushPromises();
    expect(wrapper.text()).not.toContain('PRIVATE_OLD_RESPONSE');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

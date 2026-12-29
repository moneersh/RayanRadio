import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import Dashboard from '../src/YouTubeSynchronization.vue';

const now = Date.now();
const initial = {
  checkedAt: now, syncedAt: now - 1000, lastFullAt: now - 1000, nextSyncAt: now + 3600000,
  lastError: null, videoCount: 301, playlistCount: 11, phase: 'idle', run: null,
  manualAvailableAt: 0, quota: { day: '2026-12-16', used: 320, limit: 10000 }, errors: [],
};
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
const session = { email: 'rayanfm90.2@gmail.com', csrfToken: 'test-token' };
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('YouTube synchronization dashboard', () => {
  it('shows synchronization timestamps in Damascus time across midnight', async () => {
    const syncedAt = Date.parse('2026-12-16T22:15:00.000Z');
    vi.stubGlobal('fetch', vi.fn(async () => json({ ...initial, syncedAt })));
    const wrapper = mount(Dashboard, { props: { session } });
    await flushPromises();
    const expected = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Damascus' }).format(syncedAt);
    expect(wrapper.get('.sync-date').text()).toBe(expected);
    wrapper.unmount();
  });

  it('reads status and submits a protected request, then shows live progress and prevents duplicate requests', async () => {
    const running = { ...initial, phase: 'running', run: { mode: 'incremental', startedAt: now, jobs: { done: 2, pending: 5, processing: 1, failed: 1 } },
      errors: [{ at: now, kind: 'playlists', code: 'youtube_http_503', attempt: 1 }] };
    const fetcher = vi.fn(async (path: string) => json(path.endsWith('/refresh') ? { outcome: 'accepted', status: running } : initial));
    vi.stubGlobal('fetch', fetcher);
    const wrapper = mount(Dashboard, { props: { session } });
    await flushPromises();
    expect(wrapper.text()).toContain('301');
    expect(wrapper.text()).toContain('320 / 10,000 units');
    await wrapper.get('button.button-primary').trigger('click');
    await flushPromises();
    expect(fetcher.mock.calls[1][0]).toBe('/api/admin/youtube-sync/refresh');
    expect(fetcher).toHaveBeenCalledWith('/api/admin/youtube-sync/refresh', expect.objectContaining({ method: 'POST', headers: { 'X-CSRF-Token': 'test-token' } }));
    expect(wrapper.text()).toContain('2 of 9 discovered jobs complete');
    expect(wrapper.text()).toContain('youtube_http_503');
    expect(wrapper.get('button.button-primary').attributes('disabled')).toBeDefined();
    wrapper.unmount();
  });
  it('blocks sync when quota is exhausted', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ ...initial, quota: { ...initial.quota, used: initial.quota.limit } })));
    const wrapper = mount(Dashboard, { props: { session } });
    await flushPromises();
    expect(wrapper.text()).toContain('Daily quota exhausted');
    expect(wrapper.get('button.button-primary').attributes('disabled')).toBeDefined();
    wrapper.unmount();
  });
});

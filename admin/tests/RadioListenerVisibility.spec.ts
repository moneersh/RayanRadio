import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, nextTick, ref } from 'vue';
import RadioListenerVisibility from '../src/analytics/RadioListenerVisibility.vue';

const endpoint = '/api/admin/analytics/radio/visibility';
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { 'Content-Type': 'application/json' },
});
const initial = () => ({ listenersVisible: false, revision: 1, updatedAt: null as string | null });
function deferred() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>(done => { resolve = done; });
  return { promise, resolve };
}

describe('public listener count visibility', () => {
  let wrapper: VueWrapper | undefined;
  let status: ReturnType<typeof initial>;
  let read: ReturnType<typeof vi.fn>;
  let mutate: ReturnType<typeof vi.fn>;
  let session: ReturnType<typeof vi.fn>;
  let fetcher: ReturnType<typeof vi.fn>;
  let hidden: boolean;
  beforeEach(() => {
    hidden = false;
    status = initial();
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => hidden ? 'hidden' : 'visible');
    read = vi.fn(async () => json(status));
    mutate = vi.fn(async (_path: string, options: RequestInit) => {
      const body = JSON.parse(String(options.body));
      status = { listenersVisible: body.listenersVisible, revision: status.revision + 1, updatedAt: '2026-12-02T19:00:00.000Z' };
      return json(status);
    });
    session = vi.fn(async () => json({ csrfToken: 'fresh-visibility-csrf' }));
    fetcher = vi.fn(async (path: string, options: RequestInit = {}) => {
      if (path === '/api/admin/session') return session();
      if (path === endpoint && options.method === 'PUT') return mutate(path, options);
      if (path === endpoint) return read();
      throw new Error('Unexpected route');
    });
    vi.stubGlobal('fetch', fetcher);
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  async function open() {
    wrapper = mount(RadioListenerVisibility);
    await flushPromises();
    return wrapper;
  }
  async function toggle() {
    await wrapper!.get('[role="switch"]').trigger('click');
    await flushPromises();
  }

  it('waits for the saved setting before enabling its labelled switch', async () => {
    const pending = deferred();
    read.mockReturnValueOnce(pending.promise);
    wrapper = mount(RadioListenerVisibility);
    await nextTick();
    const control = wrapper.get('[role="switch"]');
    expect(control.attributes('disabled')).toBeDefined();
    expect(control.attributes('aria-labelledby')).toBe('radio-visibility-label');
    expect(wrapper.get('#radio-visibility-label').text()).toBe('Show listener count on website');
    expect(wrapper.text()).toContain('Counts remain visible in this admin report.');
    expect(wrapper.text()).not.toContain('Hidden on website');
    pending.resolve(json(initial()));
    await flushPromises();
    expect(control.attributes('disabled')).toBeUndefined();
    expect(control.attributes('aria-checked')).toBe('false');
    expect(wrapper.text()).toContain('Hidden on website');
    expect(fetcher.mock.calls[0][1]).toMatchObject({ credentials: 'same-origin', redirect: 'manual' });
  });

  it('saves only the boolean and current revision with fresh session CSRF before showing success', async () => {
    const view = await open();
    const pending = deferred();
    mutate.mockReturnValueOnce(pending.promise);
    await toggle();
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([endpoint, '/api/admin/session', endpoint]);
    expect(mutate.mock.calls[0][1]).toMatchObject({
      method: 'PUT', credentials: 'same-origin', redirect: 'manual',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'fresh-visibility-csrf' },
      body: JSON.stringify({ listenersVisible: true, revision: 1 }),
    });
    expect(view.get('[role="switch"]').attributes('aria-checked')).toBe('false');
    expect(view.get('[role="switch"]').attributes('disabled')).toBeDefined();
    expect(view.text()).toContain('Saving website visibility');
    expect(view.text()).not.toContain('Listener count shown on the website.');
    pending.resolve(json({ listenersVisible: true, revision: 2, updatedAt: '2026-12-02T19:00:00.000Z' }));
    await flushPromises();
    expect(view.get('[role="switch"]').attributes('aria-checked')).toBe('true');
    expect(view.text()).toContain('Listener count shown on the website.');
    session.mockResolvedValueOnce(json({ csrfToken: 'newer-csrf' }));
    status = { listenersVisible: true, revision: 2, updatedAt: '2026-12-02T19:00:00.000Z' };
    await toggle();
    expect(session).toHaveBeenCalledTimes(2);
    expect(mutate.mock.calls[1][1]).toMatchObject({
      headers: { 'X-CSRF-Token': 'newer-csrf' },
      body: JSON.stringify({ listenersVisible: false, revision: 2 }),
    });
    expect(view.get('[role="switch"]').attributes('aria-checked')).toBe('false');
    expect(view.text()).toContain('Listener count hidden on the website.');
  });

  it('keeps the last saved state after a failed change without reporting success', async () => {
    const view = await open();
    mutate.mockResolvedValueOnce(json({ error: 'cms_storage_unavailable' }, 503));
    await toggle();
    expect(view.get('[role="switch"]').attributes('aria-checked')).toBe('false');
    expect(view.text()).toContain('Hidden on website');
    expect(view.get('[role="alert"]').text()).toContain('could not be confirmed');
    expect(view.text()).not.toContain('Listener count shown on the website.');
  });

  it('reloads a conflicting revision and asks the manager to retry without claiming a save', async () => {
    const view = await open();
    status = { listenersVisible: true, revision: 3, updatedAt: '2026-12-02T19:00:00.000Z' };
    mutate.mockResolvedValueOnce(json({ error: 'revision_conflict' }, 409));
    await toggle();
    expect(read).toHaveBeenCalledTimes(2);
    expect(view.get('[role="switch"]').attributes('aria-checked')).toBe('true');
    expect(view.get('[role="alert"]').text()).toContain('Another manager changed website visibility');
    expect(view.text()).not.toContain('Listener count shown on the website.');
    await toggle();
    expect(mutate.mock.calls[1][1].body).toBe(JSON.stringify({ listenersVisible: false, revision: 3 }));
  });

  it.each([
    { listenersVisible: 'true', revision: 1, updatedAt: null },
    { listenersVisible: true, revision: 0, updatedAt: null },
    { listenersVisible: true, revision: 1, updatedAt: 'invalid' },
    { listenersVisible: true, revision: 1, updatedAt: null, untrusted: 'extra' },
  ])('does not enable an invalid settings response (%#)', async value => {
    read.mockResolvedValueOnce(json(value));
    const view = await open();
    expect(view.get('[role="switch"]').attributes('disabled')).toBeDefined();
    expect(view.get('[role="switch"]').attributes('aria-checked')).toBe('false');
    expect(view.get('[role="alert"]').text()).toContain('could not be confirmed');
    expect(view.text()).not.toContain('Shown on website');
  });

  it.each([401, 403])('emits auth-required when settings access rejects the manager (%s)', async code => {
    read.mockResolvedValueOnce(json({ error: code === 401 ? 'sign_in_required' : 'access_denied' }, code));
    const view = await open();
    expect(view.emitted('auth-required')).toHaveLength(1);
    expect(view.get('[role="switch"]').attributes('disabled')).toBeDefined();
    expect(view.get('a[href="/api/admin/login"]').text()).toBe('Continue with Google');
  });

  it('does not send a change after fresh session lookup rejects authentication', async () => {
    const view = await open();
    session.mockResolvedValueOnce(json({ error: 'sign_in_required' }, 401));
    await toggle();
    expect(mutate).not.toHaveBeenCalled();
    expect(view.emitted('auth-required')).toHaveLength(1);
    expect(view.get('[role="switch"]').attributes('disabled')).toBeDefined();
  });

  it('aborts an in-flight change and ignores its late response after unmount', async () => {
    const view = await open();
    const pending = deferred();
    session.mockReturnValueOnce(pending.promise);
    await toggle();
    const signal = fetcher.mock.calls.find(([path]) => path === '/api/admin/session')![1].signal as AbortSignal;
    view.unmount();
    wrapper = undefined;
    expect(signal.aborted).toBe(true);
    pending.resolve(json({ csrfToken: 'late-token' }));
    await flushPromises();
    expect(mutate).not.toHaveBeenCalled();
  });

  it('rechecks on activation and visibility resume while ignoring a late deactivated save', async () => {
    const show = ref(true);
    const host = defineComponent({
      components: { RadioListenerVisibility }, setup: () => ({ show }),
      template: '<KeepAlive><RadioListenerVisibility v-if="show" /></KeepAlive>',
    });
    wrapper = mount(host);
    await flushPromises();
    expect(read).toHaveBeenCalledTimes(1);
    const pending = deferred();
    mutate.mockReturnValueOnce(pending.promise);
    await toggle();
    const signal = mutate.mock.calls[0][1].signal as AbortSignal;
    show.value = false;
    await nextTick();
    expect(signal.aborted).toBe(true);
    pending.resolve(json({ listenersVisible: true, revision: 2, updatedAt: null }));
    await flushPromises();
    show.value = true;
    await nextTick();
    await flushPromises();
    expect(read).toHaveBeenCalledTimes(2);
    expect(wrapper.get('[role="switch"]').attributes('aria-checked')).toBe('false');
    expect(wrapper.text()).not.toContain('Listener count shown on the website.');
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    hidden = false;
    status = { listenersVisible: true, revision: 2, updatedAt: null };
    document.dispatchEvent(new Event('visibilitychange'));
    await flushPromises();
    expect(read).toHaveBeenCalledTimes(3);
    expect(wrapper.get('[role="switch"]').attributes('aria-checked')).toBe('true');
  });
});

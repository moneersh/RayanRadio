import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, nextTick, ref } from 'vue';
import RadioListenerConnection from '../src/analytics/RadioListenerConnection.vue';
import {
  parseRadioListenerConnection,
  type RadioListenerConnectionStatus,
} from '../src/analytics/radioReport';

const endpoint = '/api/admin/analytics/radio/connection';
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const disconnected = (): RadioListenerConnectionStatus => ({
  canConnect: true,
  connected: false,
  source: null,
  connectedAt: null,
  managedBy: null,
});
const connected = (): RadioListenerConnectionStatus => ({
  canConnect: true,
  connected: true,
  source: 'shoutcast',
  connectedAt: '2026-12-02T12:00:00.000Z',
  managedBy: 'cms',
});
function deferred() {
  let resolve: (response: Response) => void = () => {};
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('direct listener connection', () => {
  let wrapper: VueWrapper | undefined;
  let status: RadioListenerConnectionStatus;
  let fetcher: ReturnType<typeof vi.fn>;
  let mutation: ReturnType<typeof vi.fn>;
  let session: ReturnType<typeof vi.fn>;
  let hidden: boolean;
  beforeEach(() => {
    status = disconnected();
    hidden = false;
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() =>
      hidden ? 'hidden' : 'visible',
    );
    mutation = vi.fn(async () => {
      status = connected();
      return json({ ok: true, password: 'server-must-not-echo' });
    });
    session = vi.fn(async () => json({ csrfToken: 'fresh-csrf' }));
    fetcher = vi.fn(async (path: string, options: RequestInit = {}) => {
      if (path === '/api/admin/session') return session();
      if (path === endpoint && options.method) return mutation(path, options);
      if (path === endpoint) return json({ ...status, password: 'server-must-not-echo' });
      throw new Error('Unexpected API route');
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
    wrapper = mount(RadioListenerConnection);
    await flushPromises();
    return wrapper;
  }
  async function submit(password = 'fixture-password') {
    await wrapper!.get('input[type="password"]').setValue(password);
    await wrapper!.get('form').trigger('submit');
    await flushPromises();
  }

  it('explains the fixed read-only connection and renders a password input without saved secrets', async () => {
    const view = await open();
    expect(view.get('input').attributes('type')).toBe('password');
    expect(view.get('input').attributes('autocomplete')).toBe('off');
    expect(view.get('input').attributes('name')).toBe('radio-broadcaster-password');
    expect(view.get('label[for="radio-broadcaster-password"]').text()).toBe('SHOUTcast service password');
    expect(view.text()).toContain('http://broadcast.shoutstream.co.uk:8078/admin.cgi, stream 1');
    expect(view.text()).toContain('service 332 → Configure → General');
    expect(view.text()).toContain('ordinary Password field');
    expect(view.text()).toContain('field as the SHOUTcast reporting credential.');
    expect(view.text()).toContain('The MediaCP account sign-in password is separate from this service password.');
    expect(view.text()).toContain('can broadcast audio');
    expect(view.text()).toContain('fixed, read-only listener requests');
    expect(view.text()).toContain('stored encrypted in the CMS');
    expect(view.get('.radio-connection-transport[role="note"]').text()).toContain('The password and returned connection data travel unencrypted between the CMS and the station server.');
    expect(view.text()).not.toContain('administrator password');
    expect(view.html()).not.toContain('server-must-not-echo');
    expect(fetcher.mock.calls[0]).toEqual([
      endpoint,
      expect.objectContaining({ credentials: 'same-origin', redirect: 'manual' }),
    ]);
  });

  it('gets fresh CSRF before each mutation, sends only the password in JSON, and never writes browser storage', async () => {
    const storage = vi.spyOn(Storage.prototype, 'setItem');
    const view = await open();
    await submit();
    expect(session).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls.map((call) => call[0])).toEqual([
      endpoint,
      '/api/admin/session',
      endpoint,
      endpoint,
    ]);
    expect(mutation.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'fresh-csrf' },
      body: JSON.stringify({ password: 'fixture-password' }),
    });
    expect(fetcher.mock.calls.every((call) => !String(call[0]).includes('fixture-password'))).toBe(
      true,
    );
    expect(storage).not.toHaveBeenCalled();
    expect(view.html()).not.toContain('fixture-password');
    expect(view.html()).not.toContain('server-must-not-echo');
    expect(view.emitted('changed')).toHaveLength(1);
    expect(view.text()).toContain('SHOUTcast connected');
    await view
      .findAll('button')
      .find((button) => button.text() === 'Update saved password')!
      .trigger('click');
    session.mockResolvedValueOnce(json({ csrfToken: 'newer-csrf' }));
    await submit('replacement-fixture');
    expect(session).toHaveBeenCalledTimes(2);
    expect(mutation.mock.calls[1][1].headers).toMatchObject({ 'X-CSRF-Token': 'newer-csrf' });
  });

  it('clears the input before session lookup completes and sends nothing after deactivation', async () => {
    const pending = deferred();
    session.mockReturnValueOnce(pending.promise);
    const visible = ref(true);
    const host = defineComponent({
      components: { RadioListenerConnection },
      setup: () => ({ visible }),
      template: '<KeepAlive><RadioListenerConnection v-if="visible" /></KeepAlive>',
    });
    wrapper = mount(host);
    await flushPromises();
    await wrapper.get('input').setValue('do-not-retain');
    await wrapper.get('form').trigger('submit');
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('');
    const signal = fetcher.mock.calls.find((call) => call[0] === '/api/admin/session')![1]
      .signal as AbortSignal;
    visible.value = false;
    await nextTick();
    expect(signal.aborted).toBe(true);
    pending.resolve(json({ csrfToken: 'late-token' }));
    await flushPromises();
    expect(mutation).not.toHaveBeenCalled();
    visible.value = true;
    await nextTick();
    await flushPromises();
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('');
  });

  it('clears entered credentials when hidden and ignores a late successful mutation', async () => {
    const view = await open();
    const pending = deferred();
    mutation.mockReturnValueOnce(pending.promise);
    await view.get('input').setValue('private-fixture');
    await view.get('form').trigger('submit');
    await flushPromises();
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await nextTick();
    pending.resolve(json({ ok: true }));
    await flushPromises();
    expect(view.emitted('changed')).toBeUndefined();
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await flushPromises();
    expect((view.get('input').element as HTMLInputElement).value).toBe('');
  });

  it.each([
    [422, 'radio_credentials_rejected', 'rejected that service password'],
    [503, 'radio_country_database_unavailable', 'local country lookup database is unavailable'],
    [
      502,
      'radio_connection_capacity_exceeded',
      'more connections than this report can safely process',
    ],
    [504, 'radio_connection_timeout', 'did not respond in time'],
    [403, 'radio_connection_unavailable', 'fixed HTTP SHOUTcast listener reporting endpoint'],
  ])(
    'clears failed credentials and distinguishes source failure %s/%s from manager sign-in',
    async (code, error, message) => {
      mutation.mockResolvedValueOnce(
        json({ error, message: 'private-fixture raw provider message' }, Number(code)),
      );
      const view = await open();
      await submit('private-fixture');
      expect(view.get('[role="alert"]').text()).toContain(message);
      expect(view.find('a[href="/api/admin/login"]').exists()).toBe(false);
      expect((view.get('input').element as HTMLInputElement).value).toBe('');
      expect(view.html()).not.toContain('private-fixture');
      expect(view.html()).not.toContain('raw provider message');
      expect(view.emitted('changed')).toBeUndefined();
    },
  );

  it('explains unavailable reporting access without replacing a saved connection or retaining the attempted password', async () => {
    status = connected();
    mutation.mockResolvedValueOnce(json({
      error: 'radio_connection_unavailable',
      message: 'private upstream response',
    }, 502));
    const view = await open();
    expect(view.find('form').exists()).toBe(false);
    expect(view.get('.radio-connection-transport').text()).toContain('HTTP reporting:');
    expect(view.get('.radio-connection-transport').text()).toContain('travel unencrypted');
    await view
      .findAll('button')
      .find((button) => button.text() === 'Update saved password')!
      .trigger('click');
    await submit('private-attempted-password');

    const message = view.get('[role="alert"]').text();
    expect(message).toContain('fixed HTTP SHOUTcast listener reporting endpoint');
    expect(message).toContain('Ask Shoutstream to check HTTP listener reporting for service 332');
    expect(message).toContain('Any saved connection has been kept');
    expect(view.text()).toContain('SHOUTcast connected');
    expect((view.get('input').element as HTMLInputElement).value).toBe('');
    expect(view.html()).not.toContain('private-attempted-password');
    expect(view.html()).not.toContain('private upstream response');
    expect(view.text()).not.toContain('Listener reporting connected.');
    expect(view.find('a[href="/api/admin/login"]').exists()).toBe(false);
    expect(view.emitted('changed')).toBeUndefined();
    expect(view.emitted('auth-required')).toBeUndefined();
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
      endpoint,
      '/api/admin/session',
      endpoint,
    ]);
  });

  it('does not attempt a mutation when the fresh manager session is invalid', async () => {
    session.mockResolvedValueOnce(json({ error: 'sign_in_required' }, 401));
    const view = await open();
    await submit();
    expect(mutation).not.toHaveBeenCalled();
    expect(view.get('a[href="/api/admin/login"]').text()).toBe('Continue with Google');
    expect(view.find('input').exists()).toBe(false);
    expect(view.emitted('auth-required')).toHaveLength(1);
  });

  it('disconnects only a CMS-managed credential using a fresh CSRF token and no request body', async () => {
    status = connected();
    mutation.mockImplementationOnce(async () => {
      status = disconnected();
      return json({ ok: true });
    });
    const view = await open();
    await view
      .findAll('button')
      .find((button) => button.text().startsWith('Disconnect'))!
      .trigger('click');
    await flushPromises();
    expect(session).toHaveBeenCalledTimes(1);
    expect(mutation.mock.calls[0][1]).toMatchObject({
      method: 'DELETE',
      headers: { 'X-CSRF-Token': 'fresh-csrf' },
    });
    expect(mutation.mock.calls[0][1]).not.toHaveProperty('body');
    expect(view.emitted('changed')).toHaveLength(1);
    expect(view.text()).toContain('disconnected');
  });

  it('keeps environment-managed connections out of the credential form', async () => {
    status = {
      canConnect: false,
      connected: true,
      source: 'mediacp',
      connectedAt: null,
      managedBy: 'environment',
    };
    const view = await open();
    expect(view.text()).toContain('MediaCP connected');
    expect(view.text()).toContain('site owner manages this connection');
    expect(view.find('input').exists()).toBe(false);
    expect(view.findAll('button').some((button) => button.text().includes('Disconnect'))).toBe(
      false,
    );
    expect(view.find('.radio-connection-transport').exists()).toBe(false);
  });

  it('strips unexpected status fields and rejects malformed connection status', () => {
    expect(parseRadioListenerConnection({ ...disconnected(), password: 'discard' })).toEqual(
      disconnected(),
    );
    expect(() =>
      parseRadioListenerConnection({ ...disconnected(), managedBy: 'unknown' }),
    ).toThrow();
    expect(() =>
      parseRadioListenerConnection({ ...disconnected(), connectedAt: 'bad-date' }),
    ).toThrow();
  });
});

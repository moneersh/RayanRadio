import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, onSessionInvalidated, request } from '../src/api';

const subscriptions: (() => void)[] = [];
const observe = (listener = vi.fn()) => { subscriptions.push(onSessionInvalidated(listener)); return listener; };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const respond = (response: Response) => vi.stubGlobal('fetch', vi.fn(async () => response));
afterEach(() => { subscriptions.splice(0).forEach(unsubscribe => unsubscribe()); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('CMS session invalidation', () => {
  it.each([
    { code: 'sign_in_required', status: 401 },
    { code: 'access_denied', status: 403 },
    { code: 'unauthorized', status: 401 },
  ])('notifies the shell when Access returns $status $code', async ({ code, status }) => {
    const listener = observe();
    respond(json({ error: code }, status));
    await expect(request('/api/admin/session')).rejects.toMatchObject({ status, code });
    expect(listener).toHaveBeenCalledOnce();
    expect(listener.mock.calls[0][0]).toBeInstanceOf(ApiError);
    expect(listener.mock.calls[0][0]).toMatchObject({ status, code });
  });

  it('treats an opaque redirect to the Access sign-in flow as session loss', async () => {
    const listener = observe();
    const redirect = new Response(null);
    Object.defineProperty(redirect, 'type', { value: 'opaqueredirect' });
    respond(redirect);
    await expect(request('/api/admin/staff')).rejects.toMatchObject({ status: 401, code: 'sign_in_required' });
    expect(listener).toHaveBeenCalledOnce();
  });

  it.each([200, 401, 403])('handles an HTML Access response with status %s without exposing its body', async status => {
    const listener = observe();
    respond(new Response('<html><title>Cloudflare Access</title><body>Sign in</body></html>', { status, headers: { 'Content-Type': 'text/html' } }));
    await expect(request('/api/admin/staff')).rejects.toMatchObject({ status: status === 403 ? 403 : 401, code: 'unexpected_response' });
    expect(listener).toHaveBeenCalledOnce();
    expect(listener.mock.calls[0][0].message).toBe('unexpected_response');
  });

  it.each([
    { code: 'analytics_permission_denied', status: 403 },
    { code: 'youtube_analytics_reconnect_required', status: 401 },
    { code: 'facebook_analytics_reconnect_required', status: 401 },
    { code: 'instagram_analytics_reconnect_required', status: 401 },
    { code: 'facebook_comments_permission_required', status: 401 },
    { code: 'facebook_comments_permission_required', status: 403 },
  ])('does not sign the manager out for provider response $status $code', async ({ code, status }) => {
    const listener = observe();
    respond(json({ error: code }, status));
    await expect(request('/api/admin/provider-report')).rejects.toMatchObject({ status, code });
    expect(listener).not.toHaveBeenCalled();
  });

  it.each(['csrf_token_invalid', 'same_origin_required'])('keeps mutation-integrity failure %s separate from a confirmed signed-out session', async code => {
    const listener = observe();
    respond(json({ error: code }, 403));
    await expect(request('/api/admin/staff/example', { method: 'PUT' })).rejects.toMatchObject({ status: 403, code });
    expect(listener).not.toHaveBeenCalled();
  });

  it('does not discard a valid workspace because the network or server is temporarily unavailable', async () => {
    const listener = observe();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Offline'); }));
    await expect(request('/api/admin/session')).rejects.toMatchObject({ status: 0, code: 'connection_failed' });
    respond(json({ error: 'cms_unavailable' }, 503));
    await expect(request('/api/admin/session')).rejects.toMatchObject({ status: 503 });
    expect(listener).not.toHaveBeenCalled();
  });

  it('unsubscribes closed shells and isolates errors thrown by a session listener', async () => {
    const removed = vi.fn();
    const unsubscribe = onSessionInvalidated(removed);
    unsubscribe();
    observe(vi.fn(() => { throw new Error('A closed view must not affect authentication'); }));
    const active = observe();
    respond(json({ error: 'sign_in_required' }, 401));
    await expect(request('/api/admin/session')).rejects.toMatchObject({ code: 'sign_in_required' });
    expect(removed).not.toHaveBeenCalled();
    expect(active).toHaveBeenCalledOnce();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureCollection, Polygon } from 'geojson';

type Land = FeatureCollection<Polygon>;
const island = (id = 'test-island'): Land => ({
  type: 'FeatureCollection',
  features: [{
    type: 'Feature', id, properties: {},
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [0, 1], [0, 0]]] },
  }],
});

class FakeWorker extends EventTarget {
  static instances: FakeWorker[] = [];
  static constructorError: Error | undefined;
  static postError: Error | undefined;
  readonly url: string | URL;
  readonly options: WorkerOptions | undefined;
  terminate = vi.fn();
  postMessage = vi.fn(() => {
    if (FakeWorker.postError) throw FakeWorker.postError;
  });
  constructor(url: string | URL, options?: WorkerOptions) {
    super();
    if (FakeWorker.constructorError) throw FakeWorker.constructorError;
    this.url = url;
    this.options = options;
    FakeWorker.instances.push(this);
  }
  receive(data: unknown) { this.dispatchEvent(new MessageEvent('message', { data })); }
}

let loadListenerLand: typeof import('../../src/features/radio/services/listener-map-geometry').loadListenerLand;

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  FakeWorker.instances = [];
  FakeWorker.constructorError = undefined;
  FakeWorker.postError = undefined;
  vi.stubGlobal('Worker', FakeWorker);
  ({ loadListenerLand } = await import('../../src/features/radio/services/listener-map-geometry'));
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function expectLocalCoastlines(land: Land) {
  expect(land.type).toBe('FeatureCollection');
  expect(land.features).toHaveLength(127);
  expect(land.features.every(feature => feature.geometry.type === 'Polygon')).toBe(true);
}

describe('background listener-map preparation', () => {
  it('starts one module worker on demand, returns its geometry and terminates it', async () => {
    expect(FakeWorker.instances).toHaveLength(0);
    const pending = loadListenerLand();
    const worker = FakeWorker.instances[0];
    expect(String(worker.url)).toMatch(/\/workers\/listener-map\.worker\.ts$/);
    expect(worker.options).toEqual({ type: 'module', name: 'rayan-listener-map' });
    expect(worker.postMessage).toHaveBeenCalledWith('prepare-listener-land');
    const land = island();
    worker.receive({ type: 'listener-land-ready', land });

    await expect(pending).resolves.toBe(land);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    // A queued late event from a finished worker cannot replace the cache.
    worker.receive({ type: 'listener-land-ready', land: island('late-island') });
    await expect(loadListenerLand()).resolves.toBe(land);
    expect(FakeWorker.instances).toHaveLength(1);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('rejects an already cancelled request without constructing a worker', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(loadListenerLand(controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(FakeWorker.instances).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('terminates cancelled work and ignores its late result instead of caching it', async () => {
    const controller = new AbortController();
    const pending = loadListenerLand(controller.signal);
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    const cancelled = FakeWorker.instances[0];
    controller.abort();
    cancelled.receive({ type: 'listener-land-ready', land: island('obsolete') });
    await rejected;
    expect(cancelled.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);

    const retry = loadListenerLand();
    const fresh = island('current');
    expect(FakeWorker.instances).toHaveLength(2);
    FakeWorker.instances[1].receive({ type: 'listener-land-ready', land: fresh });
    await expect(retry).resolves.toBe(fresh);
  });

  it('honors cancellation even when geometry is already cached', async () => {
    const pending = loadListenerLand();
    FakeWorker.instances[0].receive({ type: 'listener-land-ready', land: island() });
    await pending;
    const controller = new AbortController();
    controller.abort();
    await expect(loadListenerLand(controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(FakeWorker.instances).toHaveLength(1);
  });

  it('does not cancel an independent consumer when another map is disposed', async () => {
    const controller = new AbortController();
    const first = loadListenerLand(controller.signal);
    const second = loadListenerLand();
    const rejected = expect(first).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    expect(FakeWorker.instances[0].terminate).toHaveBeenCalledOnce();
    expect(FakeWorker.instances[1].terminate).not.toHaveBeenCalled();
    const land = island('remaining-consumer');
    FakeWorker.instances[1].receive({ type: 'listener-land-ready', land });
    await rejected;
    await expect(second).resolves.toBe(land);
    expect(FakeWorker.instances[1].terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('loads the same local coastlines when Worker is unavailable', async () => {
    vi.stubGlobal('Worker', undefined);
    const land = await loadListenerLand();
    expectLocalCoastlines(land);
    expect(FakeWorker.instances).toHaveLength(0);
    await expect(loadListenerLand()).resolves.toBe(land);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('falls back when browser policy blocks worker construction', async () => {
    FakeWorker.constructorError = new DOMException('Worker blocked', 'SecurityError');
    expectLocalCoastlines(await loadListenerLand());
    expect(FakeWorker.instances).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('terminates the worker if posting the computation request fails', async () => {
    FakeWorker.postError = new Error('Worker message failed');
    expectLocalCoastlines(await loadListenerLand());
    expect(FakeWorker.instances[0].terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['error', 'messageerror'])('falls back after a worker %s without leaving timers running', async eventName => {
    const pending = loadListenerLand();
    const worker = FakeWorker.instances[0];
    const error = new Event(eventName, { cancelable: true });
    worker.dispatchEvent(error);
    expectLocalCoastlines(await pending);
    expect(error.defaultPrevented).toBe(true);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['unrelated message', { type: 'unrelated', land: island() }],
    ['missing geometry', { type: 'listener-land-ready' }],
    ['empty geometry', { type: 'listener-land-ready', land: { type: 'FeatureCollection', features: [] } }],
    ['null feature', { type: 'listener-land-ready', land: { type: 'FeatureCollection', features: [null] } }],
    ['non-polygon feature', { type: 'listener-land-ready', land: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] } }] } }],
  ])('uses local coastlines after an invalid worker result: %s', async (_label, data) => {
    const pending = loadListenerLand();
    const worker = FakeWorker.instances[0];
    worker.receive(data);
    expectLocalCoastlines(await pending);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('falls back after a stalled worker reaches its deadline', async () => {
    const pending = loadListenerLand();
    const worker = FakeWorker.instances[0];
    await vi.advanceTimersByTimeAsync(4999);
    expect(worker.terminate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expectLocalCoastlines(await pending);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels a pending fallback import without letting it populate the cache', async () => {
    vi.stubGlobal('Worker', undefined);
    const controller = new AbortController();
    const pending = loadListenerLand(controller.signal);
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await rejected;
    await vi.dynamicImportSettled();

    vi.stubGlobal('Worker', FakeWorker);
    const fresh = loadListenerLand();
    expect(FakeWorker.instances).toHaveLength(1);
    const land = island('after-fallback-cancel');
    FakeWorker.instances[0].receive({ type: 'listener-land-ready', land });
    await expect(fresh).resolves.toBe(land);
  });

  it('runs the actual worker protocol without touching audio playback', async () => {
    const audio = vi.fn();
    vi.stubGlobal('Audio', audio);
    const scope = new EventTarget() as EventTarget & { postMessage: ReturnType<typeof vi.fn> };
    scope.postMessage = vi.fn();
    vi.stubGlobal('self', scope);
    await import('../../src/features/radio/workers/listener-map.worker');

    scope.dispatchEvent(new MessageEvent('message', { data: 'unrelated' }));
    expect(scope.postMessage).not.toHaveBeenCalled();
    scope.dispatchEvent(new MessageEvent('message', { data: 'prepare-listener-land' }));
    expect(scope.postMessage).toHaveBeenCalledOnce();
    const response = scope.postMessage.mock.calls[0][0] as { type: string; land: Land };
    expect(response.type).toBe('listener-land-ready');
    expectLocalCoastlines(response.land);
    expect(audio).not.toHaveBeenCalled();
  });
});

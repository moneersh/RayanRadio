import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Callback = (data: unknown, success: boolean) => void;
type QueueEntry = Record<string, () => void>;
let service: typeof import('../../src/features/monetization/google-consent');
let pending: Map<string, (() => void)[]>;
let ready: Set<string>;
let tcfListener: Callback | undefined;
let gppListener: Callback | undefined;
let stops: (() => void)[];
let usStatus: number;
let mode: Record<string, unknown>;
let registrationReady: boolean;
let fc: {
  callbackQueue: { push: ReturnType<typeof vi.fn> };
  getGoogleConsentModeValues?: ReturnType<typeof vi.fn>;
  showRevocationMessage?: ReturnType<typeof vi.fn>;
  usstatesoptout: { getInitialUsStatesOptOutStatus: ReturnType<typeof vi.fn>; overrideDnsLink?: boolean };
};
let tcf: ReturnType<typeof vi.fn>;
let gpp: ReturnType<typeof vi.fn>;

function markReady(key: string) {
  ready.add(key);
  const callbacks = pending.get(key) || [];
  pending.delete(key);
  callbacks.forEach(callback => callback());
}

function ping(overrides: Record<string, unknown> = {}) {
  return {
    cmpStatus: 'loaded', signalStatus: 'ready', applicableSections: [7],
    supportedAPIs: ['7:usnat'], gppString: 'initial-google-gpp',
    parsedSections: { usnat: [{ SaleOptOut: 2, SharingOptOut: 2, TargetedAdvertisingOptOut: 2 }] },
    ...overrides,
  };
}

function emitTcf(gdprApplies: unknown = false, overrides: Record<string, unknown> = {}, success = true) {
  tcfListener?.({ listenerId: 11, cmpStatus: 'loaded', eventStatus: 'tcloaded', gdprApplies,
    tcString: 'google-cmp-consent-record', purpose: { consents: { 1: true, 3: true, 4: true } },
    vendor: { consents: { 755: true } }, ...overrides }, success);
}

function subscribe(listener = vi.fn()) {
  const stop = service.subscribeGoogleConsent(listener);
  stops.push(stop);
  return { listener, stop };
}

function settled(gdpr = false, us = 1) {
  const subscription = subscribe();
  usStatus = us;
  markReady('CONSENT_API_READY');
  emitTcf(gdpr);
  markReady('CONSENT_MODE_DATA_READY');
  markReady('INITIAL_US_STATES_OPT_OUT_DATA_READY');
  return subscription;
}

beforeEach(async () => {
  vi.resetModules();
  stops = [];
  pending = new Map();
  ready = new Set();
  usStatus = 1;
  registrationReady = true;
  tcfListener = undefined;
  gppListener = undefined;
  mode = { adStoragePurposeConsentStatus: 1, adUserDataPurposeConsentStatus: 1, adPersonalizationPurposeConsentStatus: 1 };
  fc = {
    callbackQueue: { push: vi.fn((entry: QueueEntry) => {
      for (const [key, callback] of Object.entries(entry)) {
        if (ready.has(key)) callback();
        else pending.set(key, [...pending.get(key) || [], callback]);
      }
    }) },
    getGoogleConsentModeValues: vi.fn(() => mode),
    showRevocationMessage: vi.fn(),
    usstatesoptout: { getInitialUsStatesOptOutStatus: vi.fn(() => usStatus) },
  };
  tcf = vi.fn((command: string, _version: number, callback: Callback) => {
    if (command === 'addEventListener') tcfListener = callback;
  });
  gpp = vi.fn((command: string, callback: Callback) => {
    if (command === 'addEventListener') {
      gppListener = callback;
      callback({ eventName: 'listenerRegistered', listenerId: 22, data: true,
        pingData: ping(registrationReady ? {} : { cmpStatus: 'loading', signalStatus: 'not ready' }) }, true);
    }
  });
  vi.stubGlobal('googlefc', fc);
  vi.stubGlobal('__tcfapi', tcf);
  vi.stubGlobal('__gpp', gpp);
  service = await import('../../src/features/monetization/google-consent');
});

afterEach(() => {
  stops.forEach(stop => stop());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Google Privacy & messaging consent', () => {
  it('starts closed and only registers readiness callbacks without loading scripts', () => {
    const scripts = [...document.querySelectorAll('script')];
    const { listener } = subscribe();
    expect(listener).toHaveBeenCalledWith({ canRequestAds: false, privacySettingsKind: null });
    expect(tcf).not.toHaveBeenCalled();
    expect(gpp).not.toHaveBeenCalled();
    expect(pending.size).toBe(4);
    expect([...document.querySelectorAll('script')]).toEqual(scripts);
  });

  it('creates the Google callback queue when messaging has not loaded', () => {
    vi.stubGlobal('googlefc', undefined);
    subscribe();
    expect((window as unknown as { googlefc: { callbackQueue: unknown[] } }).googlefc.callbackQueue).toHaveLength(4);
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
  });

  it('does not confuse API availability or data readiness with consent', () => {
    subscribe();
    for (const key of ['CONSENT_API_READY', 'CONSENT_MODE_DATA_READY', 'CONSENT_DATA_READY']) markReady(key);
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
    expect(tcf).toHaveBeenCalledWith('addEventListener', 2, expect.any(Function));
  });

  it('allows a settled visitor when both frameworks explicitly do not apply', () => {
    fc.getGoogleConsentModeValues = undefined;
    vi.stubGlobal('__gpp', undefined);
    settled(false, 1);
    expect(service.getGoogleConsentState()).toEqual({ canRequestAds: true, privacySettingsKind: null });
  });

  it('accepts the reduced non-GDPR TCF payload without status fields', () => {
    settled(false, 1);
    tcfListener?.({ gdprApplies: false, tcfPolicyVersion: 5, cmpId: 300, cmpVersion: 1 }, true);
    expect(service.getGoogleConsentState().canRequestAds).toBe(true);
    tcfListener?.({ gdprApplies: false, cmpStatus: 'loading' }, true);
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
  });

  it('keeps unknown or unsettled GDPR applicability closed', () => {
    settled(false, 1);
    for (const value of [undefined, null, 'false']) {
      emitTcf(false, { gdprApplies: value });
      expect(service.getGoogleConsentState().canRequestAds).toBe(false);
    }
    emitTcf(false, { eventStatus: 'cmpuishown' });
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
  });

  it('requires an independent known US initial status', () => {
    settled(false, 0);
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
    usStatus = 2;
    markReady('INITIAL_US_STATES_OPT_OUT_DATA_READY');
    // Readiness is one initial callback, not a stale-status polling mechanism.
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
  });

  it('allows known US non-opt-out only with current GPP data and a registered listener', () => {
    settled(false, 2);
    expect(service.getGoogleConsentState().canRequestAds).toBe(true);
  });

  it('blocks applicable US advertising if GPP is missing or not ready', () => {
    vi.stubGlobal('__gpp', undefined);
    const { stop } = settled(false, 2);
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
    stop();
    vi.stubGlobal('__gpp', gpp);
    registrationReady = false;
    settled(false, 2);
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
    gppListener?.({ eventName: 'signalStatus', data: 'ready', pingData: ping() }, true);
    expect(service.getGoogleConsentState().canRequestAds).toBe(true);
  });

  it('honors US opt-out and retains the Google-provided US link', () => {
    settled(false, 3);
    expect(service.getGoogleConsentState()).toEqual({ canRequestAds: false, privacySettingsKind: null });
    expect(fc.usstatesoptout.overrideDnsLink).toBeUndefined();
    expect(service.openGooglePrivacySettings()).toBe(false);
  });

  it('requires all three advertising purposes for an EU visitor', () => {
    mode.adPersonalizationPurposeConsentStatus = 3;
    settled(true, 1);
    expect(service.getGoogleConsentState()).toEqual({ canRequestAds: true, privacySettingsKind: 'eu' });
  });

  it.each([0, 2, 4, undefined])('blocks unknown, denied or unconfigured purposes (%s)', value => {
    mode.adUserDataPurposeConsentStatus = value;
    settled(true, 1);
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
  });

  it('reads fresh purpose values after each settled TCF change', () => {
    settled(true, 1);
    mode.adStoragePurposeConsentStatus = 2;
    emitTcf(true, { eventStatus: 'useractioncomplete' });
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
    mode.adStoragePurposeConsentStatus = 1;
    emitTcf(true, { eventStatus: 'useractioncomplete' });
    expect(service.getGoogleConsentState().canRequestAds).toBe(true);
    emitTcf(true, { eventStatus: 'cmpuishown' });
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
  });

  it.each([
    { purpose: { consents: { 1: false } } },
    { purpose: { consents: { 3: false } } },
    { purpose: { consents: { 4: false } } },
    { vendor: { consents: { 755: false } } },
  ])('honors a new TCF denial while Google mode still reports an old grant (%j)', denial => {
    settled(true, 1);
    expect(service.getGoogleConsentState().canRequestAds).toBe(true);
    emitTcf(true, { eventStatus: 'useractioncomplete', ...denial });
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
  });

  it.each([
    { purpose: undefined },
    { purpose: { consents: { 1: true, 3: true } } },
    { vendor: undefined },
    { vendor: { consents: {} } },
    { tcString: '' },
    { tcString: undefined },
  ])('requires positive current TCF data as well as Google mode grants (%j)', incomplete => {
    settled(true, 1);
    emitTcf(true, { eventStatus: 'useractioncomplete', ...incomplete });
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
  });

  it('blocks immediately when reopening EU settings and waits for a new decision', () => {
    const audio = vi.fn();
    vi.stubGlobal('Audio', audio);
    settled(true, 1);
    expect(service.openGooglePrivacySettings()).toBe(true);
    expect(fc.showRevocationMessage).toHaveBeenCalledOnce();
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
    emitTcf(true);
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
    emitTcf(true, { eventStatus: 'useractioncomplete' });
    expect(service.getGoogleConsentState().canRequestAds).toBe(true);
    expect(audio).not.toHaveBeenCalled();
  });

  it('keeps requests blocked if the revocation method is missing', () => {
    settled(true, 1);
    fc.showRevocationMessage = undefined;
    expect(service.openGooglePrivacySettings()).toBe(false);
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
  });

  it('invalidates the initial US snapshot after a real GPP change for this document', () => {
    const { stop } = settled(false, 2);
    gppListener?.({ eventName: 'sectionChange', data: 'usnat', pingData: ping() }, true);
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
    stop();
    settled(false, 2);
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
  });

  it('pauses on subsequent GPP processing and rejects changed snapshots', () => {
    settled(false, 2);
    gppListener?.({ eventName: 'signalStatus', data: 'not ready', pingData: ping({ signalStatus: 'not ready' }) }, true);
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
    gppListener?.({ eventName: 'signalStatus', data: 'ready', pingData: ping({ gppString: 'changed' }) }, true);
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
  });

  it.each([
    { usnat: [{ SaleOptOut: 1 }] },
    { usnat: [{ SharingOptOut: 1 }] },
    { usnat: [{ TargetedAdvertisingOptOut: 1 }] },
    { usnat: [{ SaleOptOut: 2 }, { SubsectionType: 1, Gpc: true }] },
    { usnat: [{ SaleOptOut: '2' }] },
    { usnat: [{}] },
    {},
  ])('does not authorize using a stale initial US snapshot over an explicit opt-out (%j)', parsedSections => {
    const { stop } = subscribe();
    markReady('CONSENT_API_READY');
    gppListener?.({ eventName: 'signalStatus', data: 'ready', pingData: ping({ parsedSections }) }, true);
    emitTcf(false);
    usStatus = 2;
    markReady('INITIAL_US_STATES_OPT_OUT_DATA_READY');
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
    stop();
  });

  it('fails closed when a Google API throws or a framework reports failure', () => {
    fc.getGoogleConsentModeValues = vi.fn(() => { throw new Error('CMP unavailable'); });
    settled(true, 1);
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
    gppListener?.({}, false);
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
  });

  it('deduplicates framework listeners and detaches only after the last subscriber', () => {
    const first = settled(false, 1);
    const second = subscribe();
    expect(tcf.mock.calls.filter(call => call[0] === 'addEventListener')).toHaveLength(1);
    expect(gpp.mock.calls.filter(call => call[0] === 'addEventListener')).toHaveLength(1);
    first.stop();
    expect(tcf.mock.calls.filter(call => call[0] === 'removeEventListener')).toHaveLength(0);
    second.stop();
    expect(tcf).toHaveBeenCalledWith('removeEventListener', 2, expect.any(Function), 11);
    expect(gpp).toHaveBeenCalledWith('removeEventListener', expect.any(Function), 22);
    expect(service.getGoogleConsentState().canRequestAds).toBe(false);
    second.listener.mockClear();
    emitTcf(false);
    expect(second.listener).not.toHaveBeenCalled();
  });

  it('does not invoke APIs from queued callbacks after unsubscription', () => {
    const { stop } = subscribe();
    stop();
    for (const key of [...pending.keys()]) markReady(key);
    expect(tcf).not.toHaveBeenCalled();
    expect(gpp).not.toHaveBeenCalled();
    expect(fc.usstatesoptout.getInitialUsStatesOptOutStatus).not.toHaveBeenCalled();
    expect(service.openGooglePrivacySettings()).toBe(false);
  });
});

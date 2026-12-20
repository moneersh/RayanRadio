export interface GoogleConsentState {
  canRequestAds: boolean;
  privacySettingsKind: 'eu' | 'us' | null;
}

type RecordValue = Record<string, unknown>;
type ConsentListener = (state: Readonly<GoogleConsentState>) => void;
type ApiCallback = (data: unknown, success: boolean) => void;
type TcfApi = (command: string, version: number, callback: ApiCallback, parameter?: number) => void;
type GppApi = (command: string, callback: ApiCallback, parameter?: number) => void;
type CallbackKey = 'CONSENT_API_READY' | 'CONSENT_DATA_READY' | 'CONSENT_MODE_DATA_READY' | 'INITIAL_US_STATES_OPT_OUT_DATA_READY';
interface GoogleFc {
  callbackQueue?: { push: (entry: Partial<Record<CallbackKey, () => void>>) => unknown };
  getGoogleConsentModeValues?: () => unknown;
  showRevocationMessage?: () => void;
  usstatesoptout?: { getInitialUsStatesOptOutStatus?: () => number };
}
type ConsentWindow = Window & { googlefc?: GoogleFc; __tcfapi?: TcfApi; __gpp?: GppApi };

interface Session {
  window: ConsentWindow;
  gdprApplies: boolean | null;
  tcfSettled: boolean;
  tcfAllowed: boolean;
  modeAllowed: boolean;
  modeRevision: number;
  usAllowed: boolean;
  usApplies: boolean;
  gppListening: boolean;
  gppReady: boolean;
  gppAllowsInitial: boolean;
  gppSnapshot: string | null;
  privacyPending: boolean;
  failed: boolean;
  tcfApi?: TcfApi;
  tcfListenerId?: number;
  gppApi?: GppApi;
  gppListenerId?: number;
}

const listeners = new Set<ConsentListener>();
const closedState: Readonly<GoogleConsentState> = Object.freeze({ canRequestAds: false, privacySettingsKind: null });
let state = closedState;
let session: Session | null = null;
// A changed US signal invalidates the initial snapshot for the rest of this
// document. A fresh page can obtain a new snapshot; never reload live radio.
let usSignalChanged = false;

const record = (value: unknown): value is RecordValue => value !== null && typeof value === 'object' && !Array.isArray(value);
const active = (current: Session) => session === current && listeners.size > 0;

function publish(current: Session) {
  if (!active(current)) return;
  const next: Readonly<GoogleConsentState> = Object.freeze({
    canRequestAds: !current.failed && !usSignalChanged && !current.privacyPending
      && current.tcfSettled && current.gdprApplies !== null
      && (current.gdprApplies === false || current.modeAllowed && current.tcfAllowed)
      && current.usAllowed && (!current.usApplies || current.gppListening && current.gppReady && current.gppAllowsInitial),
    // Google only documents custom US opt-out links for Ad Manager. AdSense
    // keeps Google's own Do Not Sell or Share link; never suppress it here.
    privacySettingsKind: current.gdprApplies === true ? 'eu' : null,
  });
  if (next.canRequestAds === state.canRequestAds && next.privacySettingsKind === state.privacySettingsKind) return;
  state = next;
  for (const listener of [...listeners]) {
    try { listener(state); } catch { /* One UI consumer cannot stop consent updates. */ }
  }
}

function fail(current: Session) {
  current.failed = true;
  publish(current);
}

function queue(current: Session, key: CallbackKey, callback: () => void): boolean {
  if (!active(current)) return false;
  try {
    const fc = current.window.googlefc ??= {};
    const callbacks = fc.callbackQueue ??= [] as Partial<Record<CallbackKey, () => void>>[];
    callbacks.push({ [key]: () => {
      if (!active(current)) return;
      try { callback(); } catch { fail(current); }
    } });
    return true;
  } catch { fail(current); return false; }
}

function refreshMode(current: Session) {
  const revision = ++current.modeRevision;
  current.modeAllowed = false;
  publish(current);
  if (!current.tcfSettled || current.gdprApplies !== true) return;
  queue(current, 'CONSENT_MODE_DATA_READY', () => {
    if (revision !== current.modeRevision || !current.tcfSettled || current.gdprApplies !== true) return;
    const mode = current.window.googlefc?.getGoogleConsentModeValues?.();
    // Funding Choices purpose enum: GRANTED=1, NOT_APPLICABLE=3. Missing,
    // UNKNOWN, DENIED and NOT_CONFIGURED deliberately do not grant permission.
    current.modeAllowed = record(mode) && [
      mode.adStoragePurposeConsentStatus,
      mode.adUserDataPurposeConsentStatus,
      mode.adPersonalizationPurposeConsentStatus,
    ].every(value => value === 1 || value === 3);
    publish(current);
  });
}

function onTcf(current: Session, data: unknown, success: boolean) {
  if (!active(current)) return;
  if (record(data) && typeof data.listenerId === 'number') current.tcfListenerId = data.listenerId;
  const valid = success === true && record(data) && typeof data.gdprApplies === 'boolean';
  current.gdprApplies = valid ? data.gdprApplies as boolean : null;
  // TCF permits a reduced non-GDPR object with neither status field. Explicit
  // loading/error/UI states still cannot authorize a request.
  current.tcfSettled = valid && (data.cmpStatus === 'loaded' || data.gdprApplies === false && data.cmpStatus === undefined)
    && (data.eventStatus === 'tcloaded' || data.eventStatus === 'useractioncomplete'
      || data.gdprApplies === false && data.eventStatus === undefined);
  const purposes = record(data) && record(data.purpose) && record(data.purpose.consents) ? data.purpose.consents : null;
  const vendors = record(data) && record(data.vendor) && record(data.vendor.consents) ? data.vendor.consents : null;
  // Positive current TCF values are required in addition to Google mode, so
  // missing data or a withdrawal cannot reuse older consent-mode grants.
  // AdSense still validates the complete TC string and remaining lawful bases.
  current.tcfAllowed = current.gdprApplies === true && record(data)
    && typeof data.tcString === 'string' && data.tcString.trim().length > 0
    && [1, 3, 4].every(id => purposes?.[id] === true) && vendors?.[755] === true;
  if (current.tcfSettled && record(data) && data.eventStatus === 'useractioncomplete') current.privacyPending = false;
  refreshMode(current);
}

function deniesUsAds(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(deniesUsAds);
  if (!record(value)) return false;
  return Object.entries(value).some(([key, field]) => key.toLowerCase() === 'gpc' && field !== false
    || key.endsWith('OptOut') && field !== 0 && field !== 2 || deniesUsAds(field));
}

function currentUsSnapshot(ping: RecordValue): boolean {
  if (!Array.isArray(ping.applicableSections) || !ping.applicableSections.length
    || !Array.isArray(ping.supportedAPIs) || !record(ping.parsedSections)) return false;
  const sections = ping.parsedSections;
  return ping.applicableSections.every(id => {
    if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) return false;
    const api = (ping.supportedAPIs as unknown[]).find(value => typeof value === 'string' && value.startsWith(`${id}:us`));
    if (typeof api !== 'string') return false;
    const data = sections[api.slice(api.indexOf(':') + 1)];
    // This is a denial safeguard over Google's initial NOT_OPTED_OUT result,
    // not a replacement CMP or a reconstruction of state-specific policies.
    return Array.isArray(data) && data.length > 0 && data.every(record)
      && data.some(section => Object.keys(section).some(key => key.endsWith('OptOut')))
      && !deniesUsAds(data);
  });
}

function onGpp(current: Session, event: unknown, success: boolean) {
  if (!active(current)) return;
  if (!success || !record(event)) { fail(current); return; }
  if (typeof event.listenerId === 'number') current.gppListenerId = event.listenerId;
  if (event.eventName === 'listenerRegistered') {
    if (event.data !== true) { fail(current); return; }
    current.gppListening = true;
  }
  if (event.eventName === 'error') { fail(current); return; }
  const ping = record(event.pingData) ? event.pingData : null;
  if (event.eventName === 'sectionChange' && (current.gppReady || current.usApplies)
    || current.gppReady && (event.eventName === 'signalStatus' && event.data !== 'ready'
    || ping?.signalStatus === 'not ready')) usSignalChanged = true;
  if (ping?.cmpStatus === 'error') { fail(current); return; }
  if (ping?.cmpStatus === 'loaded' && ping.signalStatus === 'ready') {
    const snapshot = JSON.stringify([ping.applicableSections, ping.gppString]);
    if (current.gppSnapshot !== null && current.gppSnapshot !== snapshot) usSignalChanged = true;
    current.gppSnapshot = snapshot;
    current.gppReady = true;
    current.gppAllowsInitial = currentUsSnapshot(ping);
  }
  publish(current);
}

function initialize() {
  if (session || typeof window === 'undefined') return;
  const current: Session = {
    window: window as ConsentWindow, gdprApplies: null, tcfSettled: false, tcfAllowed: false,
    modeAllowed: false, modeRevision: 0, usAllowed: false, usApplies: false,
    gppListening: false, gppReady: false, gppAllowsInitial: false, gppSnapshot: null, privacyPending: false, failed: false,
  };
  session = current;
  queue(current, 'CONSENT_API_READY', () => {
    if (!current.tcfApi && typeof current.window.__tcfapi === 'function') {
      current.tcfApi = current.window.__tcfapi;
      current.tcfApi.call(current.window, 'addEventListener', 2, (data, success) => {
        try { onTcf(current, data, success); } catch { fail(current); }
      });
    }
    if (!current.gppApi && typeof current.window.__gpp === 'function') {
      current.gppApi = current.window.__gpp;
      current.gppApi.call(current.window, 'addEventListener', (data, success) => {
        try { onGpp(current, data, success); } catch { fail(current); }
      });
    }
  });
  queue(current, 'CONSENT_MODE_DATA_READY', () => refreshMode(current));
  queue(current, 'CONSENT_DATA_READY', () => {
    // Existing framework listeners deliver subsequent choices. Only read
    // purpose values here; never treat this readiness callback as permission.
    refreshMode(current);
  });
  queue(current, 'INITIAL_US_STATES_OPT_OUT_DATA_READY', () => {
    const initial = current.window.googlefc?.usstatesoptout?.getInitialUsStatesOptOutStatus?.();
    current.usAllowed = initial === 1 || initial === 2;
    current.usApplies = initial === 2 || initial === 3;
    publish(current);
  });
}

export function getGoogleConsentState(): Readonly<GoogleConsentState> { return state; }

export function subscribeGoogleConsent(listener: ConsentListener): () => void {
  const entry: ConsentListener = value => listener(value);
  listeners.add(entry);
  try { listener(state); } catch { /* Subscription still tracks later decisions. */ }
  initialize();
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    listeners.delete(entry);
    if (listeners.size || !session) return;
    const previous = session;
    session = null;
    state = closedState;
    try {
      if (previous.tcfListenerId !== undefined) previous.tcfApi?.call(previous.window, 'removeEventListener', 2, () => {}, previous.tcfListenerId);
    } catch { /* The session is already inactive. */ }
    try {
      if (previous.gppListenerId !== undefined) previous.gppApi?.call(previous.window, 'removeEventListener', () => {}, previous.gppListenerId);
    } catch { /* The session is already inactive. */ }
  };
}

export function openGooglePrivacySettings(): boolean {
  const current = session;
  if (!current || !active(current) || state.privacySettingsKind !== 'eu') return false;
  current.privacyPending = true;
  current.modeAllowed = false;
  publish(current);
  if (typeof current.window.googlefc?.showRevocationMessage !== 'function') return false;
  return queue(current, 'CONSENT_API_READY', () => current.window.googlefc?.showRevocationMessage?.());
}

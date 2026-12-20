import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import PrivacySettings from '../../src/features/monetization/PrivacySettings.vue';
import { initializeAdvertisingPrivacy, pauseAdRequests } from '../../src/features/monetization/adsense';
import { openGooglePrivacySettings } from '../../src/features/monetization/google-consent';
import type { GoogleConsentState } from '../../src/features/monetization/google-consent';
import en from '../../src/i18n/en.json';
import ar from '../../src/i18n/ar.json';

type ConsentListener = (state: Readonly<GoogleConsentState>) => void;
let consent: GoogleConsentState;
let listener: ConsentListener | undefined;
const unsubscribe = vi.fn();

vi.mock('../../src/features/monetization/adsense', () => ({
  initializeAdvertisingPrivacy: vi.fn(),
  pauseAdRequests: vi.fn(),
}));
vi.mock('../../src/features/monetization/google-consent', () => ({
  subscribeGoogleConsent: (callback: ConsentListener) => {
    listener = callback;
    callback(consent);
    return unsubscribe;
  },
  openGooglePrivacySettings: vi.fn(),
}));

let wrapper: VueWrapper | undefined;
let initialPath: string;
const initialize = vi.mocked(initializeAdvertisingPrivacy);
const pause = vi.mocked(pauseAdRequests);
const open = vi.mocked(openGooglePrivacySettings);

async function settings(language: 'ar' | 'en' = 'en', path = '/news/heritage-story/') {
  window.history.replaceState(null, '', path);
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }],
  });
  await router.push(path);
  await router.isReady();
  const i18n = createI18n({ legacy: false, locale: language, messages: { en, ar } });
  const view = wrapper = mount(PrivacySettings, { global: { plugins: [router, i18n] } });
  return { view, router, i18n };
}

beforeEach(() => {
  vi.clearAllMocks();
  consent = { canRequestAds: false, privacySettingsKind: null };
  listener = undefined;
  initialPath = window.location.pathname + window.location.search + window.location.hash;
  open.mockReturnValue(false);
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  window.history.replaceState(null, '', initialPath);
  vi.restoreAllMocks();
});

describe('advertising privacy footer control', () => {
  it.each(['en', 'ar'] as const)('renders the %s label and reports unavailable settings honestly', async language => {
    const { view } = await settings(language);
    const copy = language === 'ar' ? ar : en;
    expect(view.get('button').text()).toBe(copy.privacy.advertising.settingsLabel);
    expect(view.get('button').attributes('type')).toBe('button');
    expect(view.find('[role="status"]').exists()).toBe(false);

    await view.get('button').trigger('click');

    expect(open).toHaveBeenCalledOnce();
    expect(view.get('[role="status"]').text()).toBe(copy.privacy.advertising.unavailableMessage);
  });

  it('updates the footer language without remounting the consent subscription', async () => {
    const { view, i18n } = await settings('en');
    await view.get('button').trigger('click');
    i18n.global.locale.value = 'ar';
    await nextTick();

    expect(view.get('button').text()).toBe(ar.privacy.advertising.settingsLabel);
    expect(view.get('[role="status"]').text()).toBe(ar.privacy.advertising.unavailableMessage);
    expect(initialize).toHaveBeenCalledOnce();
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it('clears the unavailable message when opening the Google control succeeds', async () => {
    const { view } = await settings();
    await view.get('button').trigger('click');
    expect(view.find('[role="status"]').exists()).toBe(true);
    open.mockReturnValue(true);

    await view.get('button').trigger('click');

    expect(view.find('[role="status"]').exists()).toBe(false);
  });

  it('clears a previous unavailable message when EU settings become available later', async () => {
    const { view } = await settings();
    await view.get('button').trigger('click');
    expect(view.find('[role="status"]').exists()).toBe(true);

    listener?.({ canRequestAds: false, privacySettingsKind: 'eu' });
    await nextTick();

    expect(view.find('[role="status"]').exists()).toBe(false);
    expect(pause).toHaveBeenCalled();
  });

  it('pauses advertisements on home and privacy navigation without controlling radio audio', async () => {
    consent = { canRequestAds: true, privacySettingsKind: 'eu' };
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    const audioPause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    const { view, router } = await settings();
    expect(pause).not.toHaveBeenCalled();
    expect(initialize).toHaveBeenCalledOnce();

    await view.get('button').trigger('click');
    expect(view.find('[role="status"]').exists()).toBe(true);
    for (const path of ['/', '/en/privacy-policy/']) {
      pause.mockClear();
      initialize.mockClear();
      window.history.replaceState(null, '', path);
      await router.push(path);
      await nextTick();

      expect(pause).toHaveBeenCalledOnce();
      expect(initialize).toHaveBeenCalledOnce();
      expect(view.find('[role="status"]').exists()).toBe(false);
    }
    open.mockReturnValue(true);
    await view.get('button').trigger('click');
    listener?.({ canRequestAds: false, privacySettingsKind: 'eu' });
    await nextTick();

    expect(play).not.toHaveBeenCalled();
    expect(audioPause).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
  });

  it('releases its consent subscription when the footer control unmounts', async () => {
    const { view } = await settings();
    view.unmount();
    wrapper = undefined;

    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});

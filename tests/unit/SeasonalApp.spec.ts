import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, onMounted, onUnmounted } from 'vue';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import App from '../../src/app/App.vue';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

let wrapper: VueWrapper | undefined;

async function mountApp(path = '/en/') {
  const playerMounted = vi.fn();
  const playerUnmounted = vi.fn();
  const Player = defineComponent({
    setup() {
      onMounted(playerMounted);
      onUnmounted(playerUnmounted);
      return () => h('div', { class: 'seasonal-test-player' }, 'Live player');
    },
  });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { template: '<p>Station page</p>' } }],
  });
  await router.push(path);
  await router.isReady();
  const view = wrapper = mount(App, {
    global: {
      plugins: [router, createPinia(), createI18n({ legacy: false, locale: 'ar', messages: { ar, en } })],
      stubs: { AppHeader: true, AppFooter: true, NewsroomAnnouncementBar: true, ShoutstreamPlayer: Player },
    },
  });
  await vi.dynamicImportSettled();
  await flushPromises();
  return { view, router, playerMounted, playerUnmounted };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(new Date('2026-12-30T12:00:00+03:00'));
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('seasonal theme in the application shell', () => {
  it('activates in an already-open page without replacing the player', async () => {
    vi.setSystemTime(new Date('2026-12-28T23:59:59+03:00'));
    const { view, playerMounted, playerUnmounted } = await mountApp();
    const player = view.get('.seasonal-test-player').element;
    expect(view.find('.seasonal-decorations').exists()).toBe(false);

    await vi.advanceTimersByTimeAsync(1000);
    await vi.dynamicImportSettled();
    await flushPromises();

    expect(view.find('.seasonal-decorations').exists()).toBe(true);
    expect(view.get('.seasonal-test-player').element).toBe(player);
    expect(playerMounted).toHaveBeenCalledOnce();
    expect(playerUnmounted).not.toHaveBeenCalled();
  });

  it('removes decorations at As-Suwayda midnight while keeping the same player mounted', async () => {
    vi.setSystemTime(new Date('2026-12-31T23:59:58+03:00'));
    const { view, playerMounted, playerUnmounted } = await mountApp();
    const player = view.get('.seasonal-test-player').element;
    expect(view.find('.seasonal-decorations').exists()).toBe(true);
    expect(view.find('.seasonal-countdown').exists()).toBe(true);

    await vi.advanceTimersByTimeAsync(2000);
    await flushPromises();

    expect(view.find('.seasonal-decorations').exists()).toBe(false);
    expect(view.get('.seasonal-test-player').element).toBe(player);
    expect(playerMounted).toHaveBeenCalledOnce();
    expect(playerUnmounted).not.toHaveBeenCalled();
  });

  it('updates countdown language with the route without replacing the player', async () => {
    const { view, router, playerMounted, playerUnmounted } = await mountApp();
    const player = view.get('.seasonal-test-player').element;
    const englishCountdown = view.get('.seasonal-countdown').text();
    expect(view.get('.seasonal-countdown').attributes('dir')).toBe('ltr');
    expect(view.get('.countdown-zone').text()).toBe('As-Suwayda time');
    expect(view.findAll('.countdown-value').map(unit => unit.text())).toEqual(['01', '12', '00', '00']);
    expect(view.get('[role="timer"]').attributes('aria-live')).toBe('off');
    expect(view.get('[role="timer"]').attributes('aria-label')).toContain('As-Suwayda time');
    expect(view.find('button[aria-label="Hide seasonal decorations"]').exists()).toBe(true);

    await router.push('/');
    await flushPromises();

    expect(view.find('button[aria-label="إخفاء الزينة الموسمية"]').exists()).toBe(true);
    expect(view.get('.seasonal-countdown').attributes('dir')).toBe('rtl');
    expect(view.get('.seasonal-countdown').attributes('lang')).toBe('ar');
    expect(view.get('.countdown-zone').text()).toBe('بتوقيت السويداء');
    expect(view.get('[role="timer"]').attributes('aria-label')).toContain('بتوقيت السويداء');
    expect(view.get('.seasonal-countdown').text()).not.toBe(englishCountdown);
    expect(view.get('.seasonal-test-player').element).toBe(player);
    expect(playerMounted).toHaveBeenCalledOnce();
    expect(playerUnmounted).not.toHaveBeenCalled();
  });

  it('hides all decorations across a locale change while preserving the player', async () => {
    const { view, router, playerMounted, playerUnmounted } = await mountApp();
    const player = view.get('.seasonal-test-player').element;
    for (const selector of ['.seasonal-snow', '.festive-lights', '.seasonal-countdown']) {
      expect(view.find(selector).exists()).toBe(true);
    }

    await view.get('button[aria-label="Hide seasonal decorations"]').trigger('click');

    for (const selector of ['.seasonal-decorations', '.seasonal-snow', '.festive-lights', '.seasonal-countdown']) {
      expect(view.find(selector).exists()).toBe(false);
    }
    await router.push('/');
    await flushPromises();

    expect(view.find('.seasonal-decorations').exists()).toBe(false);
    expect(view.get('.seasonal-test-player').element).toBe(player);
    expect(playerMounted).toHaveBeenCalledOnce();
    expect(playerUnmounted).not.toHaveBeenCalled();
  });

  it.each(['/careers/presenter/apply/', '/en/careers/success/'])(
    'keeps the private recruitment page %s free of decorations', async path => {
      const { view, playerMounted } = await mountApp(path);

      expect(view.find('.seasonal-decorations').exists()).toBe(false);
      expect(view.find('.seasonal-countdown').exists()).toBe(false);
      expect(playerMounted).not.toHaveBeenCalled();
    },
  );

  it('shows the normal application when opened after expiration', async () => {
    vi.setSystemTime(new Date('2027-01-01T00:00:00+03:00'));
    const { view, playerMounted } = await mountApp();

    expect(view.find('.seasonal-decorations').exists()).toBe(false);
    expect(view.find('.seasonal-countdown').exists()).toBe(false);
    expect(playerMounted).toHaveBeenCalledOnce();
  });
});

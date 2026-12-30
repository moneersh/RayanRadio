import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import Privacy from '../../src/pages/privacy-policy/main.vue';
import en from '../../src/i18n/en.json';
import ar from '../../src/i18n/ar.json';

vi.mock('../../src/composables/useSeo', () => ({ useSeo: vi.fn() }));
vi.mock('../../src/composables/useRandomBackground', () => ({ useRandomBackground: () => ({ currentBackground: '' }) }));

describe('Google OAuth privacy disclosures', () => {
  it.each(['en', 'ar'] as const)('renders accessible, complete disclosures in %s', locale => {
    const messages = { en, ar };
    const i18n = createI18n({ legacy: false, locale, messages });
    function checkMessages(value: unknown, key: string) {
      if (typeof value === 'string') expect(i18n.global.t(key)).not.toBe(key);
      else if (value && typeof value === 'object') for (const [name, child] of Object.entries(value)) checkMessages(child, `${key}.${name}`);
    }
    checkMessages(messages[locale].privacy, 'privacy');
    const view = mount(Privacy, {
      global: {
        plugins: [i18n],
        stubs: { RouterLink: true, PageNavigation: true },
      },
    });
    try {
      const google = view.get('#privacy-google');
      const copy = messages[locale].privacy.googleData;
      expect(view.get('.privacy-page').attributes('dir')).toBe(locale === 'ar' ? 'rtl' : 'ltr');
      expect(view.get('a[href="#privacy-google"]').text()).toContain(copy.title);
      for (const key of ['signIn', 'contact', 'forms', 'reports', 'drive', 'storage', 'limited', 'retention', 'deletion'] as const) {
        const topic = google.get(`#privacy-google-${key}`);
        expect(topic.get('h3').text()).toBe(copy[key].title);
        expect(topic.get('p').text()).toBe(copy[key].content.replaceAll("{'@'}", '@'));
      }
      expect(google.get('a[href="https://security.google.com/settings/security/permissions"]').text()).toBe(copy.permissionsLink);
      expect(google.get('a[href="mailto:inquiries@rayanfm.net?subject=Google%20Data%20Deletion"]').text()).toBe(copy.requestLink);
      expect(google.text()).toContain('rayanfm90.2@gmail.com');
      expect(google.find('a[href="https://developers.google.com/terms/api-services-user-data-policy"]').exists()).toBe(true);
      expect(view.get('#privacy-changes').text()).toContain(messages[locale].privacy.changes.content);
      expect(view.find('#privacy-requests').exists()).toBe(true);
    } finally {
      view.unmount();
    }
  });
});

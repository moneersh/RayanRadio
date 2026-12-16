import { afterEach, describe, expect, it } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { nextTick } from 'vue';
import StaffSocialLinks from '../../src/features/staff/components/StaffSocialLinks.vue';
import type { StaffSocialLinks as Links } from '../../src/features/staff/types/staff';

const wrappers: VueWrapper[] = [];
const profiles: Links = {
  facebook: 'https://www.facebook.com/nadia.qadi',
  instagram: 'https://www.instagram.com/nadia.qadi/',
  linkedin: 'https://www.linkedin.com/in/nadia-qadi/',
  github: 'https://github.com/nadia-qadi',
  youtube: 'https://www.youtube.com/playlist?list=PLrayanepisodes',
};
const setup = (links?: Partial<Links>, locale = 'en') => {
  const i18n = createI18n({ legacy: false, locale, messages: { en: {}, ar: {} } });
  const wrapper = mount(StaffSocialLinks, { props: { name: 'Nadia Qadi', links }, global: { plugins: [i18n] } });
  wrappers.push(wrapper);
  return { wrapper, i18n };
};

afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()));

describe('staff profile social links', () => {
  it('shows five saved platforms with recognizable icons and descriptive accessible links', () => {
    const { wrapper } = setup(profiles);
    expect(wrapper.findAll('a')).toHaveLength(5);
    expect(wrapper.get('[role="group"]').attributes('aria-label')).toBe('Links for Nadia Qadi');
    for (const [platform, url] of Object.entries(profiles)) {
      const link = wrapper.get(`a[data-platform="${platform}"]`);
      expect(link.attributes('href')).toBe(url);
      expect(link.attributes('aria-label')).toContain('Nadia Qadi');
      expect(link.attributes('aria-label')).toContain('opens in a new tab');
      expect(link.attributes('target')).toBe('_blank');
      expect(link.attributes('rel')).toBe('noopener noreferrer');
      expect(link.get('svg').attributes()).toMatchObject({ 'aria-hidden': 'true', focusable: 'false' });
    }
    expect(wrapper.find('iframe').exists()).toBe(false);
  });

  it.each([undefined, {}, { facebook: '', instagram: '', linkedin: '', github: '', youtube: '' }])('does not render an empty social area for blank settings', links => {
    const { wrapper } = setup(links);
    expect(wrapper.find('.staff-social-links').exists()).toBe(false);
    expect(wrapper.findAll('a')).toHaveLength(0);
  });

  it('shows only populated links and omits unsafe or wrong-provider destinations', () => {
    const { wrapper } = setup({
      facebook: 'javascript:alert(1)',
      instagram: 'https://instagram.com.evil.example/nadia',
      linkedin: 'https://github.com/nadia-qadi',
      github: profiles.github,
      youtube: '',
    });
    expect(wrapper.findAll('a').map(link => link.attributes('data-platform'))).toEqual(['github']);
    expect(wrapper.get('a').attributes('href')).toBe(profiles.github);
  });

  it.each([
    'https://www.youtube.com/watch?v=abcdefghijk',
    'https://youtu.be/abcdefghijk',
    'https://www.youtube.com/playlist?list=PLrayanepisodes',
    'https://www.youtube.com/@RayanFMRadio',
  ])('links to YouTube episodes or collections without embedding a player: %s', youtube => {
    const { wrapper } = setup({ youtube });
    expect(wrapper.get('a[data-platform="youtube"]').attributes('href')).toBe(youtube);
    expect(wrapper.get('a').attributes('aria-label')).toContain('YouTube episodes');
    expect(wrapper.find('iframe').exists()).toBe(false);
  });

  it('updates labels with the profile language and removes the group when links are cleared', async () => {
    const { wrapper, i18n } = setup({ instagram: profiles.instagram });
    i18n.global.locale.value = 'ar';
    await wrapper.setProps({ name: 'نادية القاضي' });
    await nextTick();
    expect(wrapper.get('[role="group"]').attributes('aria-label')).toBe('روابط نادية القاضي');
    expect(wrapper.get('a').attributes('aria-label')).toContain('إنستغرام — نادية القاضي');
    expect(wrapper.get('a').attributes('aria-label')).toContain('يفتح في علامة تبويب جديدة');
    await wrapper.setProps({ links: { instagram: '' } });
    expect(wrapper.find('.staff-social-links').exists()).toBe(false);
  });
});

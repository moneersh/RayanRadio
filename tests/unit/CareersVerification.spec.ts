import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import RecruitmentVerification from '../../src/features/careers/components/RecruitmentVerification.vue';

const wrappers: VueWrapper[] = [];
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount());
  delete (window as Window & { turnstile?: unknown }).turnstile;
  document.querySelectorAll('script[data-recruitment-turnstile]').forEach(script => script.remove());
  vi.restoreAllMocks();
});

describe('private recruitment anti-spam widget', () => {
  it('uses the required Careers action and clears expired tokens without reading applicant inputs', async () => {
    const render = vi.fn().mockReturnValue('widget-one'), remove = vi.fn();
    Object.assign(window, { turnstile: { render, remove } });
    const wrapper = mount(RecruitmentVerification, { props: { siteKey: 'configured-public-site-key' }, global: { plugins: [createI18n({ legacy: false, locale: 'ar', messages: { ar: {}, en: {} } })] } });
    wrappers.push(wrapper); await flushPromises();
    expect(render).toHaveBeenCalledOnce();
    const options = render.mock.calls[0][1];
    expect(options).toMatchObject({ sitekey: 'configured-public-site-key', action: 'careers_apply', language: 'ar' });
    options.callback('verified-token');
    expect(wrapper.emitted('token')?.at(-1)).toEqual(['verified-token']);
    options['expired-callback']();
    expect(wrapper.emitted('token')?.at(-1)).toEqual(['']);
    wrapper.unmount(); wrappers.splice(wrappers.indexOf(wrapper), 1);
    expect(remove).toHaveBeenCalledWith('widget-one');
  });

  it('uses only the fixed Cloudflare script and exposes a retry when the script fails', async () => {
    const wrapper = mount(RecruitmentVerification, { props: { siteKey: 'configured-public-site-key' }, global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en: {} } })] } });
    wrappers.push(wrapper); await flushPromises();
    const script = document.querySelector<HTMLScriptElement>('script[data-recruitment-turnstile]')!;
    expect(script.src).toBe('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit');
    script.dispatchEvent(new Event('error')); await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('could not load');
    await wrapper.get('[role="alert"] button').trigger('click'); await flushPromises();
    const retry = document.querySelector<HTMLScriptElement>('script[data-recruitment-turnstile]')!;
    expect(retry).not.toBe(script);
    retry.dispatchEvent(new Event('error')); await flushPromises();
  });
});

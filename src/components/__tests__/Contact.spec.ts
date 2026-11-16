import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import Contact from '../../pages/Contact.vue';
import en from '../../i18n/en.json';
import ar from '../../i18n/ar.json';

vi.mock('../../composables/useSeo', () => ({ useSeo: vi.fn() }));
vi.mock('../../composables/useRandomBackground', () => ({ useRandomBackground: () => ({ currentBackground: '' }) }));
vi.mock('../../store/useSiteStore', () => ({ useSiteStore: () => ({ settings: { contact: { email: 'info@rayanfm.net', phone: '+971 55 598 6871' } } }) }));

const wrappers: VueWrapper[] = [];
const reply = (status: number, data: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => data });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  let id = 0;
  vi.stubGlobal('crypto', { randomUUID: () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}` });
});
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function setup(post = vi.fn().mockResolvedValue(reply(202, { success: true, reference: 'RFM-2026-12345' })), locale = 'en', challenge = vi.fn().mockResolvedValue(reply(200, { token: 'signed-challenge-token' }))) {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => url === '/api/contact/challenge' ? challenge() : post(url, init));
  vi.stubGlobal('fetch', fetchMock);
  const wrapper = mount(Contact, { global: { plugins: [createI18n({ legacy: false, locale, messages: { en, ar } })], stubs: { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } } });
  wrappers.push(wrapper);
  await flushPromises();
  await vi.advanceTimersByTimeAsync(2200);
  return { wrapper, post, fetchMock };
}

async function fill(wrapper: VueWrapper, category = 'general') {
  await wrapper.get('#contact-category').setValue(category);
  await wrapper.get('#contact-name').setValue('Jane Listener');
  await wrapper.get('#contact-email').setValue('Listener@Example.com');
  await wrapper.get('#contact-message').setValue('Please tell me more about your station.');
}

async function submit(wrapper: VueWrapper) {
  await wrapper.get('form').trigger('submit');
  await flushPromises();
}

function sent(post: ReturnType<typeof vi.fn>, index = 0) {
  return JSON.parse(post.mock.calls[index][1].body);
}

describe('saved contact inquiries', () => {
  it.each(['general', 'career', 'support'])('submits the %s category to the backend and shows its saved reference', async category => {
    const { wrapper, post } = await setup();
    await fill(wrapper, category);
    await submit(wrapper);
    expect(post).toHaveBeenCalledOnce();
    expect(post.mock.calls[0][0]).toBe('/api/contact');
    expect(sent(post)).toMatchObject({ category, name: 'Jane Listener', email: 'listener@example.com', phone: '', message: 'Please tell me more about your station.', website: '', challengeToken: 'signed-challenge-token' });
    expect(sent(post).submissionId).toMatch(/^[\da-f-]{36}$/);
    expect(wrapper.get('[role="status"]').text()).toContain('RFM-2026-12345');
    expect(wrapper.get('[role="status"]').text()).toContain('five business days');
    expect(wrapper.get<HTMLInputElement>('#contact-name').element.value).toBe('');
    expect(wrapper.find('.whatsapp-button').exists()).toBe(false);
    expect(wrapper.get('#contact-privacy').text()).toContain('Google Contacts');
    expect(wrapper.get('a[href="mailto:inquiries@rayanfm.net"]').text()).toContain('inquiries@rayanfm.net');
  });

  it('preserves the submission ID and fields when retrying a lost response', async () => {
    const post = vi.fn().mockRejectedValueOnce(new Error('Network lost')).mockResolvedValueOnce(reply(200, { success: true, reference: 'RFM-RECOVERED' }));
    const { wrapper } = await setup(post);
    await fill(wrapper);
    await submit(wrapper);
    expect(wrapper.get('[role="alert"]').text()).toContain('could not confirm receipt');
    expect(wrapper.get<HTMLInputElement>('#contact-name').element.value).toBe('Jane Listener');
    await submit(wrapper);
    expect(sent(post, 0).submissionId).toBe(sent(post, 1).submissionId);
    expect(sent(post, 0)).toEqual(sent(post, 1));
    expect(wrapper.get('[role="status"]').text()).toContain('RFM-RECOVERED');
  });

  it('uses a new submission ID if the visitor edits a failed inquiry', async () => {
    const post = vi.fn().mockResolvedValue(reply(503, { error: 'Unavailable' }));
    const { wrapper } = await setup(post);
    await fill(wrapper);
    await submit(wrapper);
    await wrapper.get('#contact-message').setValue('A different question about your station.');
    await submit(wrapper);
    expect(sent(post, 0).submissionId).not.toBe(sent(post, 1).submissionId);
  });

  it.each([429, 503])('shows a clear error and retains fields after HTTP %s', async status => {
    const { wrapper } = await setup(vi.fn().mockResolvedValue(reply(status, { error: 'Request failed' })));
    await fill(wrapper);
    await submit(wrapper);
    expect(wrapper.find('[role="status"]').exists()).toBe(false);
    expect(wrapper.get('[role="alert"]').text()).toContain(status === 429 ? 'Too many submissions' : 'temporarily unavailable');
    expect(wrapper.get<HTMLInputElement>('#contact-email').element.value).toBe('Listener@Example.com');
  });

  it('does not accept a success without a saved reference', async () => {
    const { wrapper } = await setup(vi.fn().mockResolvedValue(reply(202, { success: true })));
    await fill(wrapper);
    await submit(wrapper);
    expect(wrapper.find('[role="status"]').exists()).toBe(false);
    expect(wrapper.get<HTMLInputElement>('#contact-name').element.value).toBe('Jane Listener');
  });

  it('rejects invalid fields before sending an inquiry', async () => {
    const { wrapper, post } = await setup();
    await fill(wrapper);
    await wrapper.get('#contact-name').setValue('J');
    await wrapper.get('#contact-email').setValue('bad-address');
    await wrapper.get('#contact-message').setValue('Short');
    await submit(wrapper);
    expect(post).not.toHaveBeenCalled();
    expect(wrapper.get('#contact-name').attributes('aria-invalid')).toBe('true');
    expect(wrapper.get('#contact-email').attributes('aria-invalid')).toBe('true');
    expect(wrapper.get('#contact-message').attributes('aria-invalid')).toBe('true');
  });

  it.each([
    'first..last@example.com', '.first@example.com', 'first.@example.com',
    'listener@-example.com', 'listener@example-.com', 'listener@exa_mple.com',
    `${'a'.repeat(65)}@example.com`, `listener@${'a'.repeat(64)}.com`,
  ])('rejects malformed email %s before submitting', async email => {
    const { wrapper, post } = await setup();
    await fill(wrapper);
    await wrapper.get('#contact-email').setValue(email);
    await submit(wrapper);
    expect(post).not.toHaveBeenCalled();
    expect(wrapper.get('#contact-email').attributes('aria-invalid')).toBe('true');
  });

  it.each(['call-me', '1234', '1'.repeat(41)])('rejects invalid phone %s before submitting', async phone => {
    const { wrapper, post } = await setup();
    await fill(wrapper);
    await wrapper.get('#contact-phone').setValue(phone);
    await submit(wrapper);
    expect(post).not.toHaveBeenCalled();
    expect(wrapper.get('#contact-phone').attributes('aria-invalid')).toBe('true');
  });

  it('includes an optional valid phone number in the saved inquiry', async () => {
    const { wrapper, post } = await setup();
    await fill(wrapper);
    await wrapper.get('#contact-phone').setValue('+1 (303) 555-0100');
    await submit(wrapper);
    expect(sent(post).phone).toBe('+1 (303) 555-0100');
  });

  it('refreshes the challenge after a backend validation failure', async () => {
    const { wrapper, fetchMock } = await setup(vi.fn().mockResolvedValue(reply(400, { error: 'Invalid challenge' })));
    await fill(wrapper);
    await submit(wrapper);
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/contact/challenge')).toHaveLength(2);
    expect(wrapper.get('[type="submit"]').attributes('disabled')).toBeDefined();
    await vi.advanceTimersByTimeAsync(2200);
    expect(wrapper.get('[type="submit"]').attributes('disabled')).toBeUndefined();
    expect(wrapper.get('#contact-message').element).toHaveProperty('value', 'Please tell me more about your station.');
  });

  it('allows preparing the form again after the contact service is unavailable', async () => {
    const challenge = vi.fn().mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValue(reply(200, { token: 'retry-token' }));
    const { wrapper, post } = await setup(undefined, 'en', challenge);
    expect(wrapper.get('[type="submit"]').attributes('disabled')).toBeDefined();
    expect(wrapper.get('[role="alert"]').text()).toContain('temporarily unavailable');
    await wrapper.get('.retry-button').trigger('click');
    await flushPromises();
    await vi.advanceTimersByTimeAsync(2200);
    await fill(wrapper);
    await submit(wrapper);
    expect(sent(post).challengeToken).toBe('retry-token');
  });

  it('prevents duplicate submission while a request is in progress', async () => {
    let finish!: (value: ReturnType<typeof reply>) => void;
    const post = vi.fn(() => new Promise(resolve => { finish = resolve; }));
    const { wrapper } = await setup(post);
    await fill(wrapper);
    await submit(wrapper);
    expect(wrapper.get('[type="submit"]').attributes('disabled')).toBeDefined();
    expect(wrapper.get('#contact-email').attributes('disabled')).toBeDefined();
    await submit(wrapper);
    expect(post).toHaveBeenCalledOnce();
    finish(reply(202, { success: true, reference: 'RFM-ONE-INQUIRY' }));
    await flushPromises();
    expect(wrapper.get('[role="status"]').text()).toContain('RFM-ONE-INQUIRY');
  });

  it('renders Arabic feedback and an Arabic privacy link without Google sign-in', async () => {
    const { wrapper } = await setup(undefined, 'ar');
    expect(wrapper.get('.contact-page').attributes('dir')).toBe('rtl');
    expect(wrapper.get('#contact-privacy a').attributes('href')).toBe('/privacy-policy/');
    await fill(wrapper);
    await submit(wrapper);
    expect(wrapper.get('[role="status"]').text()).toContain('خمسة أيام عمل');
    expect(wrapper.get('[role="status"] bdi').attributes('dir')).toBe('ltr');
  });
});

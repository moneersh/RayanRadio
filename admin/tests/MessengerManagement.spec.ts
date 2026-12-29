import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import MessengerManagement from '../src/MessengerManagement.vue';
import { ApiError } from '../src/api';
import type { MessengerCampaign, MessengerConnectionCheck, MessengerContact, MessengerPreview, MessengerStatus, MessengerTemplate } from '../src/messenger';

const fixtures = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../src/api', async importOriginal => ({ ...await importOriginal<typeof import('../src/api')>(), request: fixtures.request }));
const endpoint = '/api/admin/messenger';
const rules = { noticeVersion: 'test-preference-notice', topics: [{ id: 'breaking_news', label: 'الأخبار العاجلة' }, { id: 'episodes', label: 'البرامج والحلقات' }, { id: 'live', label: 'البث المباشر' }, { id: 'weekly', label: 'النشرة الأسبوعية' }], subscribeKeywords: ['START', 'اشتراك'], unsubscribeKeywords: ['STOP', 'توقف'] };
let status: MessengerStatus;
let campaigns: MessengerCampaign[];
let contacts: MessengerContact[];
let templates: MessengerTemplate[];
let preview: MessengerPreview;
let connection: MessengerConnectionCheck;
let mutationFailure: ApiError | undefined;
let wrapper: VueWrapper | undefined;
const campaign = (): MessengerCampaign => ({ id: 'campaign-1', revision: 3, name: 'Weekly programme', topic: 'weekly', status: 'draft', text: 'أخبار ريان FM لهذا الأسبوع', url: 'https://rayanfm.net/', scheduledAt: null, createdAt: '2026-12-02T12:00:00Z', counts: { pending: 0, sent: 0, skipped: 0, failed: 0, reviewRequired: 0 } });
const contact = (id = 'contact-1'): MessengerContact => ({ id, displayName: null, status: 'subscribed', topics: ['weekly'], lastInteractionAt: '2026-12-02T12:00:00Z', confirmedAt: '2026-12-02T12:00:00Z', optedOutAt: null });
beforeEach(() => {
  status = { configured: true, sendEnabled: false, pageId: '160133870515753', graphVersion: 'v27.0', dailySendLimit: 10, stats: { contacts: 1, subscribed: 1, eligible: 1, topics: { breaking_news: 0, episodes: 0, live: 0, weekly: 1 }, sentToday: 0, reviewRequired: 0 }, limitations: ['Custom delivery remains disabled until cutover.'] };
  campaigns = [campaign()]; contacts = [contact()]; templates = [{ id: 'welcome', name: 'Arabic welcome', text: 'أهلاً بكم في ريان FM', updatedAt: '2026-12-02T12:00:00Z', revision: 2 }];
  preview = { eligibleCount: 1, excludedCount: 0, windowHours: 24 }; mutationFailure = undefined;
  connection = { pageVerified: true, appSubscribed: true, requiredFieldsSubscribed: true, pageId: '160133870515753', appId: '123456789', graphVersion: 'v27.0', checkedAt: '2026-12-02T18:00:00Z' };
  fixtures.request.mockReset();
  fixtures.request.mockImplementation(async (path: string, options?: RequestInit) => {
    if (path === '/api/admin/session') return { email: 'rayanfm90.2@gmail.com', csrfToken: 'test-csrf-fresh' };
    if (options?.method) {
      if (mutationFailure) throw mutationFailure;
      const body = JSON.parse(String(options.body || '{}'));
      if (path.endsWith('/preview')) return structuredClone(preview);
      if (path === `${endpoint}/campaigns`) { const saved = { ...campaign(), ...body, id: 'campaign-new', revision: 1 }; campaigns.unshift(saved); return structuredClone(saved); }
      if (path.endsWith('/approve')) { campaigns[0] = { ...campaigns[0], status: 'scheduled', revision: 4 }; return structuredClone(campaigns[0]); }
      if (path.endsWith('/pause')) { campaigns[0].status = 'paused'; return structuredClone(campaigns[0]); }
      if (path.endsWith('/resume')) { campaigns[0].status = 'scheduled'; return structuredClone(campaigns[0]); }
      if (path.endsWith('/cancel')) { campaigns[0].status = 'cancelled'; return structuredClone(campaigns[0]); }
      if (path.includes('/templates/')) { templates[0] = { ...templates[0], text: body.text, revision: 3 }; return structuredClone(templates[0]); }
      if (options.method === 'DELETE') { contacts = []; return { deleted: true }; }
      throw new Error(`Unexpected mutation ${path}`);
    }
    if (path.endsWith('/status')) return structuredClone(status);
    if (path.endsWith('/connection')) return structuredClone(connection);
    if (path.includes('/contacts?')) return { contacts: structuredClone(contacts), nextCursor: null };
    if (path.endsWith('/campaigns')) return { campaigns: structuredClone(campaigns) };
    if (path.endsWith('/templates')) return { templates: structuredClone(templates) };
    if (path.endsWith('/rules')) return rules;
    if (path.endsWith('/audit')) return { events: [] };
    throw new Error(`Unexpected read ${path}`);
  });
});
afterEach(() => { wrapper?.unmount(); wrapper = undefined; vi.restoreAllMocks(); });
async function open() { wrapper = mount(MessengerManagement); await flushPromises(); return wrapper; }
function button(view: VueWrapper, name: string) { const item = view.findAll('button').find(candidate => candidate.text() === name); if (!item) throw new Error(`Button missing: ${name}`); return item; }
async function tab(view: VueWrapper, name: string) { await button(view, name).trigger('click'); await flushPromises(); }
const mutations = () => fixtures.request.mock.calls.filter(([, options]) => options?.method);

describe('custom Messenger management', () => {
  it('checks Meta only on request and keeps provider configuration evidence separate from delivery', async () => {
    const view = await open();
    const checks = () => fixtures.request.mock.calls.filter(([path]) => path === `${endpoint}/connection`);
    expect(checks()).toHaveLength(0);
    await button(view, 'Check Meta connection').trigger('click'); await flushPromises();
    expect(checks()).toHaveLength(1);
    expect(checks()[0][1].method).toBeUndefined();
    expect(view.findAll('.messenger-meta-badges dd').map(item => item.text())).toEqual(['Verified', 'Verified', 'Verified']);
    expect(view.text()).toContain('This checks Page identity and webhook subscriptions; message delivery is tested separately.');
    expect(view.text()).toContain('Sending disabled on the server');
    await button(view, 'Reload saved data').trigger('click'); await flushPromises();
    expect(checks()).toHaveLength(1);
    expect(mutations()).toEqual([]);
  });

  it('shows a fixed actionable Page mismatch without claiming verification or exposing provider errors', async () => {
    connection = { ...connection, pageVerified: false, appSubscribed: false, requiredFieldsSubscribed: false, error: 'messenger_connection_page_mismatch' };
    const view = await open();
    await button(view, 'Check Meta connection').trigger('click'); await flushPromises();
    expect(view.findAll('.messenger-meta-badges dd').map(item => item.text())).toEqual(['Not verified', 'Not verified', 'Not verified']);
    expect(view.get('.messenger-meta-result [role="alert"]').text()).toContain('Meta returned a different Page');
    expect(view.text()).not.toContain('messenger_connection_page_mismatch');
    expect(view.find('input[type="password"]').exists()).toBe(false);
    expect(mutations()).toEqual([]);
  });

  it('shows unavailable statistics as unknown and empty lists without sending or requesting credentials', async () => {
    status.configured = false; status.stats = null; status.pageId = null; contacts = []; campaigns = [];
    const view = await open();
    expect(view.text()).toContain('Server configuration needed');
    expect(view.findAll('.messenger-metrics dd').map(item => item.text())).toEqual(['—', '—', '—', '—', '—']);
    expect(view.find('input[type="password"]').exists()).toBe(false);
    await tab(view, 'Audience'); expect(view.text()).toContain('Audience data is unavailable');
    await tab(view, 'Campaigns'); expect(view.text()).toContain('Campaign data is unavailable');
    expect(fixtures.request.mock.calls.map(([path]) => path)).toEqual(['/api/admin/session', `${endpoint}/status`]);
    expect(button(view, 'Save campaign draft').attributes('disabled')).toBeDefined();
    expect(mutations()).toEqual([]);
  });

  it('saves an explicit campaign draft through the local API with a fresh session and CSRF', async () => {
    const view = await open(); await tab(view, 'Campaigns');
    await view.get('[name="campaign-name"]').setValue('Episode launch');
    await view.get('[name="campaign-text"]').setValue('حلقة جديدة من ريان FM');
    await view.get('[name="campaign-url"]').setValue('https://youtu.be/abcdefghijk');
    await view.get('.messenger-campaign-form').trigger('submit'); await flushPromises();
    const call = mutations().find(([path]) => path === `${endpoint}/campaigns`)!;
    expect(JSON.parse(call[1].body)).toEqual({ name: 'Episode launch', topic: 'episodes', text: 'حلقة جديدة من ريان FM', url: 'https://youtu.be/abcdefghijk' });
    expect(call[1].headers).toMatchObject({ 'X-CSRF-Token': 'test-csrf-fresh' });
    expect(view.text()).toContain('Campaign draft saved.');
    expect(mutations().some(([path]) => path.endsWith('/approve'))).toBe(false);
  });

  it('schedules campaigns in Damascus time and displays audience dates in the same zone', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-28T12:00:00.000Z'));
    const view = await open(); await tab(view, 'Campaigns');
    await view.get('[name="campaign-name"]').setValue('Midnight update');
    await view.get('[name="campaign-text"]').setValue('أخبار ريان FM');
    await view.get('[name="campaign-schedule"]').setValue('2026-12-29T00:30');
    await view.get('.messenger-campaign-form').trigger('submit'); await flushPromises();
    const call = mutations().find(([path]) => path === `${endpoint}/campaigns`)!;
    expect(JSON.parse(call[1].body).scheduledAt).toBe('2026-12-28T21:30:00.000Z');
    await tab(view, 'Audience');
    expect(view.text()).toContain('Times use As-Suwayda.');
    expect(view.text()).toContain(new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Damascus' }).format(new Date(contacts[0].lastInteractionAt!)));
  });

  it('requires a concrete recipient preview before approving the saved revision', async () => {
    const view = await open(); await tab(view, 'Campaigns');
    expect(button(view, 'Approve and schedule').attributes('disabled')).toBeDefined();
    await button(view, 'Preview recipients').trigger('click'); await flushPromises();
    expect(view.get('.messenger-recipient-preview').text()).toContain('1 eligible · 0 excluded · 24-hour window');
    expect(view.get('.messenger-message-preview').text()).toBe(campaigns[0].text);
    expect(button(view, 'Approve and schedule').attributes('disabled')).toBeUndefined();
    await button(view, 'Approve and schedule').trigger('click'); await flushPromises();
    const approval = mutations().find(([path]) => path.endsWith('/approve'))!;
    expect(JSON.parse(approval[1].body)).toEqual({ expectedRevision: 3 });
    expect(approval[1].headers).toMatchObject({ 'X-CSRF-Token': 'test-csrf-fresh' });
    expect(view.text()).toContain('Campaign approved and scheduled. Server-side sending is disabled.');
    expect(view.get('.messenger-campaign .messenger-badge').text()).toBe('scheduled');
  });

  it('keeps campaigns with no eligible recipients unapproved', async () => {
    preview = { eligibleCount: 0, excludedCount: 1, windowHours: 24 };
    const view = await open(); await tab(view, 'Campaigns');
    await button(view, 'Preview recipients').trigger('click'); await flushPromises();
    expect(button(view, 'Approve and schedule').attributes('disabled')).toBeDefined();
    expect(mutations().some(([path]) => path.endsWith('/approve'))).toBe(false);
  });

  it('invalidates a preview after a revision conflict without treating it as a CMS sign-out', async () => {
    const view = await open(); await tab(view, 'Campaigns');
    await button(view, 'Preview recipients').trigger('click'); await flushPromises();
    mutationFailure = new ApiError(409, 'messenger_revision_conflict');
    await button(view, 'Approve and schedule').trigger('click'); await flushPromises();
    expect(view.get('[role="alert"]').text()).toContain('Reload it and preview again');
    expect(button(view, 'Approve and schedule').attributes('disabled')).toBeDefined();
    expect(view.find('a[href="/api/admin/login"]').exists()).toBe(false);
  });

  it('pauses and resumes through API controls and requires concrete cancellation confirmation', async () => {
    campaigns[0].status = 'scheduled';
    const view = await open(); await tab(view, 'Campaigns');
    await button(view, 'Pause campaign').trigger('click'); await flushPromises();
    expect(campaigns[0].status).toBe('paused');
    await button(view, 'Resume campaign').trigger('click'); await flushPromises();
    expect(campaigns[0].status).toBe('scheduled');
    await button(view, 'Cancel campaign').trigger('click'); await flushPromises();
    expect(mutations().some(([path]) => path.endsWith('/cancel'))).toBe(false);
    await button(view, 'Confirm cancel campaign').trigger('click'); await flushPromises();
    expect(campaigns[0].status).toBe('cancelled');
  });

  it('saves template copy with its reviewed revision and keeps keyword rules read-only', async () => {
    const view = await open(); await tab(view, 'Templates');
    await view.get('textarea').setValue('مرحباً بكم في ريان FM');
    await view.get('form').trigger('submit'); await flushPromises();
    const call = mutations().find(([path]) => path.includes('/templates/'))!;
    expect(call[1].method).toBe('PUT');
    expect(JSON.parse(call[1].body)).toEqual({ text: 'مرحباً بكم في ريان FM', expectedRevision: 2 });
    await tab(view, 'Rules & activity');
    expect(view.text()).toContain('START · اشتراك');
    expect(view.text()).toContain('No recorded Messenger activity.');
    expect(view.find('input').exists()).toBe(false);
  });

  it('preserves an unsaved template while detecting a newer server revision', async () => {
    const view = await open(); await tab(view, 'Templates');
    await view.get('textarea').setValue('مسودة محلية لم تحفظ');
    templates[0] = { ...templates[0], revision: 3, text: 'نص جديد من جلسة أخرى' };
    await button(view, 'Reload saved data').trigger('click'); await flushPromises();
    expect(view.get('textarea').element).toHaveProperty('value', 'مسودة محلية لم تحفظ');
    expect(button(view, 'Save template').attributes('disabled')).toBeDefined();
    expect(view.get('[role="alert"]').text()).toContain('changed in another session');
    await button(view, 'Load saved version').trigger('click'); await flushPromises();
    expect(view.get('textarea').element).toHaveProperty('value', 'نص جديد من جلسة أخرى');
  });

  it('requires an inline contact deletion confirmation before any destructive API request', async () => {
    const view = await open(); await tab(view, 'Audience');
    await button(view, 'Delete contact').trigger('click'); await flushPromises();
    expect(mutations()).toEqual([]);
    await button(view, 'Confirm delete contact').trigger('click'); await flushPromises();
    const call = mutations().find(([, options]) => options.method === 'DELETE')!;
    expect(call[0]).toBe(`${endpoint}/contacts/contact-1`);
    expect(call[1].headers).toMatchObject({ 'X-CSRF-Token': 'test-csrf-fresh' });
    expect(view.text()).toContain('No contacts have been collected');
  });

  it('blocks unsafe campaign links locally and preserves the draft for correction', async () => {
    const view = await open(); await tab(view, 'Campaigns');
    await view.get('[name="campaign-name"]').setValue('Unsafe link');
    await view.get('[name="campaign-text"]').setValue('رسالة');
    await view.get('[name="campaign-url"]').setValue('https://rayanfm.net.attacker.test/');
    await view.get('.messenger-campaign-form').trigger('submit'); await flushPromises();
    expect(view.get('[role="alert"]').text()).toContain('Rayan FM or YouTube HTTPS link');
    expect(view.get('[name="campaign-name"]').element).toHaveProperty('value', 'Unsafe link');
    expect(mutations()).toEqual([]);
  });

  it('blocks a message and allowed link whose combined send payload exceeds 2000 characters', async () => {
    const view = await open(); await tab(view, 'Campaigns');
    await view.get('[name="campaign-name"]').setValue('Long campaign');
    await view.get('[name="campaign-text"]').setValue('ا'.repeat(1800));
    await view.get('[name="campaign-url"]').setValue(`https://rayanfm.net/${'a'.repeat(300)}`);
    expect(view.get('[name="campaign-url"]').attributes('maxlength')).toBe('500');
    expect(button(view, 'Save campaign draft').attributes('disabled')).toBeDefined();
    expect(view.text()).toContain('Shorten the message or link');
    await view.get('.messenger-campaign-form').trigger('submit'); await flushPromises();
    expect(view.text()).toContain('message and link together must fit within 2000 characters');
    expect(mutations()).toEqual([]);
  });
});

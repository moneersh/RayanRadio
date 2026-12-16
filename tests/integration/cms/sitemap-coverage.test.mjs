import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderProgramsPublic } from '../../../server/cms/programs-public.mjs';
import { careersSitemap } from '../../../server/cms/hr/public.mjs';
import { staffProfilePath } from '../../../shared/staff-profile.mjs';
import { CORE_INDEXABLE_PATHS } from '../../../shared/indexable-pages.mjs';

const origin = 'https://rayanfm.net';
const updatedAt = '2026-01-01T12:00:00.000Z';
const program = { id: '1', slug: 'current-program', isActive: true, updatedAt, image: '/media/program.webp' };
const opportunity = { slug: 'current-opportunity', updated_at: updatedAt };
const member = { id: '1', active: true, nameEn: 'Current Presenter', nameAr: 'مقدم البرامج', updatedAt };
const options = {
  contentStore: {
    publicData: async () => ({ metadata: { lastUpdated: updatedAt }, members: [member, { ...member, id: '2', nameEn: 'Hidden Presenter', active: false }] }),
    publicChairman: async () => ({ updated_at: updatedAt }),
  },
  hrStore: { publicList: async () => [opportunity], publicUpdatedAt: async () => updatedAt },
};
const programsStore = { data: async () => ({ programs: [program], page: { updatedAt }, updatedAt }) };
const read = async path => {
  const response = await renderProgramsPublic(new globalThis.Request(origin + path), {}, programsStore, options);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /application\/xml/);
  return new JSDOM(await response.text(), { contentType: 'application/xml' }).window.document;
};
const urls = document => [...document.querySelectorAll('url > loc')].map(loc => loc.textContent);

test('live main sitemap covers every static page and all published CMS detail URLs in both languages', async () => {
  const map = await read('/sitemap.xml');
  const expected = CORE_INDEXABLE_PATHS.flatMap(route => {
    const path = route === '/' ? '/' : route + '/';
    return [origin + path, origin + '/en' + path];
  });
  expected.push(origin + '/news/', origin + '/news/?lang=en');
  for (const locale of ['ar', 'en']) {
    const prefix = locale === 'en' ? '/en' : '';
    expected.push(origin + prefix + '/programs/current-program/', origin + prefix + '/careers/current-opportunity/', origin + staffProfilePath(member, locale));
  }
  assert.deepEqual(urls(map).sort(), expected.sort());
  for (const path of ['/live/', '/en/live/']) {
    const entry = [...map.querySelectorAll('url')].find(url => url.querySelector('loc').textContent === origin + path);
    assert.ok(entry);
    assert.deepEqual(Object.fromEntries([...entry.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link')].map(link => [link.getAttribute('hreflang'), link.getAttribute('href')])), { ar: origin + '/live/', en: origin + '/en/live/', 'x-default': origin + '/live/' });
  }
  const programMap = await read('/programs-sitemap.xml');
  assert.deepEqual(urls(programMap).sort(), [origin + '/en/programs/current-program/', origin + '/programs/current-program/']);
  const careersMap = new JSDOM(careersSitemap([opportunity], updatedAt), { contentType: 'application/xml' }).window.document;
  assert.equal(urls(careersMap).length, 4);
  assert.ok(urls(careersMap).every(url => urls(map).includes(url)));
});

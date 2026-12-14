import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { staffProfilePath } from '../../../shared/staff-profile.mjs';
import { teamDirectoryPath } from '../../../shared/team-directory.mjs';
import { CONTENT_FEEDS, CONTENT_WEBSUB_HUB } from '../../../shared/content-discovery.mjs';
import { handleContentFeed, readContentFeedSnapshot, renderContentFeed } from '../../../server/cms/content-feeds.mjs';

const clock = Date.parse('2026-12-11T12:00:00.000Z');
const earlier = '2026-12-10T10:00:00.000Z';
const atom = 'http://www.w3.org/2005/Atom';
function fixture() {
  const state = {
    page: { title: 'برامج الريان', titleEn: 'Radio programs', description: 'الأصوات والمواعيد.', descriptionEn: 'Voices and broadcast times.', note: 'الاستماع المباشر.', noteEn: 'Listen live.', updatedAt: earlier, private_note: 'PRIVATE_PAGE' },
    programs: [{ slug: 'current-program', isActive: true, title: 'برنامج & المجتمع', titleEn: 'Program & community', description: 'حوار ثقافي.', descriptionEn: 'A cultural conversation.', host: 'مذيع الريان', hostEn: 'Rayan presenter', schedule: 'كل يوم خميس', scheduleEn: 'Every Thursday', updatedAt: earlier, created_by: 'PRIVATE_EDITOR', secret: 'PRIVATE_PROGRAM' },
      { slug: 'inactive-program', isActive: false, title: 'PRIVATE_INACTIVE', updatedAt: earlier }],
    opportunities: [{ slug: 'current-position', status: 'published', title: 'Radio opportunity', title_ar: 'فرصة إذاعية', description: '<p>Join our <strong>public</strong> team.</p>', description_ar: '<p>انضم إلى فريق الإذاعة.</p>', updated_at: earlier, published_at: earlier, application_deadline: '2099-01-01T00:00:00.000Z', applicant_name: 'PRIVATE_APPLICANT', cover_letter: 'PRIVATE_LETTER' },
      { slug: 'draft-position', status: 'draft', title: 'PRIVATE_DRAFT' },
      { slug: 'closed-position', status: 'closed', title: 'PRIVATE_CLOSED' },
      { slug: 'expired-position', status: 'published', title: 'PRIVATE_EXPIRED', application_deadline: '2020-01-01T00:00:00.000Z' }],
    updatedAt: earlier, careersUpdatedAt: earlier,
  };
  const calls = [];
  const programs = { async data(options) { calls.push(['programs', options]); return { programs: state.programs, page: state.page, updatedAt: state.updatedAt }; } };
  const hr = { async publicList() { calls.push(['opportunities']); return state.opportunities; }, async publicUpdatedAt() { calls.push(['careers-date']); return state.careersUpdatedAt; } };
  const read = (url = CONTENT_FEEDS.ar, init, now = clock) => handleContentFeed(new Request(url, init), programs, hr, { now: () => now });
  return { state, calls, programs, hr, read };
}
const documentOf = async response => new JSDOM(await response.text(), { contentType: 'application/xml' }).window.document;

test('public Programs and Careers snapshot uses only the three public providers once for both languages', async () => {
  const f = fixture();
  const snapshot = await readContentFeedSnapshot(f.programs, f.hr, { now: () => clock });
  for (const locale of ['ar', 'en']) assert.equal(renderContentFeed(new Request(CONTENT_FEEDS[locale]), snapshot, { now: () => clock }).status, 200);
  assert.deepEqual(f.calls, [['programs', { publicOnly: true, origin: 'https://rayanfm.net' }], ['opportunities'], ['careers-date']]);
  assert.doesNotMatch(JSON.stringify(snapshot), /PRIVATE_|applicant_name|cover_letter|created_by/);
});

test('Arabic and English RSS contain canonical directories and public details with saved dates and reciprocal self/hub links', async () => {
  const f = fixture();
  for (const locale of ['ar', 'en']) {
    const r = await f.read(CONTENT_FEEDS[locale]);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('Content-Type'), /^application\/rss\+xml/);
    assert.equal(r.headers.get('Content-Language'), locale);
    assert.doesNotMatch(r.headers.get('X-Robots-Tag') || '', /noindex/i);
    assert.ok(r.headers.get('Link').includes(`<${CONTENT_WEBSUB_HUB}>; rel="hub"`));
    const d = await documentOf(r), prefix = locale === 'en' ? '/en' : '';
    assert.equal(d.querySelector('parsererror'), null);
    assert.equal(d.querySelector('channel > language').textContent, locale);
    const links = [...d.querySelectorAll('item > link')].map(x => x.textContent);
    assert.deepEqual(links, [`https://rayanfm.net${prefix}/programs/`, `https://rayanfm.net${prefix}/careers/`, `https://rayanfm.net${prefix}/programs/current-program/`, `https://rayanfm.net${prefix}/careers/current-position/`]);
    const atomLinks = [...d.getElementsByTagNameNS(atom, 'link')];
    assert.equal(atomLinks.find(x => x.getAttribute('rel') === 'self').getAttribute('href'), CONTENT_FEEDS[locale]);
    assert.equal(atomLinks.find(x => x.getAttribute('rel') === 'hub').getAttribute('href'), CONTENT_WEBSUB_HUB);
    assert.ok([...d.querySelectorAll('item > pubDate')].every(x => Date.parse(x.textContent) === Date.parse(earlier)));
    assert.ok([...d.getElementsByTagNameNS(atom, 'updated')].every(x => x.textContent === earlier));
    assert.ok(d.querySelectorAll('item')[2].textContent.includes(locale === 'en' ? 'Program & community' : 'برنامج & المجتمع'));
    assert.ok(d.querySelectorAll('item')[3].textContent.includes(locale === 'en' ? 'Join our public team.' : 'انضم إلى فريق الإذاعة.'));
    assert.doesNotMatch(d.documentElement.outerHTML, /PRIVATE_|\/apply\/|\/success\/|api\/admin/);
  }
});

test('unchanged editorial content has identical RSS bytes when the request clock changes', async () => {
  const f = fixture();
  const first = await (await f.read()).text();
  assert.equal(await (await f.read(CONTENT_FEEDS.ar, {}, clock + 60000)).text(), first);
  assert.doesNotMatch(first, /2026-12-11T12:0/);
});

test('program Markdown becomes readable RSS descriptions while saved dates and link destinations remain intact', async () => {
  const f = fixture();
  f.state.page.descriptionEn = '## Radio programs\n\n**Meet the presenters.**';
  f.state.page.noteEn = 'Read [the guide](https://rayanfm.net/programs/).';
  f.state.programs[0].descriptionEn = '## Community\n\n- **Culture**\n- [Listen](https://rayanfm.net/)';
  const document = await documentOf(await f.read(CONTENT_FEEDS.en));
  const directory = document.querySelectorAll('item')[0].querySelector('description').textContent;
  const program = document.querySelectorAll('item')[2].querySelector('description').textContent;
  assert.equal(directory, 'Radio programs Meet the presenters. Read the guide (https://rayanfm.net/programs/).');
  assert.equal(program, 'Community Culture Listen (https://rayanfm.net/) Rayan presenter Every Thursday');
  assert.ok([...document.querySelectorAll('item > pubDate')].every(date => Date.parse(date.textContent) === Date.parse(earlier)));
});

test('directory copy, program schedules and subsecond saved updates change feed bytes', async () => {
  const f = fixture();
  let before = await (await f.read(CONTENT_FEEDS.en)).text();
  f.state.programs[0].scheduleEn = 'Every Friday';
  let after = await (await f.read(CONTENT_FEEDS.en)).text();
  assert.notEqual(after, before); assert.ok(after.includes('Every Friday'));
  before = after;
  f.state.page.noteEn = 'Updated live broadcast information.';
  after = await (await f.read(CONTENT_FEEDS.en)).text();
  assert.notEqual(after, before); assert.ok(after.includes('Updated live broadcast information.'));
  before = after;
  f.state.programs[0].updatedAt = '2026-12-10T10:00:00.123Z';
  after = await (await f.read(CONTENT_FEEDS.en)).text();
  assert.notEqual(after, before); assert.ok(after.includes('2026-12-10T10:00:00.123Z'));
});

test('withdrawals, expiration and new public records change discovery without exposing drafts or private forms', async () => {
  const f = fixture();
  const before = await (await f.read()).text();
  f.state.programs[0].isActive = false;
  f.state.opportunities[0].application_deadline = new Date(clock + 500).toISOString();
  const expired = await (await f.read(CONTENT_FEEDS.ar, {}, clock + 1000)).text();
  assert.notEqual(expired, before);
  assert.doesNotMatch(expired, /current-program\/|current-position\//);
  f.state.opportunities.push({ slug: 'new-position', status: 'published', title_ar: 'فرصة جديدة', description_ar: 'وصف منشور.', updated_at: earlier });
  const created = await (await f.read()).text();
  assert.ok(created.includes('/careers/new-position/'));
  assert.doesNotMatch(created, /PRIVATE_|\/apply\/|\/success\//);
});

test('unsafe text is escaped and private extra columns never enter public RSS', async () => {
  const f = fixture();
  f.state.page.title = '</title><script>bad()</script>&';
  f.state.programs[0].description = 'A <script>bad()</script> & public conversation.';
  const r = await f.read(); assert.equal(r.status, 200);
  const d = await documentOf(r);
  assert.equal(d.querySelector('script'), null);
  assert.equal(d.querySelector('parsererror'), null);
  assert.doesNotMatch(d.documentElement.outerHTML, /PRIVATE_|created_by|applicant_name|cover_letter/);
});

test('unsupported hosts, methods, paths, and query parameters fail before any source read', async () => {
  const f = fixture();
  for (const [url, method, status] of [
    ['https://admin.rayanfm.net/content-updates.xml', 'GET', 404],
    ['https://rayanfm.net/not-a-feed.xml', 'GET', 404],
    [CONTENT_FEEDS.ar, 'POST', 405],
    [CONTENT_FEEDS.ar + '?lang=fr', 'GET', 400],
    [CONTENT_FEEDS.en + '&lang=en', 'GET', 400],
    [CONTENT_FEEDS.ar + '?email=private@example.com', 'GET', 400],
  ]) {
    const r = await f.read(url, { method }); assert.equal(r.status, status);
    assert.match(r.headers.get('X-Robots-Tag'), /noindex/);
    assert.doesNotMatch(await r.text(), /private@example/);
  }
  assert.equal(f.calls.length, 0);
});

test('www and explicit Arabic aliases permanently redirect to the canonical topic without source reads', async () => {
  const f = fixture();
  for (const [url, location] of [['https://www.rayanfm.net/content-updates.xml?lang=en', CONTENT_FEEDS.en], [CONTENT_FEEDS.ar + '?lang=ar', CONTENT_FEEDS.ar]]) {
    const r = await f.read(url);
    assert.equal(r.status, 308); assert.equal(r.headers.get('Location'), location);
  }
  assert.equal(f.calls.length, 0);
});

test('HEAD exposes the same feed headers without a body, and source failures return retryable noindex 503', async () => {
  const f = fixture();
  const head = await f.read(CONTENT_FEEDS.en, { method: 'HEAD' });
  assert.equal(head.status, 200); assert.equal(await head.text(), '');
  assert.equal(head.headers.get('Content-Language'), 'en');
  f.programs.data = async () => { throw Error('PRIVATE_STORAGE_DETAILS'); };
  const error = await f.read();
  assert.equal(error.status, 503); assert.equal(error.headers.get('Retry-After'), '60');
  assert.equal(error.headers.get('Cache-Control'), 'no-store');
  assert.match(error.headers.get('X-Robots-Tag'), /noindex/);
  assert.doesNotMatch(await error.text(), /PRIVATE_STORAGE/);
});

test('missing snapshots and private confirmation slugs cannot become empty successful feeds', async () => {
  const f = fixture();
  f.programs.data = async () => null;
  assert.equal((await f.read()).status, 503);
  const other = fixture();
  other.state.opportunities[0].slug = 'success';
  assert.equal((await other.read()).status, 503);
});

test('unknown or future dates are omitted instead of assigning the request time', async () => {
  const f = fixture();
  f.state.updatedAt = null; f.state.page.updatedAt = 'invalid'; f.state.programs[0].updatedAt = '2099-01-01T00:00:00.000Z';
  f.state.careersUpdatedAt = null; f.state.opportunities[0].updated_at = null; f.state.opportunities[0].published_at = null;
  const xml = await (await f.read()).text();
  assert.doesNotMatch(xml, /pubDate|lastBuildDate|atom:updated/);
});

test('large directories include recent saved updates deterministically and keep a bounded RSS response', async () => {
  const f = fixture();
  f.state.programs = Array.from({ length: 150 }, (_, i) => ({ ...f.state.programs[0], slug: `program-${i}`, updatedAt: new Date(clock - i * 1000).toISOString(), description: 'ث'.repeat(12000), descriptionEn: 'x'.repeat(12000) }));
  const r = await f.read(); assert.equal(r.status, 200);
  const xml = await r.text(), d = new JSDOM(xml, { contentType: 'application/xml' }).window.document;
  assert.ok(new TextEncoder().encode(xml).byteLength < 1048576);
  assert.equal(d.querySelectorAll('item').length, 103);
  assert.ok(xml.includes('/programs/program-0/'));
  assert.ok(!xml.includes('/programs/program-149/'));
});

test('employee profile updates and removals enter bilingual public discovery with saved dates and no private columns', async () => {
  const f = fixture();
  const member = { id: 'Presenter_A-9', profileSlug: 'rayan_presenter', profileAliases: ['previous_presenter'], nameAr: 'مقدم الريان', nameEn: 'Rayan presenter', positionAr: 'مقدم برامج', positionEn: 'Radio presenter',
    bio: { ar: '## السيرة\n\n**خبرة إذاعية**', en: '## Biography\n\n**Radio experience**' }, updatedAt: earlier, privateNote: 'PRIVATE_NOTE', updatedBy: 'PRIVATE_EDITOR' };
  const staff = { teamInfo: { titleAr: 'فريق الريان', titleEn: 'Our radio team', descriptionAr: 'الفريق المنشور', descriptionEn: 'Published team' },
    metadata: { lastUpdated: earlier }, members: [member, { ...member, id: 'hidden-employee', active: false, nameEn: 'PRIVATE_INACTIVE' }] };
  const contentStore = { async publicData(origin) { assert.equal(origin, 'https://rayanfm.net'); return staff; } };
  const read = locale => handleContentFeed(new Request(CONTENT_FEEDS[locale]), f.programs, f.hr, { now: () => clock, contentStore });
  for (const locale of ['ar', 'en']) {
    const response = await read(locale); assert.equal(response.status, 200);
    const d = await documentOf(response);
    const directory = [...d.querySelectorAll('item')].find(item => item.querySelector('link').textContent === 'https://rayanfm.net' + teamDirectoryPath(locale));
    assert.ok(directory); assert.equal(directory.getElementsByTagNameNS(atom, 'updated')[0].textContent, earlier);
    assert.equal([...d.querySelectorAll('item')].some(item => item.querySelector('link').textContent === 'https://rayanfm.net' + (locale === 'en' ? '/en/about/' : '/about/')), false);
    const entry = [...d.querySelectorAll('item')].find(item => item.querySelector('link').textContent === 'https://rayanfm.net' + staffProfilePath(member, locale));
    assert.ok(entry); assert.equal(entry.querySelector('title').textContent, locale === 'en' ? member.nameEn : member.nameAr);
    assert.match(entry.querySelector('description').textContent, locale === 'en' ? /Radio experience/ : /خبرة إذاعية/);
    assert.equal(entry.getElementsByTagNameNS(atom, 'updated')[0].textContent, earlier);
    assert.doesNotMatch(d.documentElement.outerHTML, /PRIVATE_|hidden-employee|privateNote|updatedBy/);
    assert.doesNotMatch(d.documentElement.outerHTML, /\/team\/(?:Presenter_A-9|previous_presenter)\//);
  }
  const before = await (await read('en')).text();
  member.nameEn = 'Changed presenter'; member.profileSlug = 'changed_presenter'; member.profileAliases.push('rayan_presenter'); member.updatedAt = '2026-12-11T11:00:00.000Z'; staff.metadata.lastUpdated = member.updatedAt;
  const updated = await (await read('en')).text(); assert.notEqual(updated, before); assert.match(updated, /Changed presenter/);
  assert.ok(updated.includes('https://rayanfm.net' + staffProfilePath(member, 'en')));
  assert.doesNotMatch(updated, /\/team\/(?:Presenter_A-9|previous_presenter|rayan_presenter)\//);
  member.active = false; staff.metadata.lastUpdated = new Date(clock).toISOString();
  const removed = await (await read('en')).text(); assert.doesNotMatch(removed, /\/team\/(?:changed_presenter|rayan_presenter)\//); assert.match(removed, /2026-12-11T12:00:00.000Z/);
  assert.ok(removed.includes('https://rayanfm.net/en/team/'));
  const snapshot = await readContentFeedSnapshot(f.programs, f.hr, { now: () => clock, contentStore }); assert.doesNotMatch(JSON.stringify(snapshot), /PRIVATE_|privateNote|updatedBy/);
  contentStore.publicData = async () => { throw Error('PRIVATE_STORAGE'); };
  const failed = await read('en'); assert.equal(failed.status, 503); assert.match(failed.headers.get('X-Robots-Tag'), /noindex/);
});

test('Team directory freshness follows the latest saved public member or roster change without request-time dates', async () => {
  const f = fixture(), memberAt = '2026-12-11T11:00:00.000Z', rosterAt = '2026-12-11T11:30:00.000Z';
  const member = { id: 'staff-1', nameAr: 'مقدم الإذاعة', nameEn: 'Radio presenter', positionAr: 'مقدم', positionEn: 'Presenter', bio: { ar: '', en: '' }, updatedAt: memberAt };
  const staff = { teamInfo: {}, metadata: { lastUpdated: earlier }, members: [member, { ...member, id: 'inactive', active: false, updatedAt: new Date(clock).toISOString() }] };
  const contentStore = { async publicData() { return staff; } };
  const snapshot = () => readContentFeedSnapshot(f.programs, f.hr, { now: () => clock, contentStore });
  assert.equal((await snapshot()).staffUpdatedAt, memberAt, 'A saved public edit is fresh even if roster metadata is older');
  staff.members = []; staff.metadata.lastUpdated = rosterAt;
  assert.equal((await snapshot()).staffUpdatedAt, rosterAt, 'Removing the final member keeps a dated directory');
  staff.metadata.lastUpdated = '2099-01-01T00:00:00.000Z';
  assert.equal((await snapshot()).staffUpdatedAt, null, 'Future metadata is not presented as a real saved update');
});

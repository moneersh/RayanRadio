import { afterEach, describe, expect, it } from 'vitest';
import { staffProfilePath, staffProfileMeta, staffProfileGraph, staffProfileImage, staffSlugFromName, staffProfileMatches, assignStaffProfileSlugs, allocateStaffProfileSlug, staffProfileAliasPaths } from '../../shared/staff-profile.mjs';
import { articleMarkdownPlainText } from '../../shared/article-markdown.mjs';
import { activeStaff, indexablePaths, localizedPath, pageSeo, setPublishedStaff } from '../../src/seo/site';
import { seoMetaTags, serializeSchema } from '../../src/seo/head';
import { requirePublishedStaff, fetchPrerenderContent } from '../../src/seo/prerender-content';
import type { StaffMember } from '../../src/features/staff/types/staff';
import staffSeed from '../../deployment/cms/seed/staff.json';

const member: StaffMember = {
  id: 'Presenter_ABC-42', nameAr: 'نادية القاضي', nameEn: 'Nadia Qadi', positionAr: 'مقدمة برامج', positionEn: 'Radio presenter',
  image: '/media/nadia.webp', active: true, profileSlug: 'nadia_qadi', profileAliases: ['nadia_radio'],
  bio: { ar: '**نبذة** عن نادية.\n\n- التراث\n- المجتمع', en: '**Biography** about Nadia.\n\n- Heritage\n- Community' },
  createdAt: '2025-06-01T10:20:30+03:00', updatedAt: '2026-11-20T11:22:33.000Z',
  socialLinks: { facebook: 'https://www.facebook.com/nadia.qadi', instagram: 'https://www.instagram.com/nadia.qadi/',
    linkedin: 'https://www.linkedin.com/in/nadia-qadi/', github: '', youtube: 'https://www.youtube.com/playlist?list=PLrayanepisodes' },
};
afterEach(() => setPublishedStaff([]));

describe('published staff profile search metadata', () => {
  it('uses persisted underscore name URLs and retains strict legacy ID and former name aliases', () => {
    expect(staffProfilePath(member)).toBe('/team/nadia_qadi/');
    expect(staffProfileAliasPaths(member)).toEqual(['/team/Presenter_ABC-42/', '/team/nadia_radio/']);
    expect(staffProfileMatches(member, 'NADIA_QADI')).toBe(true);
    expect(staffProfileMatches(member, 'nadia_radio')).toBe(true);
    expect(staffProfileMatches(member, member.id)).toBe(true);
    expect(staffProfilePath(member.id, 'en')).toBe('/en/team/Presenter_ABC-42/');
    const renamed = { ...member, nameEn: 'Updated name' };
    expect(staffProfilePath(renamed)).toBe(staffProfilePath(member));
    for (const id of ['', '../private', 'a/b', 'a?x=1', '%2F', 'space id', 'a'.repeat(81)]) expect(() => staffProfilePath(id)).toThrow();
    setPublishedStaff([member]);
    expect(pageSeo('/en/team/%50resenter_ABC-42/?utm_source=test#bio', 'en').url).toBe(`https://rayanfm.net${staffProfilePath(member, 'en')}`);
    expect(localizedPath(staffProfilePath(member), 'en')).toBe(staffProfilePath(member, 'en'));
  });

  it('derives ASCII underscore names and reserves existing canonical and historical links on collisions', () => {
    expect(staffSlugFromName('  MAZEN Abu Hamdan!  ')).toBe('mazen_abu_hamdan');
    expect(staffSlugFromName('José Álvarez')).toBe('jose_alvarez');
    expect(staffSlugFromName('Ｍａｚｅｎ Abu__Hamdan')).toBe('mazen_abu_hamdan');
    expect(staffSlugFromName('نادية القاضي')).toBe('');
    const allocated = assignStaffProfileSlugs([
      { id: 'inactive', nameEn: 'Mazen Abu Hamdan', active: false },
      { id: '2', nameEn: 'Mazen Abu Hamdan', active: true },
      { id: '1', nameEn: 'Mazen Abu Hamdan', active: true },
    ]);
    expect(allocated.find(item => item.id === '1')?.profileSlug).toBe('mazen_abu_hamdan');
    expect(allocated.find(item => item.id === '2')?.profileSlug).toBe('mazen_abu_hamdan_2');
    expect(allocated.find(item => item.id === 'inactive')?.profileSlug).toBe('mazen_abu_hamdan_inactive');
    const persisted = assignStaffProfileSlugs([...allocated, { id: '0', nameEn: 'Mazen Abu Hamdan', active: true }]);
    for (const old of allocated) expect(persisted.find(item => item.id === old.id)?.profileSlug).toBe(old.profileSlug);
    expect(persisted.find(item => item.id === '0')?.profileSlug).toBe('mazen_abu_hamdan_0');
    expect(allocateStaffProfileSlug('90', 'phone-1', new Set())).toBe('member_90');
    expect(allocateStaffProfileSlug('Mazen Abu Hamdan', '2', new Set(['mazen_abu_hamdan', 'mazen_abu_hamdan_2']))).toBe('mazen_abu_hamdan_2_2');
    expect(allocateStaffProfileSlug('A'.repeat(120), 'B'.repeat(80), new Set(['a'.repeat(100)])).length).toBeLessThanOrEqual(160);
    const reserved = assignStaffProfileSlugs([{ id: '9', nameEn: 'Mazen', profileSlug: 'current_name', profileAliases: ['mazen'] }, { id: '8', nameEn: 'Mazen' }]);
    expect(reserved[0].profileAliases).toEqual(['mazen']); expect(reserved[1].profileSlug).toBe('mazen_8');
  });

  it.each(['ar', 'en'] as const)('uses the public %s content, canonical, reciprocal alternates and actual portrait', locale => {
    setPublishedStaff([member]);
    const seo = pageSeo(staffProfilePath(member), locale), helper = staffProfileMeta(member, locale);
    expect(seo).toMatchObject({ title: helper.title, description: helper.description, image: 'https://admin.rayanfm.net/media/nadia.webp', imageAlt: locale === 'en' ? member.nameEn : member.nameAr, noindex: false });
    expect(seo.description).not.toContain('**');
    expect(seo.description).toContain(locale === 'en' ? 'Biography' : 'نبذة');
    expect(seo.alternates).toEqual([
      { hreflang: 'ar', href: `https://rayanfm.net${staffProfilePath(member)}` },
      { hreflang: 'en', href: `https://rayanfm.net${staffProfilePath(member, 'en')}` },
      { hreflang: 'x-default', href: `https://rayanfm.net${staffProfilePath(member)}` },
    ]);
    expect(seoMetaTags(seo, locale)).toContainEqual({ property: 'og:type', content: 'profile' });
    const graph = JSON.parse(serializeSchema(seo.graph))['@graph'];
    const profile = graph.find((entity: Record<string, unknown>) => entity['@type'] === 'ProfilePage');
    const person = graph.find((entity: Record<string, unknown>) => entity['@type'] === 'Person');
    expect(profile.mainEntity['@id']).toBe(person['@id']);
    expect(person['@id']).toBe(`https://rayanfm.net${staffProfilePath(member.id)}#person`);
    expect(person.name).toBe(locale === 'en' ? member.nameEn : member.nameAr);
    expect(person.description).toBe(articleMarkdownPlainText(member.bio[locale]));
    expect(profile.dateCreated).toBe('2025-06-01T07:20:30.000Z');
    expect(profile.dateModified).toBe(member.updatedAt);
    expect(person.sameAs).toContain(member.socialLinks!.instagram);
    expect(person.sameAs).not.toContain(member.socialLinks!.youtube);
    expect(JSON.stringify(graph)).not.toMatch(/interactionStatistic|userInteractionCount|agentInteractionStatistic/);
  });

  it('does not invent a portrait, biography, or modification dates for a legacy sparse profile', () => {
    const sparse = { ...member, image: '', bio: { ar: '', en: '' }, createdAt: undefined, updatedAt: undefined };
    const seo = staffProfileMeta(sparse, 'en');
    expect(seo.image).toBe('https://rayanfm.net/assets/logos/rayan-preview.png');
    expect(seo.imageAlt).toBe('Rayan FM 90.2 logo');
    const [profile, person] = seo.graph;
    expect(person).not.toHaveProperty('image'); expect(person).not.toHaveProperty('description');
    expect(profile).not.toHaveProperty('dateCreated'); expect(profile).not.toHaveProperty('dateModified');
    expect(seo.description).toBe('Nadia Qadi — Radio presenter');
    expect(staffProfileGraph({ ...sparse, updatedAt: 'not a date' })[0]).not.toHaveProperty('dateModified');
    for (const image of ['javascript:alert(1)', 'https://evil.example/nadia.png', 'https://rayanfm.net/nadia.png?private=1']) expect(staffProfileImage({ image })).toBe('');
  });

  it('updates metadata when a published profile changes and removes archived profiles from indexing', () => {
    setPublishedStaff([member]);
    expect(activeStaff).toHaveLength(1);
    expect(indexablePaths).toContain('/team/nadia_qadi');
    const updated = { ...member, nameEn: 'Nadia Updated', bio: { ...member.bio, en: '**Fresh** published biography.' } };
    setPublishedStaff([updated]);
    expect(pageSeo(staffProfilePath(member), 'en').title).toContain('Nadia Updated');
    expect(pageSeo(staffProfilePath(member), 'en').description).toContain('Fresh published biography.');
    setPublishedStaff([{ ...updated, active: false }]);
    expect(activeStaff).toHaveLength(0); expect(indexablePaths).not.toContain('/team/nadia_qadi');
    expect(pageSeo(staffProfilePath(member), 'en').noindex).toBe(true);
  });

  it('blocks deployment after a failed or invalid public roster and accepts a validated empty roster', async () => {
    for (const failure of [{ body: '{}', status: 503 }, { body: '{"members":[]}', status: 200 }]) {
      const content = await fetchPrerenderContent('https://rayanfm.net', async url => String(url).endsWith('/api/staff') ? new Response(failure.body, { status: failure.status }) : new Response('{}', { status: 503 }));
      expect(content.staff).toBeUndefined();
      expect(() => requirePublishedStaff(content)).toThrow('static deployment is blocked');
    }
    const empty = { ...staffSeed, members: [], departments: [], metadata: { ...staffSeed.metadata, totalMembers: 0, departments: 0 } };
    const content = await fetchPrerenderContent('https://rayanfm.net', async url => String(url).endsWith('/api/staff') ? new Response(JSON.stringify(empty)) : new Response('{}', { status: 503 }));
    expect(requirePublishedStaff(content).members).toEqual([]);
    expect(() => requirePublishedStaff({ warnings: [] })).toThrow('static deployment is blocked');
  });
});

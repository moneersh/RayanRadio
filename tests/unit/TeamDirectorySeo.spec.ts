import { afterEach, describe, expect, it } from 'vitest';
import { TEAM_DIRECTORY_COPY, teamDirectoryMeta, teamDirectoryPath } from '../../shared/team-directory.mjs';
import { staffProfilePath } from '../../shared/staff-profile.mjs';
import { pageSeo, setPublishedStaff, indexablePaths } from '../../src/seo/site';
import type { StaffMember } from '../../src/features/staff/types/staff';

const member: StaffMember = { id: 'presenter-1', nameAr: 'المذيعة الأولى', nameEn: 'First Presenter', positionAr: 'مذيعة', positionEn: 'Presenter', image: '', bio: { ar: '', en: '' }, active: true, profileSlug: 'first_presenter', profileAliases: [] };
afterEach(() => setPublishedStaff([]));

describe('dedicated Team directory metadata', () => {
  it.each(['ar', 'en'] as const)('uses the exact %s heading and intro, reciprocal canonicals and current profile links', locale => {
    const rows = [member, { ...member, id: 'presenter-2', nameEn: 'Second Presenter', nameAr: 'المذيع الثاني', profileSlug: 'second_presenter', sortOrder: 2 }, { ...member, id: 'archived', profileSlug: 'archived_presenter', active: false }];
    setPublishedStaff(rows);
    const meta = teamDirectoryMeta(rows, locale), seo = pageSeo(teamDirectoryPath(locale), locale);
    expect(seo).toMatchObject({ title: meta.title, description: TEAM_DIRECTORY_COPY[locale].description, ogTitle: TEAM_DIRECTORY_COPY[locale].heading, url: `https://rayanfm.net${teamDirectoryPath(locale)}`, noindex: false });
    expect(indexablePaths).toContain('/team');
    expect(meta.alternates.map(link => link.href)).toEqual(['https://rayanfm.net/team/', 'https://rayanfm.net/en/team/', 'https://rayanfm.net/team/']);
    const collection = meta.graph.find(entity => entity['@type'] === 'CollectionPage');
    const list = meta.graph.find(entity => entity['@type'] === 'ItemList');
    expect(collection?.name).toBe(TEAM_DIRECTORY_COPY[locale].heading);
    expect(collection?.mainEntity).toEqual({ '@id': list?.['@id'] });
    expect(list?.numberOfItems).toBe(2);
    expect(list?.itemListElement).toEqual(rows.slice(0, 2).map((row, index) => ({ '@type': 'ListItem', position: index + 1, name: locale === 'ar' ? row.nameAr : row.nameEn, url: `https://rayanfm.net${staffProfilePath(row, locale)}` })));
    expect(JSON.stringify(meta.graph)).not.toMatch(/ProfilePage|interactionStatistic|userInteractionCount/);
  });

  it('matches the requested Arabic copy and describes a legitimately empty directory without inventing people', () => {
    expect(TEAM_DIRECTORY_COPY.ar).toEqual({ heading: 'قابل فريق العمل المميز', description: 'تعرّف على المذيعين والمحررين والمتخصصين الذين يصنعون إذاعة الريان.' });
    const meta = teamDirectoryMeta([], 'ar');
    expect(meta.graph.find(entity => entity['@type'] === 'ItemList')).toMatchObject({ numberOfItems: 0, itemListElement: [] });
    expect(meta.graph.some(entity => entity['@type'] === 'Person')).toBe(false);
    expect(meta.noindex).toBe(false);
  });

  it('reflects current CMS publication changes without changing the directory URL', () => {
    const before = teamDirectoryMeta([member], 'en');
    const nextMember = { ...member, id: 'presenter-2', nameEn: 'New Presenter', profileSlug: 'new_presenter' };
    const after = teamDirectoryMeta([member, nextMember], 'en');
    expect(after.url).toBe(before.url);
    expect(after.graph.find(entity => entity['@type'] === 'ItemList')).toMatchObject({ numberOfItems: 2 });
    expect(JSON.stringify(after.graph)).toContain('https://rayanfm.net/en/team/new_presenter/');
  });
});

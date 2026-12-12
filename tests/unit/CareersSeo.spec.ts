import { afterEach, describe, expect, it } from 'vitest';
import { activeOpportunities, indexablePaths, pageSeo, setPublishedOpportunities, SITE_URL } from '../../src/seo/site';
import { seoMetaTags, serializeSchema } from '../../src/seo/head';

const previous = [...activeOpportunities];
const opportunity = { id: 'current', slug: 'current-opportunity', title: 'Current opportunity', title_ar: 'فرصة حالية', description: '<p>Published opportunity details.</p>', description_ar: '<p>تفاصيل فرصة منشورة.</p>', status: 'published', application_deadline: '2099-01-01T00:00:00.000Z' };
afterEach(() => setPublishedOpportunities(previous));

describe('Careers search metadata', () => {
  it.each(['ar', 'en'] as const)('describes only visible open opportunities in a CollectionPage ItemList (%s)', locale => {
    setPublishedOpportunities([opportunity,
      { ...opportunity, id: 'closed', slug: 'closed-opportunity', status: 'closed' },
      { ...opportunity, id: 'expired', slug: 'expired-opportunity', application_deadline: '2020-01-01T00:00:00.000Z' },
      { ...opportunity, id: 'draft', slug: 'draft-opportunity', status: 'draft' },
    ]);
    const seo = pageSeo('/careers', locale);
    const page = seo.graph.find(item => item['@type'] === 'CollectionPage');
    const list = seo.graph.find(item => item['@type'] === 'ItemList');
    const prefix = locale === 'en' ? '/en' : '';
    expect(page?.mainEntity).toEqual({ '@id': `${SITE_URL}${prefix}/careers/#opportunities` });
    expect(list).toMatchObject({ numberOfItems: 1, itemListElement: [{ '@type': 'ListItem', position: 1,
      name: locale === 'ar' ? opportunity.title_ar : opportunity.title, url: `${SITE_URL}${prefix}/careers/current-opportunity/` }] });
    expect(serializeSchema(seo.graph)).not.toMatch(/closed-opportunity|expired-opportunity|draft-opportunity|JobPosting/);
    expect(seo.noindex).toBe(false);
  });

  it('publishes a valid empty directory without restoring closed or deleted opportunities', () => {
    setPublishedOpportunities([opportunity]);
    setPublishedOpportunities([]);
    expect(pageSeo('/careers', 'en').graph.find(item => item['@type'] === 'ItemList')).toMatchObject({ numberOfItems: 0, itemListElement: [] });
    expect(indexablePaths).not.toContain('/careers/current-opportunity');
  });

  it('uses the available Arabic title and description on English metadata when no English translation was entered', () => {
    setPublishedOpportunities([{ ...opportunity, title: '', description: '' }]);
    const seo = pageSeo('/en/careers/current-opportunity/', 'en');
    expect(seo.title).toBe('فرصة حالية | Rayan Radio FM 90.2');
    expect(seo.description).toBe('تفاصيل فرصة منشورة.');
    expect(seo.ogTitle).toBe(seo.title);
    expect(seo.ogDescription).toBe(seo.description);
    expect(seo.noindex).toBe(false);
    const directory = pageSeo('/en/careers/', 'en').graph.find(item => item['@type'] === 'ItemList');
    expect(directory?.itemListElement).toEqual([{ '@type': 'ListItem', position: 1, name: opportunity.title_ar, url: `${SITE_URL}/en/careers/current-opportunity/` }]);
  });

  it('preserves a closed opportunity title but excludes it from indexable URLs', () => {
    setPublishedOpportunities([{ ...opportunity, status: 'closed' }]);
    const seo = pageSeo('/careers/current-opportunity', 'en');
    expect(seo.title).toContain(opportunity.title);
    expect(seo.noindex).toBe(true);
    expect(indexablePaths).not.toContain('/careers/current-opportunity');
  });

  it.each(['/careers/current-opportunity/apply/', '/en/careers/current-opportunity/apply/', '/careers/success/', '/en/careers/success/'])('always marks private forms and receipts noindex, even if accidentally registered (%s)', path => {
    setPublishedOpportunities([opportunity]);
    const normalized = path.replace(/^\/en/, '').replace(/\/$/, '');
    indexablePaths.push(normalized);
    const seo = pageSeo(path + '?email=do-not-capture@example.org', path.startsWith('/en/') ? 'en' : 'ar');
    expect(seo.noindex).toBe(true);
    expect(seoMetaTags(seo, path.startsWith('/en/') ? 'en' : 'ar').find(tag => tag.name === 'robots')?.content).toContain('noindex');
    expect(serializeSchema(seo.graph)).not.toMatch(/do-not-capture|JobPosting/);
    expect(seo.url).not.toContain('?');
    setPublishedOpportunities([opportunity]);
  });
});

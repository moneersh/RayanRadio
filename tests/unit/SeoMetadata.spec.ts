import { describe, expect, it } from 'vitest';
import { pageSeo } from '../../src/seo/site';
import { seoMetaTags, serializeSchema } from '../../src/seo/head';

describe('shared search and social output', () => {
  it('keeps editorial sharing copy independent of the search snippet', () => {
    const page = {
      ...pageSeo('/', 'en'),
      title: 'Search title',
      description: 'A concise search summary.',
      ogTitle: 'A title written for sharing',
      ogDescription: 'An introduction for a shared link.',
    };
    const tags = seoMetaTags(page, 'en');
    expect(tags.find(tag => tag.name === 'description')?.content).toBe(page.description);
    expect(tags.find(tag => tag.property === 'og:title')?.content).toBe(page.ogTitle);
    expect(tags.find(tag => tag.property === 'og:description')?.content).toBe(page.ogDescription);
    expect(tags.find(tag => tag.name === 'twitter:title')?.content).toBe(page.ogTitle);
    expect(tags.find(tag => tag.name === 'twitter:description')?.content).toBe(page.ogDescription);
  });

  it('serializes literal markup safely without changing structured-data text', () => {
    const graph = [{
      '@type': 'WebPage',
      name: 'Arabic العربية < English',
      description: '</script><script>alert("example")</script> & literal < text',
    }];
    const serialized = serializeSchema(graph);
    expect(serialized).not.toContain('<');
    expect(serialized).not.toContain('</script>');
    const parsed = JSON.parse(serialized);
    expect(parsed['@context']).toBe('https://schema.org');
    expect(parsed['@graph']).toEqual(graph);
  });
});

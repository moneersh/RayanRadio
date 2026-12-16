import { describe, expect, it } from 'vitest';
import {
  buildShareLinks,
  normalizeSharePayload,
  SHARE_PLATFORMS,
} from '../../shared/share-targets.mjs';
import { shareCopyText } from '../../src/features/sharing/utils/sharePlatforms';

const article = {
  type: 'news',
  id: 'station-news',
  title: 'أخبار الريان & المجتمع',
  description: 'ملخص الخبر',
  content: 'النص الكامل للخبر.\n\nالفقرة الثانية.',
  url: 'https://rayanfm.net/news/station-news/',
  attribution: 'إذاعة الريّان 90.2',
};

describe('share targets and copy text', () => {
  it('builds direct share destinations for every supported platform', () => {
    const links = buildShareLinks(article);
    expect(Object.keys(links)).toEqual([...SHARE_PLATFORMS]);
    const encodedUrl = encodeURIComponent(article.url);
    const encodedTitle = encodeURIComponent(article.title);
    expect(links.facebook).toBe(`https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`);
    expect(links.whatsapp).toBe(`https://wa.me/?text=${encodeURIComponent(`${article.title}\n${article.url}`)}`);
    expect(links.telegram).toBe(`https://t.me/share/url?url=${encodedUrl}&text=${encodedTitle}`);
    expect(links.x).toBe(`https://x.com/intent/tweet?url=${encodedUrl}&text=${encodedTitle}`);
    expect(links.linkedin).toBe(`https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`);
    expect(links.email).toContain(`mailto:?subject=${encodedTitle}`);
    expect(links.email).toContain(encodeURIComponent(article.description));
    expect(links.email).toContain(encodedUrl);
  });

  it('supports link, headline and complete content copies with attribution', () => {
    expect(shareCopyText('link', article)).toBe(article.url);
    expect(shareCopyText('headline', article)).toBe(`${article.title}\n${article.url}`);
    expect(shareCopyText('content', article)).toBe(`${article.title}\n\n${article.content}\n\n${article.attribution}\n\n${article.url}`);
    expect(shareCopyText('content', { ...article, content: '', description: 'ملخص' }))
      .toBe(`${article.title}\n\nملخص\n\n${article.attribution}\n\n${article.url}`);
  });

  it('copies the permanent direct stream URL separately from the listening page', () => {
    expect(shareCopyText('stream', {
      ...article,
      streamUrl: 'https://rayanfm.net/stream',
    })).toBe('https://rayanfm.net/stream');
  });

  it('rejects unsafe or credential-bearing URLs and cleans payload fields', () => {
    for (const url of ['javascript:alert(1)', 'data:text/html,<script>', 'https://user:secret@rayanfm.net/news/', '', 'not a url']) {
      expect(normalizeSharePayload({ url, title: '  News  ', content: 'a'.repeat(120000) }).url).toBe('');
      expect(Object.values(buildShareLinks({ url })).every(link => link === '')).toBe(true);
    }
    const payload = normalizeSharePayload({ url: 'https://rayanfm.net/news/?lang=en', title: '  News  ', content: 'a'.repeat(120000) });
    expect(payload.url).toBe('https://rayanfm.net/news/?lang=en');
    expect(payload.title).toBe('News');
    expect(payload.content).toHaveLength(100000);
  });

  it('keeps shared links on the public website when tested through localhost or relative routes', () => {
    expect(normalizeSharePayload({ url: 'http://localhost:3000/news/?lang=en#top' }).url)
      .toBe('https://rayanfm.net/news/?lang=en#top');
    expect(normalizeSharePayload({ url: 'http://127.0.0.1:3000/team/member/' }).url)
      .toBe('https://rayanfm.net/team/member/');
    expect(normalizeSharePayload({ url: '/news/station-news/' }).url)
      .toBe('https://rayanfm.net/news/station-news/');
    expect(normalizeSharePayload({ url: 'https://rayanfm.net/news/station-news/' }).url)
      .toBe('https://rayanfm.net/news/station-news/');
  });
});

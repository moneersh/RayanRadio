import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { adsTxt, eligibleArticle, readAdSenseConfig } from '../../src/features/monetization/config';
import { isProductionAdvertisingOrigin } from '../../src/features/monetization/adsense';

const id = 'pub-1234567890123456';
const approvedConfig = {
  VITE_ADSENSE_PUBLISHER_ID: id,
  VITE_ADSENSE_NEWS_SLOT_ID: '1234567890',
  VITE_ADSENSE_ENABLED: 'true',
  VITE_ADSENSE_CMP_READY: 'true',
  VITE_ADSENSE_APPROVED_ARTICLES: 'heritage-story, community-interview',
};

describe('AdSense safety and setup', () => {
  it('defaults to verification only using the station publisher', () => {
    const config = readAdSenseConfig({});
    expect(config.enabled).toBe(false);
    expect(config.cmpReady).toBe(false);
    expect(config.slotId).toBe('2603461968');
    expect(adsTxt(config)).toBe('google.com, pub-9184248472994317, DIRECT, f08c47fec0942fa0\n');
    expect(readFileSync('public/ads.txt', 'utf8')).toBe(adsTxt(config));
    expect(eligibleArticle(config, 'heritage-story', 'Article body')).toBe(false);
  });
  it('supports site verification before advertising starts', () => {
    const config = readAdSenseConfig({ VITE_ADSENSE_PUBLISHER_ID: id });
    expect(config.publisherId).toBe('ca-' + id);
    expect(adsTxt(config)).toBe('google.com, ' + id + ', DIRECT, f08c47fec0942fa0\n');
    expect(config.enabled).toBe(false);
  });
  it('fails closed without a ready CMP, slot or reviewed article', () => {
    for (const missing of ['VITE_ADSENSE_NEWS_SLOT_ID', 'VITE_ADSENSE_CMP_READY', 'VITE_ADSENSE_APPROVED_ARTICLES']) {
      expect(() => readAdSenseConfig({ ...approvedConfig, [missing]: '' })).toThrow();
    }
    expect(() => readAdSenseConfig({ VITE_ADSENSE_PUBLISHER_ID: 'bad' })).toThrow();
    expect(() => readAdSenseConfig({ ...approvedConfig, VITE_ADSENSE_NEWS_SLOT_ID: 'bad' })).toThrow();
  });
  it('limits ads to reviewed articles with content', () => {
    const config = readAdSenseConfig(approvedConfig);
    expect(eligibleArticle(config, 'heritage-story', 'Article body')).toBe(true);
    expect(eligibleArticle(config, 'community-interview', 'Article body')).toBe(true);
    expect(eligibleArticle(config, 'unreviewed-story', 'Article body')).toBe(false);
    expect(eligibleArticle(config, 'heritage-story', ' ')).toBe(false);
  });
  it('allows ad requests only on the HTTPS production domain', () => {
    for (const url of ['https://rayanfm.net/news/story/', 'https://www.rayanfm.net/']) {
      expect(isProductionAdvertisingOrigin(new URL(url) as unknown as Location)).toBe(true);
    }
    for (const url of ['http://rayanfm.net/', 'http://localhost:3000/', 'https://admin.rayanfm.net/', 'https://preview.example.org/']) {
      expect(isProductionAdvertisingOrigin(new URL(url) as unknown as Location)).toBe(false);
    }
  });
});

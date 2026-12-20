export const STATION_ADSENSE_PUBLISHER = 'ca-pub-9184248472994317';
export const STATION_ADSENSE_NEWS_SLOT = '2603461968';

export interface AdSenseConfig {
  publisherId: string;
  slotId: string;
  enabled: boolean;
  cmpReady: boolean;
  approvedArticles: string[];
}

export function readAdSenseConfig(env: Record<string, string | boolean | undefined>): AdSenseConfig {
  const suppliedId = String(env.VITE_ADSENSE_PUBLISHER_ID || STATION_ADSENSE_PUBLISHER).trim();
  const publisherId = suppliedId.startsWith('pub-') ? 'ca-' + suppliedId : suppliedId;
  const slotId = String(env.VITE_ADSENSE_NEWS_SLOT_ID ?? STATION_ADSENSE_NEWS_SLOT).trim();
  const approvedArticles = String(env.VITE_ADSENSE_APPROVED_ARTICLES || '').split(',').map(s => s.trim()).filter(Boolean);
  const enabled = env.VITE_ADSENSE_ENABLED === 'true';
  const cmpReady = env.VITE_ADSENSE_CMP_READY === 'true';
  if (publisherId && !/^ca-pub-\d{16}$/.test(publisherId)) throw new Error('Invalid AdSense publisher ID');
  if (slotId && !/^\d{10}$/.test(slotId)) throw new Error('Invalid AdSense ad slot ID');
  if (approvedArticles.some(slug => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))) throw new Error('Invalid approved news article slug');
  if (enabled && (!publisherId || !slotId || !approvedArticles.length || !cmpReady)) {
    throw new Error('AdSense activation requires a publisher ID, ad slot, reviewed articles and a published certified CMP');
  }
  return { publisherId, slotId, approvedArticles, enabled, cmpReady };
}

export function adsTxt(config: AdSenseConfig): string {
  return config.publisherId ? `google.com, ${config.publisherId.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n` : '';
}

export function eligibleArticle(config: AdSenseConfig, slug: string, body: string): boolean {
  return config.enabled && Boolean(body.trim()) && config.approvedArticles.includes(slug);
}

import broadcastingPlatforms from './BroadcastingPlatforms.json';

const platformUrl = (id: string, field: 'url' | 'streamUrl' = 'url'): string => {
  const platform: { url?: string; streamUrl?: string } | undefined = broadcastingPlatforms.platforms.find(item => item.id === id);
  const url = platform?.[field];
  if (!url) throw new Error(`Missing ShoutStream platform ${field}: ${id}`);
  return url;
};

/** Public provider destinations shared by playback, page links, and health checks. */
export const SHOUTSTREAM_LINKS = Object.freeze({
  stream: platformUrl('local-shoutstream-player', 'streamUrl'),
  proxyStream: 'https://broadcast.shoutstream.co.uk/stream/8078',
  metadata: 'https://broadcast.shoutstream.co.uk/json/stream/8078',
  publicMetadata: 'https://admin.rayanfm.net/api/radio/metadata',
  statistics: 'https://broadcast.shoutstream.co.uk:8078/stats?sid=1&json=1',
  widgetsScript: 'https://broadcast.shoutstream.co.uk/dist/widgets.js',
  player: platformUrl('shoutstream'),
  website: 'https://shoutstream.co.uk/',
  referral: 'https://clients.shoutstream.co.uk/aff.php?aff=36',
});

/** The provider proxy is another route to this service, not a backup station. */
export function shoutstreamFallbacks(source: string): readonly string[] {
  if (source === SHOUTSTREAM_LINKS.stream) return [SHOUTSTREAM_LINKS.proxyStream];
  if (source === SHOUTSTREAM_LINKS.proxyStream) return [SHOUTSTREAM_LINKS.stream];
  return [];
}

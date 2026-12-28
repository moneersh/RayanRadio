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
  directStream: 'https://broadcast.shoutstream.co.uk:8078/stream',
  metadata: 'https://broadcast.shoutstream.co.uk/json/stream/8078',
  publicMetadata: 'https://admin.rayanfm.net/api/radio/metadata',
  statistics: 'https://broadcast.shoutstream.co.uk:8078/stats?sid=1&json=1',
  widgetsScript: 'https://broadcast.shoutstream.co.uk/dist/widgets.js',
  player: platformUrl('shoutstream'),
  website: 'https://shoutstream.co.uk/',
  referral: 'https://clients.shoutstream.co.uk/aff.php?aff=36',
});

/** Retry the selected HTTPS service; only an explicit legacy source adds a route. */
export function shoutstreamFallbacks(source: string): readonly string[] {
  if (source === SHOUTSTREAM_LINKS.directStream) return [SHOUTSTREAM_LINKS.stream];
  return [];
}

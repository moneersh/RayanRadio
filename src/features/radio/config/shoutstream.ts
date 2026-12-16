import broadcastingPlatforms from './BroadcastingPlatforms.json';

const platformUrl = (id: string): string => {
  const platform = broadcastingPlatforms.platforms.find(item => item.id === id);
  if (!platform) throw new Error(`Missing ShoutStream platform: ${id}`);
  return platform.url;
};

/** Public provider destinations shared by playback, page links, and health checks. */
export const SHOUTSTREAM_LINKS = Object.freeze({
  stream: platformUrl('local-shoutstream-player'),
  metadata: 'https://broadcast.shoutstream.co.uk/json/stream/8078',
  player: platformUrl('shoutstream'),
  website: 'https://shoutstream.co.uk/',
  referral: 'https://clients.shoutstream.co.uk/aff.php?aff=36',
});

const API_ROOT = 'https://www.googleapis.com/youtube/v3/';
const CHANNEL_HANDLE = 'RayanFMRadio';
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID = /^[A-Za-z0-9_-]{2,150}$/;
const fields = {
  channels: 'items(id,snippet(title,customUrl),contentDetails(relatedPlaylists(uploads)))',
  playlists: 'nextPageToken,items(id,snippet(channelId,title,description,publishedAt,thumbnails),contentDetails(itemCount),status(privacyStatus))',
  playlistItems: 'nextPageToken,items(id,snippet(channelId,title,description,publishedAt,position,resourceId(kind,videoId),videoOwnerChannelId,thumbnails),contentDetails(videoId,videoPublishedAt),status(privacyStatus))',
  videos: 'items(id,snippet(channelId,title,description,publishedAt,thumbnails,liveBroadcastContent),contentDetails(duration,regionRestriction,contentRating),status(privacyStatus,embeddable,uploadStatus))',
};

export class YouTubeError extends Error {
  constructor(code, { status = 503, retryable = true } = {}) {
    super(code);
    this.name = 'YouTubeError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const invalidResponse = () => new YouTubeError('youtube_invalid_response');
const invalidArgument = () => new YouTubeError('youtube_invalid_request', { status: 400, retryable: false });

function pageToken(value) {
  if (value === undefined || value === null || value === '') return null;
  // Reject control characters in opaque upstream tokens.
  // eslint-disable-next-line no-control-regex
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u001f\u007f]/.test(value)) throw invalidArgument();
  return value;
}

function listPage(data) {
  if (!object(data) || !Array.isArray(data.items) || data.items.length > 50
    || data.items.some(item => !object(item) || typeof item.id !== 'string' || !item.id || item.id.length > 1024)) throw invalidResponse();
  let nextPageToken;
  try { nextPageToken = pageToken(data.nextPageToken); }
  catch { throw invalidResponse(); }
  return { items: data.items, nextPageToken };
}

/** YouTube's ISO 8601 video durations use days and time, never calendar months. */
export function durationSeconds(value) {
  if (typeof value !== 'string' || value.length > 80) return null;
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(value);
  if (!match || !match.slice(1).some(part => part !== undefined) || (value.endsWith('T'))) return null;
  const seconds = Number(match[1] || 0) * 86400 + Number(match[2] || 0) * 3600
    + Number(match[3] || 0) * 60 + Number(match[4] || 0);
  return Number.isFinite(seconds) && seconds >= 0 && seconds <= Number.MAX_SAFE_INTEGER ? seconds : null;
}

/** Public metadata only. No OAuth or credentials from the station contact app. */
export function createYouTubeClient({ env = {}, fetchImpl = globalThis.fetch, beforeRequest = async () => {}, timeoutMs = 10000 } = {}) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || typeof beforeRequest !== 'function') throw invalidArgument();

  async function request(resource, parameters) {
    // Validate on use so serving the existing D1 cache needs no Google secret.
    const key = typeof env.YOUTUBE_API_KEY === 'string' ? env.YOUTUBE_API_KEY.trim() : '';
    // Reject control characters before constructing authentication headers.
    // eslint-disable-next-line no-control-regex
    if (!key || key.length > 512 || /[\u0000-\u001f\u007f]/.test(key)) throw new YouTubeError('youtube_not_configured', { retryable: false });
    const url = new URL(resource, API_ROOT);
    for (const [name, value] of Object.entries(parameters)) if (value !== null && value !== undefined) url.searchParams.set(name, String(value));
    url.searchParams.set('fields', fields[resource]);
    try { await beforeRequest(); }
    catch (error) {
      const code = ['quota_exhausted', 'sync_paused', 'storage_unavailable'].includes(error?.code) ? error.code : 'youtube_budget_unavailable';
      throw new YouTubeError(code);
    }
    let response;
    try {
      response = await fetchImpl(url.toString(), {
        method: 'GET', headers: { Accept: 'application/json', 'X-Goog-Api-Key': key },
        redirect: 'manual', signal: AbortSignal.timeout(timeoutMs),
      });
    } catch { throw new YouTubeError('youtube_network_error'); }
    let data;
    try { data = await response.json(); }
    catch {
      if (response.ok) throw invalidResponse();
    }
    if (!response.ok) {
      const reasons = Array.isArray(data?.error?.errors) ? data.error.errors.slice(0, 10).map(error => error?.reason) : [];
      if (response.status === 403 && reasons.some(reason => ['quotaExceeded', 'dailyLimitExceeded'].includes(reason))) {
        throw new YouTubeError('quota_exhausted', { status: 403 });
      }
      throw new YouTubeError(`youtube_http_${response.status}`, {
        status: response.status, retryable: response.status === 408 || response.status === 429 || response.status >= 500,
      });
    }
    return listPage(data);
  }

  async function resolveChannel() {
    const configuredId = env.YOUTUBE_CHANNEL_ID;
    const configuredUploadsId = env.YOUTUBE_UPLOADS_PLAYLIST_ID;
    if (configuredId !== undefined && (typeof configuredId !== 'string' || !CHANNEL_ID.test(configuredId))) throw invalidArgument();
    if (configuredUploadsId !== undefined && (typeof configuredUploadsId !== 'string' || !PLAYLIST_ID.test(configuredUploadsId))) throw invalidArgument();
    const { items } = await request('channels', { part: 'snippet,contentDetails', forHandle: CHANNEL_HANDLE, maxResults: 50 });
    if (!items.length) throw new YouTubeError('youtube_channel_not_found', { status: 404, retryable: false });
    const [channel] = items;
    const uploadsPlaylistId = channel.contentDetails?.relatedPlaylists?.uploads;
    if (items.length !== 1 || !CHANNEL_ID.test(channel.id) || typeof channel.snippet?.title !== 'string'
      || !channel.snippet.title.trim() || channel.snippet.title.length > 512
      || typeof uploadsPlaylistId !== 'string' || !PLAYLIST_ID.test(uploadsPlaylistId)) throw invalidResponse();
    if (configuredId && configuredId !== channel.id) throw new YouTubeError('youtube_channel_mismatch', { retryable: false });
    if (configuredUploadsId && configuredUploadsId !== uploadsPlaylistId) throw new YouTubeError('youtube_uploads_mismatch', { retryable: false });
    return {
      id: channel.id, handle: CHANNEL_HANDLE, title: channel.snippet.title,
      uploadsPlaylistId,
      url: `https://www.youtube.com/@${CHANNEL_HANDLE}`,
    };
  }

  async function playlistItemsPage(playlistId, token) {
    if (typeof playlistId !== 'string' || !PLAYLIST_ID.test(playlistId)) throw invalidArgument();
    return request('playlistItems', {
      part: 'snippet,contentDetails,status', playlistId, maxResults: 50, pageToken: pageToken(token),
    });
  }

  async function playlistsPage(channelId, token) {
    if (typeof channelId !== 'string' || !CHANNEL_ID.test(channelId)) throw invalidArgument();
    return request('playlists', {
      part: 'snippet,contentDetails,status', channelId, maxResults: 50, pageToken: pageToken(token),
    });
  }

  async function videos(ids) {
    if (!Array.isArray(ids) || ids.length > 50 || ids.some(id => typeof id !== 'string' || !VIDEO_ID.test(id))) throw invalidArgument();
    if (!ids.length) return [];
    const requested = new Set(ids);
    // videos.list forbids maxResults/pageToken with the id filter.
    const { items, nextPageToken } = await request('videos', { part: 'snippet,contentDetails,status', id: [...requested].join(',') });
    if (nextPageToken || items.some(item => !requested.has(item.id)) || new Set(items.map(item => item.id)).size !== items.length) throw invalidResponse();
    return items;
  }

  return { resolveChannel, uploadsPage: playlistItemsPage, playlistsPage, playlistItemsPage, videos };
}

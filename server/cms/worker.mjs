import { ADMIN_EMAIL, authenticateAccess, assertMutation, csrfToken } from './auth.mjs';
import { CmsError } from './errors.mjs';
import { CmsStore } from './store.mjs';
import { translateStaffText, usesMarkdownTranslation } from './translate.mjs';
import { createWebsiteAnalytics } from './analytics.mjs';
import { createRadioStatus } from './radio.mjs';
import { createRadioMetadata } from './radio-metadata.mjs';
import { createRadioAudience } from './radio-audience.mjs';
import { fetchRadioCountries, fetchRadioSchedule } from './radio-widget.mjs';
import { createRadioSourceStatus } from './radio-source.mjs';
import { createRadioListeners } from './radio-listeners.mjs';
import { createRadioConnection } from './radio-connection.mjs';
import { createRadioVisibility } from './radio-visibility.mjs';
import { createRadioSchedule } from './radio-schedule.mjs';
import { createRadioHistory, parseRadioHistoryQuery } from './radio-history.mjs';
import { createBroadcastMonitor, parseBroadcastRunQuery } from './broadcast-monitor.mjs';
import { createYouTubeOAuth, clearYouTubeCookie } from './youtube-oauth.mjs';
import { createYouTubeAnalytics, createYouTubeLiveAnalytics } from './youtube-analytics.mjs';
import { createFacebookAnalytics, facebookConfigurationStatus } from './facebook-analytics.mjs';
import { createFacebookOAuth, clearFacebookCookie } from './facebook-oauth.mjs';
import { createFacebookVideoAnalytics } from './facebook-videos.mjs';
import { createFacebookFinancialAccess, projectFacebookFinancials } from './facebook-access.mjs';
import { createFacebookComments } from './facebook-comments.mjs';
import { createMessengerAdminProxy } from './messenger.mjs';
import { createInstagramAnalytics, instagramConfigurationStatus } from './instagram-analytics.mjs';
import { chairmanInput, chairmanCommand, translatedChairmanInput } from './chairman.mjs';
import { createPublishingCenter } from './publishing.mjs';
import { createPublishingProvider } from './publishing-provider.mjs';
import { renderPublishingPublic } from './publishing-public.mjs';
import { renderPublishingVue } from './publishing-vue.mjs';
import { handlePublishingApi } from './publishing-api.mjs';
import { createPublishingDiscovery } from './publishing-discovery.mjs';
import { createContentDiscovery } from './content-discovery.mjs';
import { handleContentFeed, readContentFeedSnapshot } from './content-feeds.mjs';
import { ProgramsStore, programInput, programRevision, programsPageInput, createProgramPlaylists } from './programs.mjs';
import { renderProgramsPublic } from './programs-public.mjs';
import { renderContentPublic } from './content-public.mjs';
import { renderStaffPublic } from './staff-public.mjs';
import { createHrApi } from './hr/api.mjs';
import { authenticateHrAccess, hrIdentity, handleHrMemberships } from './hr-access.mjs';
import { renderCareersPublic } from './hr/public.mjs';
import { HrStore } from './hr/store.mjs';
import { authenticateNewsroomAccess, newsroomIdentity, handleNewsroomAdmin, readNewsroomAnnouncement } from './newsroom-access.mjs';
import { createNewsroomEditorial } from './newsroom-editorial.mjs';
import { createNewsroomNotifications } from './newsroom-notifications.mjs';
import { handleNewsroomAnnouncements } from './newsroom-announcements.mjs';
import { createStaffIntakeWebhook, STAFF_INTAKE_PATH } from './staff-intake-webhook.mjs';
import { createStaffDirectoryJobs } from './staff-directory-jobs.mjs';
import { createNewsroomAdmission, NEWSROOM_ADMISSION_EVALUATE_PATH, NEWSROOM_ADMISSION_KEYS_PATH } from './newsroom-admission.mjs';
import { STAFF_SOCIAL_PLATFORMS, emptyStaffSocialLinks, normalizeStaffSocialLink } from '../../shared/staff-social-links.mjs';

const MAX_IMAGE = 768 * 1024;
// These report reads are independent of station-management authority. In
// particular, listener visibility and connection settings are never delegated.
const newsroomAnalyticsReads = new Map([
  ['/api/admin/analytics/website', 'newsroom.analytics.website.read'],
  ['/api/admin/analytics/radio', 'newsroom.analytics.radio.read'],
  ['/api/admin/analytics/radio/listeners', 'newsroom.analytics.radio.read'],
  ['/api/admin/analytics/radio/history', 'newsroom.analytics.radio.read'],
  ['/api/admin/analytics/facebook', 'newsroom.analytics.facebook.read'],
  ['/api/admin/analytics/facebook/status', 'newsroom.analytics.facebook.read'],
  ['/api/admin/analytics/facebook/access', 'newsroom.analytics.facebook.read'],
  ['/api/admin/analytics/facebook/videos', 'newsroom.analytics.facebook.read'],
]);
const imageKey = /^[a-zA-Z0-9_-]{1,100}\.(?:webp|png|jpg|jpeg)$/;
const staffId = /^[A-Za-z0-9_-]{1,80}$/;
const jsonType = 'application/json; charset=utf-8';
const csp = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https: data: blob:; media-src https:; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'";

async function limitedBody(request, limit) {
  if (request.headers.has('Content-Encoding')) throw new CmsError('content_encoding_not_supported', 415);
  const declared = request.headers.get('Content-Length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > limit)) throw new CmsError('request_too_large', 413);
  if (!request.body) throw new CmsError('request_body_required', 400);
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); throw new CmsError('request_too_large', 413); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

async function bodyJson(request, limit = 16384) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new CmsError('json_required', 415);
  const bytes = await limitedBody(request, limit);
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new CmsError('invalid_json', 400); }
}

function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function revision(value) { if (!Number.isSafeInteger(value) || value < 1) throw new CmsError('revision_required', 400); return value; }
function text(value, maximum, label, { multiline = false, markdown = false } = {}) {
  const preserveMarkdown = markdown && usesMarkdownTranslation(value);
  if (typeof value !== 'string' || !value.trim() || (preserveMarkdown ? value.length : value.trim().length) > maximum
    || (multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u : /[\u0000-\u001f\u007f]/u).test(value)) {
    throw new CmsError(`${label}_invalid`, 400);
  }
  return preserveMarkdown ? value : value.trim();
}

function optionalText(value, maximum, label, options) {
  if (value === undefined || typeof value === 'string' && !value.trim()) return '';
  return text(value, maximum, label, options);
}

function socialLinksInput(value) {
  if (!object(value) || Object.keys(value).some(key => !STAFF_SOCIAL_PLATFORMS.includes(key))) throw new CmsError('social_links_invalid', 400);
  const links = emptyStaffSocialLinks();
  for (const platform of STAFF_SOCIAL_PLATFORMS) {
    const link = normalizeStaffSocialLink(platform, Object.hasOwn(value, platform) ? value[platform] : '');
    if (link === null) throw new CmsError('social_links_invalid', 400);
    links[platform] = link;
  }
  return links;
}

function staffInput(value, updating) {
  const fields = new Set(['nameEn', 'nameAr', 'positionAr', 'bioAr', 'image', 'sortOrder', 'socialLinks', ...(updating ? ['revision'] : [])]);
  if (!object(value) || Object.keys(value).some(key => !fields.has(key))) throw new CmsError('unexpected_staff_fields', 400);
  const input = {
    nameEn: text(value.nameEn, 120, 'english_name'), nameAr: text(value.nameAr, 120, 'arabic_name'),
    positionAr: text(value.positionAr, 640, 'arabic_title'), bioAr: optionalText(value.bioAr, 2400, 'arabic_description', { multiline: true, markdown: true }),
    image: optionalText(value.image, 300, 'image'), sortOrder: value.sortOrder ?? 0,
    ...(value.socialLinks !== undefined ? { socialLinks: socialLinksInput(value.socialLinks) } : updating ? {} : { socialLinks: emptyStaffSocialLinks() }),
    ...(updating ? { revision: revision(value.revision) } : {}),
  };
  if (!/[A-Za-z]/.test(input.nameEn) || /\p{Script=Arabic}/u.test(input.nameEn)
    || !/\p{Script=Arabic}/u.test(input.nameAr)
    || [input.positionAr, input.bioAr].some(value => value && !/\p{Script=Arabic}/u.test(value))) {
    throw new CmsError('field_language_invalid', 400);
  }
  if (!Number.isSafeInteger(input.sortOrder) || input.sortOrder < 0 || input.sortOrder > 1000) throw new CmsError('sort_order_invalid', 400);
  return input;
}

async function translatedInput(input, current, ai) {
  const [positionEn, bioEn] = await Promise.all([
    current?.positionAr === input.positionAr ? current.positionEn : translateStaffText(ai, input.positionAr, 2560),
    !input.bioAr ? '' : current?.bio.ar === input.bioAr ? current.bio.en : translateStaffText(ai, input.bioAr, 9600, { markdown: true }),
  ]);
  return { ...input, positionEn, bioEn };
}

function detectImage(bytes) {
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte)) return { type: 'image/png', extension: 'png' };
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return { type: 'image/jpeg', extension: 'jpg' };
  const ascii = (start, length) => String.fromCharCode(...bytes.slice(start, start + length));
  if (bytes.length >= 16 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP' && ['VP8 ', 'VP8L', 'VP8X'].includes(ascii(12, 4))) return { type: 'image/webp', extension: 'webp' };
  throw new CmsError('image_format_invalid', 400);
}

function allowedOrigins(env) {
  const configured = env.CMS_PUBLIC_ORIGINS || 'https://rayanfm.net,https://www.rayanfm.net';
  const origins = configured.split(',').map(value => value.trim()).filter(Boolean);
  if (!origins.length || origins.some(value => {
    try { const url = new URL(value); return url.origin !== value || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))); }
    catch { return true; }
  })) throw new CmsError('cms_cors_not_configured');
  return new Set(origins);
}

function radioStreamTarget(env) {
  const value = env.RADIO_STREAM_URL;
  if (!value) throw new CmsError('radio_stream_not_configured', 503);
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'broadcast.shoutstream.co.uk'
      || url.username || url.password) throw new CmsError('radio_stream_invalid', 503);
    return url.href;
  } catch (error) {
    if (error instanceof CmsError) throw error;
    throw new CmsError('radio_stream_invalid', 503);
  }
}

export function createCmsWorker({ authenticate = authenticateAccess, storeFactory = env => new CmsStore(env.CMS_DB), logger = console,
  authenticateHr = authenticate === authenticateAccess ? authenticateHrAccess : authenticate,
  authenticateNewsroom = authenticate === authenticateAccess ? authenticateNewsroomAccess : authenticate,
  hrApi = createHrApi(),
  programsStoreFactory = env => new ProgramsStore(env.CMS_DB), programPlaylists = createProgramPlaylists(),
  websiteAnalytics = createWebsiteAnalytics({ logger }), radioStatus = createRadioStatus({ logger }), radioSourceStatus = createRadioSourceStatus({ logger }),
  radioMetadata = createRadioMetadata({ radioStatus, logger }),
  radioCountries = fetchRadioCountries,
  radioAudience = createRadioAudience({ countries: radioCountries, logger }),
  radioScheduleData = fetchRadioSchedule,
  radioListeners = createRadioListeners({ logger }),
  radioConnection = createRadioConnection(), radioVisibility = createRadioVisibility(), radioSchedule = createRadioSchedule({ logger }),
  radioHistory = createRadioHistory({ logger }),
  broadcastMonitor = createBroadcastMonitor(),
  youtubeOAuth = createYouTubeOAuth({ logger }), youtubeAnalytics = createYouTubeAnalytics({ logger }), youtubeLive = createYouTubeLiveAnalytics({ logger }),
  facebookAnalytics = createFacebookAnalytics({ logger }), facebookStatus = facebookConfigurationStatus,
  facebookOAuth = createFacebookOAuth(), facebookVideos = createFacebookVideoAnalytics({ logger }),
  facebookFinancialAccess = createFacebookFinancialAccess(),
  facebookComments = createFacebookComments({ logger }),
  messengerAdmin = createMessengerAdminProxy(),
  instagramAnalytics = createInstagramAnalytics({ logger }), instagramStatus = instagramConfigurationStatus,
  publishingCenter = createPublishingCenter({ provider: createPublishingProvider(), enforceNewsroom: true }),
  newsroomEditorial = createNewsroomEditorial({ center: publishingCenter }),
  newsroomNotifications = createNewsroomNotifications({ logger }),
  newsroomAdmission = createNewsroomAdmission(),
  staffIntakeWebhook = createStaffIntakeWebhook(),
  staffDirectoryJobs = createStaffDirectoryJobs({ logger }),
  publishingPage = renderPublishingVue,
  publishingDiscovery = createPublishingDiscovery({ logger,
    // Same-zone fetch would bypass /news Worker routes. Render the exact public
    // feed locally using its existing visibility filters instead.
    feedReader: (url, env) => renderPublishingPublic(new Request(url), env, publishingCenter),
  }),
  contentDiscovery = createContentDiscovery({ logger,
    snapshotReader: env => readContentFeedSnapshot(programsStoreFactory(env), new HrStore(env.CMS_DB), { contentStore: storeFactory(env) }),
  }),
} = {}) {
  const publicAudience = async (env, context, visible) => {
    if (!visible) return null;
    try {
      return await radioAudience.read(env, context);
    } catch { return null; }
  };
  const publicListenerCount = (status, audience) => status.online && !status.stale && audience && !audience.stale
    ? audience.totalListeners : null;
  return {
    async fetch(request, env, context) {
      const url = new URL(request.url);
      const path = url.pathname;
      const headers = new Headers({
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'same-origin',
        'Content-Security-Policy': csp, 'X-Frame-Options': 'DENY',
      });
      const respond = (data, status = 200) => {
        headers.set('Content-Type', jsonType);
        return new Response(status === 204 ? null : JSON.stringify(data), { status, headers });
      };
      try {
        if (path === STAFF_INTAKE_PATH) {
          const response = await staffIntakeWebhook.handle(request, env);
          context?.waitUntil(staffDirectoryJobs.drain(env, 1));
          return response;
        }
        if (path === NEWSROOM_ADMISSION_EVALUATE_PATH || path === NEWSROOM_ADMISSION_KEYS_PATH) {
          return await newsroomAdmission.handle(request, env);
        }
        if (path === '/stream') {
          if (!['GET', 'HEAD'].includes(request.method)) throw new CmsError('method_not_allowed', 405);
          if (url.search) throw new CmsError('invalid_query', 400);
          return Response.redirect(radioStreamTarget(env), 302);
        }
        if (path === '/radio.m3u') {
          if (!['GET', 'HEAD'].includes(request.method)) throw new CmsError('method_not_allowed', 405);
          if (url.search) throw new CmsError('invalid_query', 400);
          headers.set('Content-Type', 'audio/x-mpegurl; charset=utf-8');
          headers.set('Cache-Control', 'public, max-age=3600');
          const playlist = '#EXTM3U\n#EXTINF:-1,Rayan FM 90.2\nhttps://rayanfm.net/stream\n';
          return new Response(request.method === 'HEAD' ? null : playlist, { status: 200, headers });
        }
        if (path === '/content-updates.xml') return await handleContentFeed(request, programsStoreFactory(env), new HrStore(env.CMS_DB), { contentStore: storeFactory(env) });
        if (path === '/api/careers' || path.startsWith('/api/careers/')) return await hrApi.handlePublic(request, env);
        if (['rayanfm.net', 'www.rayanfm.net'].includes(url.hostname) && /^\/(?:en\/)?careers/.test(path)) return await renderCareersPublic(request, env);
        if (['rayanfm.net', 'www.rayanfm.net'].includes(url.hostname) && (path === '/staff-snapshot.json' || /^\/(?:en\/)?team(?:\/|$)/.test(path))) return await renderStaffPublic(request, env, storeFactory(env));
        if (['rayanfm.net', 'www.rayanfm.net'].includes(url.hostname)
          && (path === '/programs' || path.startsWith('/programs/') || path === '/en/programs' || path.startsWith('/en/programs/')
            || ['/sitemap.xml', '/programs-sitemap.xml', '/programs-snapshot.json'].includes(path))) {
          return await renderProgramsPublic(request, env, programsStoreFactory(env), { contentStore: storeFactory(env), hrStore: new HrStore(env.CMS_DB) });
        }
        if (['rayanfm.net', 'www.rayanfm.net'].includes(url.hostname) && ['/', '/en/', '/about/', '/en/about/'].includes(path)) {
          return await renderContentPublic(request, env, storeFactory(env));
        }
        if (path === '/news' || path.startsWith('/news/')) return await publishingPage(request, env, publishingCenter);
        if (path === '/api/news' || path.startsWith('/api/news/')) return await handlePublishingApi(request, env, publishingCenter, { origins: allowedOrigins(env) });
        if (path === '/api/internal/broadcast-sync/report') {
          if (request.method !== 'POST') throw new CmsError('method_not_allowed', 405);
          if (url.search) throw new CmsError('invalid_query', 400);
          const identity = await broadcastMonitor.authenticate(request);
          return respond(await broadcastMonitor.ingest(env, await bodyJson(request, 128 * 1024), identity));
        }
        if (path === '/api/webhooks/facebook') {
          if (request.method === 'GET') {
            headers.set('Content-Type', 'text/plain; charset=utf-8');
            return new Response(facebookComments.verifyWebhook(env, url), { headers });
          }
          if (request.method !== 'POST') throw new CmsError('method_not_allowed', 405);
          if (url.search) throw new CmsError('invalid_query', 400);
          if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new CmsError('json_required', 415);
          const bytes = await limitedBody(request, 256 * 1024);
          const result = await facebookComments.receiveWebhook(env, bytes, request.headers.get('X-Hub-Signature-256'));
          context?.waitUntil(facebookComments.synchronize(env).catch(() => {}));
          return respond(result);
        }
        if (path === '/api/radio/status' || path === '/api/radio/metadata') {
          const origin = request.headers.get('Origin');
          headers.set('Vary', 'Origin');
          if (origin && origin !== url.origin && !allowedOrigins(env).has(origin)) throw new CmsError('origin_not_allowed', 403);
          if (origin) headers.set('Access-Control-Allow-Origin', origin);
          if (request.method === 'OPTIONS') {
            if (!origin || request.headers.get('Access-Control-Request-Method') !== 'GET'
              || (request.headers.get('Access-Control-Request-Headers') || '').split(',').some(value => value.trim() && value.trim().toLowerCase() !== 'accept')) throw new CmsError('preflight_not_allowed', 403);
            headers.set('Access-Control-Allow-Methods', 'GET');
            headers.set('Access-Control-Allow-Headers', 'Accept');
            return respond(null, 204);
          }
          if (request.method !== 'GET') throw new CmsError('method_not_allowed', 405);
          if (url.search) throw new CmsError('invalid_query', 400);
          const audiencePromise = radioVisibility.visible(env).then(visible => publicAudience(env, context, visible));
          if (path === '/api/radio/metadata') {
            const [metadata, audience] = await Promise.all([radioMetadata(context), audiencePromise]);
            if (!metadata || typeof metadata !== 'object') throw new CmsError('radio_unavailable', 502);
            const currentListeners = publicListenerCount(metadata, audience);
            return respond({
              station: metadata.station, online: metadata.online, currentSong: metadata.currentSong,
              currentListeners,
              bitrateKbps: metadata.bitrateKbps, format: metadata.format, sampleRateHz: metadata.sampleRateHz,
              coverArt: metadata.coverArt, trackHistory: metadata.trackHistory,
              updatedAt: metadata.updatedAt, stale: metadata.stale,
              historyUpdatedAt: metadata.historyUpdatedAt, historyStale: metadata.historyStale,
            });
          }
          let status;
          try {
            status = await radioStatus(context);
          } catch (error) {
            if (!(error instanceof CmsError)) {
              const name = ['TypeError', 'ReferenceError', 'DataCloneError', 'Error'].includes(error?.name) ? error.name : 'Unknown';
              const message = String(error?.message || '');
              const reason = /different request|I\/O on behalf/i.test(message) ? 'request_context'
                : /not defined/i.test(message) ? 'missing_runtime_api'
                : /not a function|Illegal invocation/i.test(message) ? 'runtime_call'
                : /clone/i.test(message) ? 'clone' : 'unexpected';
              const frame = String(error?.stack || '').split('\n').slice(1).map(line => line.match(/\bworker\.js:(\d+):(\d+)\b/)).find(Boolean);
              logger.error(JSON.stringify({ event: 'cms_radio_runtime_failed', name, reason, ...(frame ? { line: Number(frame[1]), column: Number(frame[2]) } : {}) }));
            }
            throw error;
          }
          if (!status || typeof status !== 'object') throw new CmsError('radio_unavailable', 502);
          const [audience, activeSource] = await Promise.all([
            audiencePromise,
            radioSourceStatus(env),
          ]);
          const currentListeners = publicListenerCount(status, audience);
          return respond({
            station: status.station, online: status.online, currentListeners,
            activeSource,
            currentSong: status.currentSong, updatedAt: status.updatedAt, stale: status.stale,
          });
        }
        if (path === '/api/radio/countries') {
          const origin = request.headers.get('Origin');
          headers.set('Vary', 'Origin');
          if (origin && origin !== url.origin && !allowedOrigins(env).has(origin)) throw new CmsError('origin_not_allowed', 403);
          if (origin) headers.set('Access-Control-Allow-Origin', origin);
          if (request.method === 'OPTIONS') {
            if (!origin || request.headers.get('Access-Control-Request-Method') !== 'GET'
              || (request.headers.get('Access-Control-Request-Headers') || '').split(',').some(value => value.trim() && value.trim().toLowerCase() !== 'accept')) throw new CmsError('preflight_not_allowed', 403);
            headers.set('Access-Control-Allow-Methods', 'GET');
            headers.set('Access-Control-Allow-Headers', 'Accept');
            return respond(null, 204);
          }
          if (request.method !== 'GET') throw new CmsError('method_not_allowed', 405);
          if (url.search) throw new CmsError('invalid_query', 400);
          return respond(await radioAudience.read(env, context));
        }
        if (path === '/api/radio/schedule') {
          const origin = request.headers.get('Origin');
          headers.set('Vary', 'Origin');
          if (origin && origin !== url.origin && !allowedOrigins(env).has(origin)) throw new CmsError('origin_not_allowed', 403);
          if (origin) headers.set('Access-Control-Allow-Origin', origin);
          if (request.method !== 'GET') throw new CmsError('method_not_allowed', 405);
          const start = url.searchParams.get('start');
          const end = url.searchParams.get('end');
          if (url.searchParams.size !== 2 || !start || !end) throw new CmsError('invalid_query', 400);
          headers.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
          return respond(await radioScheduleData(start, end));
        }
        if (path === '/api/staff' || path === '/api/station-programs' || path === '/api/public/chairman-message' || path === '/api/public/facebook-comments'
          || path === '/api/public/newsroom'
          || /^\/api\/public\/publications(?:\/[a-z0-9-]{1,100})?$/.test(path)) {
          const origin = request.headers.get('Origin');
          headers.set('Vary', 'Origin');
          if (origin && origin !== url.origin && !allowedOrigins(env).has(origin)) throw new CmsError('origin_not_allowed', 403);
          if (origin) headers.set('Access-Control-Allow-Origin', origin);
          if (request.method === 'OPTIONS') {
            if (!origin || request.headers.get('Access-Control-Request-Method') !== 'GET'
              || (request.headers.get('Access-Control-Request-Headers') || '').split(',').some(value => value.trim() && value.trim().toLowerCase() !== 'accept')) throw new CmsError('preflight_not_allowed', 403);
            headers.set('Access-Control-Allow-Methods', 'GET');
            headers.set('Access-Control-Allow-Headers', 'Accept');
            return respond(null, 204);
          }
          if (request.method !== 'GET') throw new CmsError('method_not_allowed', 405);
          if (url.search) throw new CmsError('invalid_query', 400);
          if (path === '/api/public/newsroom') {
            headers.set('Cache-Control', 'no-store');
            return respond(await readNewsroomAnnouncement(env));
          }
          if (!env.CMS_DB) throw new CmsError('cms_storage_not_configured');
          if (path === '/api/station-programs') {
            headers.set('Cache-Control', 'no-cache');
            return respond(await programsStoreFactory(env).data({ publicOnly: true, origin: url.origin }));
          }
          if (path === '/api/public/publications') return respond(await publishingCenter.publicList(env));
          if (path.startsWith('/api/public/publications/')) return respond(await publishingCenter.publicGet(env, path.slice('/api/public/publications/'.length)));
          if (path === '/api/public/facebook-comments') return respond(await facebookComments.publicData(env));
          headers.set('Cache-Control', 'no-cache');
          const store = storeFactory(env);
          return respond(path === '/api/staff' ? await store.publicData(url.origin) : { message: await store.publicChairman(url.origin) });
        }
        if (path.startsWith('/media/')) {
          const key = path.slice('/media/'.length);
          if (!['GET', 'HEAD'].includes(request.method)) throw new CmsError('method_not_allowed', 405);
          if (!imageKey.test(key) || url.search) throw new CmsError('not_found', 404);
          if (!env.CMS_DB) throw new CmsError('cms_storage_not_configured');
          const picture = await storeFactory(env).media(key);
          if (!picture) throw new CmsError('not_found', 404);
          headers.set('Content-Type', picture.content_type);
          headers.set('Cache-Control', 'public, max-age=31536000, immutable');
          // Published photos are public assets used by article image previews.
          // Keep the default noindex protection on APIs, admin pages and errors.
          headers.delete('X-Robots-Tag');
          const imageBytes = Array.isArray(picture.bytes) ? Uint8Array.from(picture.bytes) : picture.bytes;
          return new Response(request.method === 'HEAD' ? null : imageBytes, { status: 200, headers });
        }
        if (path === '/api/admin' || path.startsWith('/api/admin/')) {
          if (path.startsWith('/api/admin/analytics/') || path.startsWith('/api/admin/oauth/facebook/')) headers.set('Cache-Control', 'private, no-store');
          const hrRequest = path.startsWith('/api/admin/hr/') || path === '/api/admin/hr';
          const sessionRequest = path === '/api/admin/session';
          const newsroomRequest = path === '/api/admin/newsroom' || path.startsWith('/api/admin/newsroom/');
          const publishingRequest = path === '/api/admin/publishing' || path.startsWith('/api/admin/publishing/');
          const mediaRequest = path === '/api/admin/media';
          const scopedAnalyticsRequest = path === '/api/admin/analytics/website'
            || path === '/api/admin/analytics/radio' || path.startsWith('/api/admin/analytics/radio/')
            || path === '/api/admin/analytics/facebook' || path.startsWith('/api/admin/analytics/facebook/');
          const loginRequest = ['/api/admin', '/api/admin/', '/api/admin/login'].includes(path);
          let identity;
          if (sessionRequest || loginRequest) {
            try { identity = await authenticateNewsroom(request, env); }
            catch (error) { if (authenticateHr === authenticateNewsroom) throw error; identity = await authenticateHr(request, env); }
          } else identity = hrRequest ? await authenticateHr(request, env)
            : newsroomRequest || publishingRequest || mediaRequest || scopedAnalyticsRequest ? await authenticateNewsroom(request, env) : await authenticate(request, env);
          if (['/api/admin', '/api/admin/', '/api/admin/login'].includes(path)) {
            if (!['GET', 'HEAD'].includes(request.method)) throw new CmsError('method_not_allowed', 405);
            headers.set('Location', path === '/api/admin/login' ? '/#/publishing' : '/');
            return new Response(null, { status: 302, headers });
          }
          if (sessionRequest && request.method === 'GET') {
            let hr = null, newsroom = null;
            try { hr = await hrIdentity(identity, env); } catch (error) { if (!(error instanceof CmsError && error.status === 403) && !/no such table/i.test(String(error?.message))) throw error; }
            try { newsroom = await newsroomIdentity(identity, env); } catch (error) { if (!hr && !(error instanceof CmsError && error.status === 403)) throw error; }
            if (!hr && !newsroom) throw new CmsError('access_denied', 403);
            return respond({ email: identity.email, csrfToken: await csrfToken(identity, env), hrRole: hr?.hrRole ?? null,
              hrPermissions: hr ? [...hr.permissions] : [], cmsAccess: Boolean(hr?.cmsAccess || newsroom?.cmsAccess),
              newsroomRole: newsroom?.newsroomRole ?? null, newsroomRoleNameAr: newsroom?.newsroomRoleNameAr ?? null, newsroomRoleNameEn: newsroom?.newsroomRoleNameEn ?? null, newsroomRoleProfile: newsroom?.newsroomRoleProfile ?? null, newsroomRoleRevision: newsroom?.newsroomRoleRevision ?? null, newsroomPermissions: newsroom ? [...newsroom.newsroomPermissions] : [],
              newsroomCategories: newsroom?.newsroomCategories ?? null, newsroomCanPublish: Boolean(newsroom?.newsroomCanPublish),
              newsroomCanPublishAnnouncements: Boolean(newsroom?.newsroomCanPublishAnnouncements), newsroomCanPublishBreakingNews: Boolean(newsroom?.newsroomCanPublishBreakingNews), platformOwner: Boolean(newsroom?.platformOwner) });
          }
          if (scopedAnalyticsRequest) {
            // Re-read both membership and the mutable role catalog rather than
            // trusting the session projection or a role-name shortcut.
            const access = await newsroomIdentity(identity, env);
            if (!access.platformOwner || !access.cmsAccess) {
              const capability = newsroomAnalyticsReads.get(path);
              if (request.method !== 'GET' || !capability || !access.newsroomPermissions.has(capability)) throw new CmsError('access_denied', 403);
            }
          }
          if (newsroomRequest) {
            const origin = request.headers.get('Origin');
            if (origin && origin !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new CmsError('same_origin_required', 403);
            const access = await newsroomIdentity(identity, env);
            if (!['GET', 'HEAD'].includes(request.method)) {
              await assertMutation(request, access, env);
              await storeFactory(env).consumeWriteRate(identity.email);
            }
            const response = await handleNewsroomAnnouncements(request, env, access) ?? await handleNewsroomAdmin(request, env, access);
            if (!['GET', 'HEAD'].includes(request.method)) context?.waitUntil(newsroomNotifications.drain(env, 1));
            if (!['GET', 'HEAD'].includes(request.method) && path.startsWith('/api/admin/newsroom/')) context?.waitUntil(staffDirectoryJobs.drain(env, 1));
            return response;
          }
          if (hrRequest) {
            headers.set('Cache-Control', 'private, no-store');
            const origin = request.headers.get('Origin');
            if (origin && origin !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new CmsError('same_origin_required', 403);
            const access = await hrIdentity(identity, env);
            if (!['GET', 'HEAD'].includes(request.method)) await assertMutation(request, access, env);
            if (['/api/admin/hr/members', '/api/admin/hr/reviewers'].includes(path)) return await handleHrMemberships(request, env, access);
            return await hrApi.handleAdmin(request, env, access);
          }
          if (path === '/api/admin/youtube-sync' || path === '/api/admin/youtube-sync/refresh') {
            headers.set('Cache-Control', 'private, no-store');
            const origin = request.headers.get('Origin');
            if (origin && origin !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new CmsError('same_origin_required', 403);
            if (url.search) throw new CmsError('invalid_query', 400);
            const refreshing = path.endsWith('/refresh');
            if (request.method !== (refreshing ? 'POST' : 'GET')) throw new CmsError('method_not_allowed', 405);
            if (refreshing) await assertMutation(request, identity, env);
            const service = env.YOUTUBE_SYNC_ADMIN;
            if (!service) throw new CmsError('youtube_sync_not_configured');
            try {
              return respond(refreshing ? await service.syncNow() : await service.status());
            } catch {
              throw new CmsError('youtube_sync_unavailable');
            }
          }
          if (path === '/api/admin/programs' || path.startsWith('/api/admin/programs/') || path === '/api/admin/programs-page' || path === '/api/admin/program-playlists') {
            headers.set('Cache-Control', 'private, no-store');
            const origin = request.headers.get('Origin');
            if (origin && origin !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new CmsError('same_origin_required', 403);
            if (url.search) throw new CmsError('invalid_query', 400);
            if (path === '/api/admin/program-playlists') {
              if (request.method !== 'GET') throw new CmsError('method_not_allowed', 405);
              return respond(await programPlaylists(env));
            }
            if (!env.CMS_DB) throw new CmsError('cms_storage_not_configured');
            const programs = programsStoreFactory(env);
            if (path === '/api/admin/programs' && request.method === 'GET') return respond(await programs.data());
            const id = /^\/api\/admin\/programs\/([A-Za-z0-9_-]{1,80})$/.exec(path)?.[1];
            const creating = path === '/api/admin/programs' && request.method === 'POST';
            const updating = id && request.method === 'PUT';
            const deleting = id && request.method === 'DELETE';
            const savingPage = path === '/api/admin/programs-page' && request.method === 'PUT';
            if (!creating && !updating && !deleting && !savingPage) throw new CmsError('method_not_allowed', 405);
            await assertMutation(request, identity, env);
            const body = await bodyJson(request, 256 * 1024);
            const store = storeFactory(env);
            if (savingPage) {
              const input = programsPageInput(body);
              await store.consumeWriteRate(identity.email);
              return respond({ page: await programs.savePage(input, identity.email) });
            }
            const current = id ? await programs.get(id) : null;
            if (id && !current) throw new CmsError('program_not_found', 404);
            if (deleting) {
              if (!object(body) || Object.keys(body).some(key => key !== 'revision')) throw new CmsError('unexpected_program_fields', 400);
              const expected = programRevision(body.revision);
              if (current.revision !== expected) throw new CmsError('revision_conflict', 409);
              await store.consumeWriteRate(identity.email);
              await programs.archive(id, expected, identity.email);
              return respond({ ok: true });
            }
            const input = programInput(body, Boolean(id));
            if (current && current.revision !== input.revision) throw new CmsError('revision_conflict', 409);
            if (input.image.startsWith('/media/') && !await store.mediaExists(input.image.slice('/media/'.length))) throw new CmsError('image_not_found', 400);
            await store.consumeWriteRate(identity.email);
            return respond({ program: creating ? await programs.create(input, identity.email) : await programs.update(id, input, identity.email) }, creating ? 201 : 200);
          }
          if (path === '/api/admin/publishing' || path.startsWith('/api/admin/publishing/')) {
            headers.set('Cache-Control', 'private, no-store');
            const origin = request.headers.get('Origin');
            if (origin && origin !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new CmsError('same_origin_required', 403);
            const base = '/api/admin/publishing';
            const access = await newsroomIdentity(identity, env);
            if (path === `${base}/posts` && request.method === 'GET') {
              const offset = url.searchParams.get('offset') ?? '0';
              const deleted = url.searchParams.has('deleted');
              if ([...url.searchParams.keys()].some(key => !['offset', 'deleted'].includes(key)) || url.searchParams.getAll('offset').length > 1
                || url.searchParams.getAll('deleted').length > 1 || deleted && url.searchParams.get('deleted') !== '1'
                || !/^(?:0|[1-9]\d{0,6})$/.test(offset) || Number(offset) > 1000000) throw new CmsError('invalid_query', 400);
              return respond(await newsroomEditorial.list(env, { offset: Number(offset), deleted }, access));
            }
            if (url.search) throw new CmsError('invalid_query', 400);
            if (path === `${base}/status`) {
              if (request.method !== 'GET') throw new CmsError('method_not_allowed', 405);
              return respond(await newsroomEditorial.status(env, access));
            }
            const match = /^\/api\/admin\/publishing\/posts(?:\/([A-Za-z0-9_-]{1,80}))?(?:\/(submit|return|approve|schedule|publish|cancel|retry|expiry|retry-removal|delete|restore|unpublish|translate|request-edit|approve-edit|request-owner-approval|owner-approve))?$/.exec(path);
            if (!match || !match[1] && match[2]) throw new CmsError('not_found', 404);
            const [, id, action] = match;
            if (request.method === 'GET' && !action) return respond(id ? await newsroomEditorial.get(env, id, access) : await newsroomEditorial.list(env, {}, access));
            const creating = !id && !action && request.method === 'POST';
            const updating = id && !action && request.method === 'PUT';
            const commanding = id && action && request.method === 'POST';
            if (!creating && !updating && !commanding) throw new CmsError('method_not_allowed', 405);
            await assertMutation(request, identity, env);
            const input = await bodyJson(request, 256 * 1024);
            if (!env.CMS_DB) throw new CmsError('cms_storage_not_configured');
            await storeFactory(env).consumeWriteRate(identity.email);
            const post = creating ? await newsroomEditorial.create(env, input, access)
              : updating ? await newsroomEditorial.update(env, id, input, access)
                : await newsroomEditorial.command(env, id, action, input, access);
            context?.waitUntil(newsroomNotifications.drain(env, 1));
            return respond(post, creating ? 201 : 200);
          }
          if (path === '/api/admin/messenger' || path.startsWith('/api/admin/messenger/')) {
            headers.set('Cache-Control', 'private, no-store');
            const origin = request.headers.get('Origin');
            if (origin && origin !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new CmsError('same_origin_required', 403);
            const endpoint = path.slice('/api/admin/messenger'.length);
            const read = /^\/(status|connection|contacts|campaigns|templates|rules|audit)$/.test(endpoint) && request.method === 'GET';
            const write = request.method === 'POST' && (endpoint === '/campaigns' || /^\/campaigns\/[A-Za-z0-9_-]{1,100}\/(preview|approve|pause|resume|cancel)$/.test(endpoint))
              || request.method === 'PUT' && /^\/templates\/[A-Za-z0-9_-]{1,100}$/.test(endpoint)
              || request.method === 'DELETE' && /^\/contacts\/[A-Za-z0-9_-]{1,100}$/.test(endpoint);
            if (!read && !write) throw new CmsError('not_found', 404);
            let forwarded = request;
            if (write) {
              await assertMutation(request, identity, env);
              const body = await bodyJson(request);
              if (!env.CMS_DB) throw new CmsError('cms_storage_not_configured');
              await storeFactory(env).consumeWriteRate(identity.email);
              forwarded = new Request(request, { body: JSON.stringify(body) });
            }
            return respond(await messengerAdmin(env, forwarded, { actor: identity.email }));
          }
          if (path === '/api/admin/facebook-comments' || path.startsWith('/api/admin/facebook-comments/')) {
            headers.set('Cache-Control', 'private, no-store');
            const origin = request.headers.get('Origin');
            if (origin && origin !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new CmsError('same_origin_required', 403);
            const base = '/api/admin/facebook-comments';
            if (path === base && request.method === 'GET') {
              if ([...url.searchParams.keys()].some(key => !['status', 'cursor'].includes(key) || url.searchParams.getAll(key).length !== 1)) throw new CmsError('invalid_query', 400);
              return respond(await facebookComments.list(env, Object.fromEntries(url.searchParams)));
            }
            if (url.search) throw new CmsError('invalid_query', 400);
            if (path === `${base}/status` && request.method === 'GET') return respond(await facebookComments.status(env));
            const id = path.slice(base.length + 1);
            const syncing = path === `${base}/sync` && request.method === 'POST';
            const settings = path === `${base}/settings` && request.method === 'PUT';
            const moderating = /^[1-9]\d{0,29}(?:_[1-9]\d{0,29})?$/.test(id) && request.method === 'PATCH';
            if (!syncing && !settings && !moderating) throw new CmsError('not_found', 404);
            await assertMutation(request, identity, env);
            const input = await bodyJson(request);
            if (!env.CMS_DB) throw new CmsError('cms_storage_not_configured');
            await storeFactory(env).consumeWriteRate(identity.email);
            if (syncing) {
              if (!object(input) || Object.keys(input).some(key => key !== 'probe') || input.probe !== undefined && typeof input.probe !== 'boolean') throw new CmsError('invalid_query', 400);
              return respond(await facebookComments.synchronize(env, { probe: input.probe === true }));
            }
            return respond(settings ? await facebookComments.updateSettings(env, input, identity.email) : await facebookComments.moderate(env, id, input, identity.email));
          }
          if (path === '/api/admin/oauth/youtube/callback') {
            if (identity.email !== ADMIN_EMAIL) throw new CmsError('access_denied', 403);
            if (request.method !== 'GET') throw new CmsError('method_not_allowed', 405);
            headers.set('Referrer-Policy', 'no-referrer');
            headers.set('Cache-Control', 'private, no-store');
            headers.set('Set-Cookie', clearYouTubeCookie);
            let result = 'connected';
            let reason = '';
            try { await youtubeOAuth.callback(env, identity, request); }
            catch (error) {
              result = 'error';
              const reasons = new Map([
                ['youtube_oauth_denied', 'denied'], ['youtube_oauth_state_invalid', 'state_invalid'],
                ['youtube_analytics_channel_mismatch', 'channel_mismatch'], ['youtube_analytics_scope_required', 'scope_required'],
                ['youtube_oauth_offline_access_required', 'offline_access_required'],
              ]);
              reason = reasons.get(error?.code) || 'connection_failed';
            }
            headers.set('Location', `/?youtube=${result}${reason ? `&reason=${reason}` : ''}#/analytics/youtube`);
            return new Response(null, { status: 303, headers });
          }
          if (path.startsWith('/api/admin/oauth/youtube/') || path === '/api/admin/analytics/youtube' || path === '/api/admin/analytics/youtube/live') {
            if (identity.email !== ADMIN_EMAIL) throw new CmsError('access_denied', 403);
            headers.set('Cache-Control', 'private, no-store');
            const origin = request.headers.get('Origin');
            if (origin && origin !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new CmsError('same_origin_required', 403);
            if (path === '/api/admin/oauth/youtube/status') {
              if (request.method !== 'GET') throw new CmsError('method_not_allowed', 405);
              if (url.search) throw new CmsError('invalid_query', 400);
              return respond(await youtubeOAuth.status(env));
            }
            if (path === '/api/admin/oauth/youtube/connection') {
              if (request.method !== 'DELETE') throw new CmsError('method_not_allowed', 405);
              if (url.search) throw new CmsError('invalid_query', 400);
              await assertMutation(request, identity, env);
              await storeFactory(env).consumeWriteRate(identity.email);
              const result = await youtubeOAuth.disconnect(env);
              youtubeAnalytics.clear?.();
              youtubeLive.clear?.();
              headers.set('Set-Cookie', clearYouTubeCookie);
              return respond(result);
            }
            if (path === '/api/admin/oauth/youtube/connect') {
              if (request.method !== 'POST') throw new CmsError('method_not_allowed', 405);
              if (url.search) throw new CmsError('invalid_query', 400);
              await assertMutation(request, identity, env);
              const body = await bodyJson(request);
              if (!object(body) || Object.keys(body).some(key => key !== 'monetary') || typeof body.monetary !== 'boolean') throw new CmsError('invalid_query', 400);
              if (!env.CMS_DB) throw new CmsError('cms_storage_not_configured');
              await storeFactory(env).consumeWriteRate(identity.email);
              const flow = await youtubeOAuth.start(env, identity, body);
              headers.set('Set-Cookie', flow.cookie);
              return respond({ authorizationUrl: flow.authorizationUrl });
            }
            if (request.method !== 'GET') throw new CmsError('method_not_allowed', 405);
            if (path === '/api/admin/analytics/youtube/live') {
              if (url.search) throw new CmsError('invalid_query', 400);
              return respond(await youtubeLive(env, { connection: await youtubeOAuth.connection(env) }));
            }
            if (path === '/api/admin/analytics/youtube') {
              const query = url.searchParams;
              if ([...query.keys()].some(key => !['range', 'refresh'].includes(key)) || query.getAll('range').length > 1 || query.getAll('refresh').length > 1
                || query.has('refresh') && query.get('refresh') !== '1') throw new CmsError('youtube_analytics_invalid_query', 400);
              const range = query.get('range') ?? '28d';
              if (!['7d', '28d', '90d'].includes(range)) throw new CmsError('youtube_analytics_invalid_range', 400);
              return respond(await youtubeAnalytics(env, { range, refresh: query.get('refresh') === '1', connection: await youtubeOAuth.connection(env) }));
            }
            throw new CmsError('not_found', 404);
          }
          // Connection authority is never a selectable newsroom permission.
          if (path.startsWith('/api/admin/oauth/facebook/')) {
            if (identity.email !== ADMIN_EMAIL) throw new CmsError('access_denied', 403);
          }
          if (path === '/api/admin/oauth/facebook/callback') {
            if (request.method !== 'GET') throw new CmsError('method_not_allowed', 405);
            headers.set('Referrer-Policy', 'no-referrer');
            headers.set('Set-Cookie', clearFacebookCookie);
            let result = 'connected';
            let reason = '';
            try { await facebookOAuth.callback(env, identity, request); }
            catch (error) {
              result = 'error';
              const reasons = new Map([
                ['facebook_oauth_denied', 'denied'], ['facebook_oauth_state_invalid', 'state_invalid'],
                ['facebook_oauth_profile_mismatch', 'profile_mismatch'], ['facebook_oauth_page_mismatch', 'page_mismatch'],
                ['facebook_oauth_scope_required', 'scope_required'],
                ['facebook_analytics_scope_required', 'scope_required'],
              ]);
              reason = reasons.get(error?.code) || 'connection_failed';
            }
            headers.set('Location', `/?facebook=${result}${reason ? `&reason=${reason}` : ''}#/analytics/facebook`);
            return new Response(null, { status: 303, headers });
          }
          if (path.startsWith('/api/admin/oauth/facebook/')) {
            const origin = request.headers.get('Origin');
            if (origin && origin !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new CmsError('same_origin_required', 403);
            if (url.search) throw new CmsError('invalid_query', 400);
            if (path === '/api/admin/oauth/facebook/status') {
              if (request.method !== 'GET') throw new CmsError('method_not_allowed', 405);
              return respond(await facebookOAuth.status(env));
            }
            const connecting = path === '/api/admin/oauth/facebook/connect';
            const disconnecting = path === '/api/admin/oauth/facebook/connection';
            if (!connecting && !disconnecting) throw new CmsError('not_found', 404);
            if (request.method !== (connecting ? 'POST' : 'DELETE')) throw new CmsError('method_not_allowed', 405);
            await assertMutation(request, identity, env);
            if (connecting) {
              const input = await bodyJson(request, 1024);
              if (!object(input) || Object.keys(input).length) throw new CmsError('invalid_query', 400);
            } else if (request.body !== null) throw new CmsError('invalid_query', 400);
            if (!env.CMS_DB) throw new CmsError('cms_storage_not_configured');
            await storeFactory(env).consumeWriteRate(identity.email);
            if (disconnecting) return respond(await facebookOAuth.disconnect(env, identity));
            const flow = await facebookOAuth.start(env, identity);
            headers.set('Set-Cookie', flow.cookie);
            return respond({ authorizationUrl: flow.authorizationUrl });
          }
          if (path === '/api/admin/analytics/facebook' || path.startsWith('/api/admin/analytics/facebook/')) {
            if (!['/api/admin/analytics/facebook', '/api/admin/analytics/facebook/status', '/api/admin/analytics/facebook/videos', '/api/admin/analytics/facebook/access'].includes(path)) throw new CmsError('not_found', 404);
            const origin = request.headers.get('Origin');
            if (origin && origin !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new CmsError('same_origin_required', 403);
            const reportIdentity = await newsroomIdentity(identity, env);
            if (path.endsWith('/access')) {
              if (url.search) throw new CmsError('facebook_analytics_invalid_query', 400);
              if (request.method === 'GET') return respond(await facebookFinancialAccess.read(env, reportIdentity));
              if (request.method !== 'PUT') throw new CmsError('method_not_allowed', 405);
              if (identity.email !== ADMIN_EMAIL) throw new CmsError('access_denied', 403);
              await assertMutation(request, identity, env);
              if (!env.CMS_DB) throw new CmsError('cms_storage_not_configured');
              await storeFactory(env).consumeWriteRate(identity.email);
              return respond(await facebookFinancialAccess.update(env, reportIdentity, await bodyJson(request, 1024)));
            }
            if (request.method !== 'GET') throw new CmsError('method_not_allowed', 405);
            if (path.endsWith('/status')) {
              if (url.search) throw new CmsError('facebook_analytics_invalid_query', 400);
              return respond(await facebookStatus(await facebookOAuth.environment(env)));
            }
            const query = url.searchParams;
            const videos = path.endsWith('/videos');
            if ([...query.keys()].some(key => !['range', 'refresh', ...(videos ? ['cursor'] : [])].includes(key)) || query.getAll('range').length > 1 || query.getAll('refresh').length > 1 || query.getAll('cursor').length > 1
              || query.has('refresh') && query.get('refresh') !== '1') throw new CmsError('facebook_analytics_invalid_query', 400);
            const range = query.get('range') ?? '28d';
            if (!['7d', '28d', '90d'].includes(range)) throw new CmsError('facebook_analytics_invalid_range', 400);
            const cursor = query.get('cursor');
            if (cursor !== null && !/^[A-Za-z0-9_=-]{1,2048}$/.test(cursor)) throw new CmsError('facebook_analytics_invalid_query', 400);
            const reportingEnv = await facebookOAuth.environment(env);
            await facebookFinancialAccess.read(env, reportIdentity);
            const report = videos
              ? await facebookVideos(reportingEnv, { range, refresh: query.get('refresh') === '1', cursor })
              : await facebookAnalytics(reportingEnv, { range, refresh: query.get('refresh') === '1' });
            // Read visibility again after provider I/O so an owner restriction
            // made during a slow report is applied before the response leaves.
            const currentIdentity = identity.email === ADMIN_EMAIL ? reportIdentity : await newsroomIdentity(identity, env);
            const currentAccess = await facebookFinancialAccess.read(env, currentIdentity);
            return respond(projectFacebookFinancials(report, currentAccess));
          }
          if (path === '/api/admin/analytics/instagram' || path.startsWith('/api/admin/analytics/instagram/')) {
            if (!['/api/admin/analytics/instagram', '/api/admin/analytics/instagram/status'].includes(path)) throw new CmsError('not_found', 404);
            if (request.method !== 'GET') throw new CmsError('method_not_allowed', 405);
            const origin = request.headers.get('Origin');
            if (origin && origin !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new CmsError('same_origin_required', 403);
            if (path.endsWith('/status')) {
              if (url.search) throw new CmsError('instagram_analytics_invalid_query', 400);
              return respond(await instagramStatus(env));
            }
            const query = url.searchParams;
            if ([...query.keys()].some(key => !['range', 'refresh'].includes(key)) || query.getAll('range').length > 1 || query.getAll('refresh').length > 1
              || query.has('refresh') && query.get('refresh') !== '1') throw new CmsError('instagram_analytics_invalid_query', 400);
            const range = query.get('range') ?? '28d';
            if (!['7d', '28d', '90d'].includes(range)) throw new CmsError('instagram_analytics_invalid_range', 400);
            return respond(await instagramAnalytics(env, { range, refresh: query.get('refresh') === '1' }));
          }
          if (path === '/api/admin/analytics/radio' || path.startsWith('/api/admin/analytics/radio/')) {
            if (!['/api/admin/analytics/radio', '/api/admin/analytics/radio/listeners', '/api/admin/analytics/radio/connection', '/api/admin/analytics/radio/visibility', '/api/admin/analytics/radio/schedule', '/api/admin/analytics/radio/transfers', '/api/admin/analytics/radio/history'].includes(path)) throw new CmsError('not_found', 404);
            const connecting = path.endsWith('/connection');
            const visibility = path.endsWith('/visibility');
            if (!(visibility ? ['GET', 'PUT'] : connecting ? ['GET', 'POST', 'DELETE'] : ['GET']).includes(request.method)) throw new CmsError('method_not_allowed', 405);
            const origin = request.headers.get('Origin');
            if (origin && origin !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new CmsError('same_origin_required', 403);
            if (path.endsWith('/history')) return respond(await radioHistory.read(env, parseRadioHistoryQuery(url.searchParams)));
            if (path.endsWith('/transfers')) return respond(await broadcastMonitor.read(env, parseBroadcastRunQuery(url.searchParams)));
            if (path.endsWith('/schedule')) {
              const query = url.searchParams;
              if ([...query.keys()].some(key => key !== 'date') || query.getAll('date').length !== 1
                || !/^\d{4}-\d{2}-\d{2}$/.test(query.get('date'))) throw new CmsError('invalid_query', 400);
              return respond(await radioSchedule(query.get('date'), context));
            }
            if (url.search) throw new CmsError('invalid_query', 400);
            if (visibility) {
              if (request.method === 'GET') return respond(await radioVisibility.status(env));
              await assertMutation(request, identity, env);
              const input = await bodyJson(request, 1024);
              if (!object(input) || Object.keys(input).some(key => !['listenersVisible', 'revision'].includes(key))
                || typeof input.listenersVisible !== 'boolean') throw new CmsError('radio_visibility_invalid_settings', 400);
              revision(input.revision);
              if (!env.CMS_DB) throw new CmsError('cms_storage_not_configured');
              await storeFactory(env).consumeWriteRate(identity.email);
              return respond(await radioVisibility.update(env, input, identity.email));
            }
            if (connecting) {
              if (request.method === 'GET') return respond(await radioConnection.status(env));
              await assertMutation(request, identity, env);
              const input = request.method === 'POST' ? await bodyJson(request, 4096) : null;
              if (!env.CMS_DB) throw new CmsError('cms_storage_not_configured');
              await storeFactory(env).consumeWriteRate(identity.email);
              return respond(request.method === 'POST' ? await radioConnection.connect(env, input) : await radioConnection.disconnect(env));
            }
            if (path.endsWith('/listeners')) return respond(await radioListeners(env, context));
            const snapshot = await radioStatus(context);
            if (env.CMS_DB?.prepare) {
              const sample = Promise.resolve().then(() => radioHistory.record(env, snapshot)).catch(() => {
                try { logger?.error?.(JSON.stringify({ event: 'cms_radio_history_record_failed' })); } catch { /* Recording cannot affect live status. */ }
              });
              if (context?.waitUntil) context.waitUntil(sample);
              else await sample;
            }
            return respond(snapshot);
          }
          if (path === '/api/admin/analytics/website') {
            if (request.method !== 'GET') throw new CmsError('method_not_allowed', 405);
            const origin = request.headers.get('Origin');
            if (origin && origin !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new CmsError('same_origin_required', 403);
            const query = url.searchParams;
            if ([...query.keys()].some(key => !['range', 'refresh'].includes(key))
              || query.getAll('range').length > 1 || query.getAll('refresh').length > 1
              || query.has('refresh') && query.get('refresh') !== '1') throw new CmsError('analytics_invalid_query', 400);
            const range = query.get('range') ?? '28d';
            if (!['7d', '28d', '90d'].includes(range)) throw new CmsError('analytics_invalid_range', 400);
            return respond(await websiteAnalytics(env, { range, refresh: query.get('refresh') === '1', identity: { email: identity.email, sub: identity.sub } }));
          }
          if (!env.CMS_DB) throw new CmsError('cms_storage_not_configured');
          const store = storeFactory(env);
          if (path === '/api/admin/chairman-message' || path.startsWith('/api/admin/chairman-message/')) {
            const origin = request.headers.get('Origin');
            if (origin && origin !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new CmsError('same_origin_required', 403);
            if (url.search) throw new CmsError('invalid_query', 400);
            if (path === '/api/admin/chairman-message' && request.method === 'GET') return respond({ message: await store.chairmanDraft() });
            const saving = path === '/api/admin/chairman-message' && request.method === 'PUT';
            const translating = path === '/api/admin/chairman-message/translate' && request.method === 'POST';
            const publishing = path === '/api/admin/chairman-message/publish' && request.method === 'POST';
            if (!saving && !translating && !publishing) {
              if (['/api/admin/chairman-message', '/api/admin/chairman-message/translate', '/api/admin/chairman-message/publish'].includes(path)) throw new CmsError('method_not_allowed', 405);
              throw new CmsError('not_found', 404);
            }
            await assertMutation(request, identity, env);
            const body = await bodyJson(request, 1024 * 1024);
            const input = saving ? chairmanInput(body) : chairmanCommand(body, translating);
            const current = await store.chairmanDraft();
            if (input.revision !== current.revision) throw new CmsError('revision_conflict', 409);
            const photo = saving ? input.photo_url : current.photo_url;
            if (photo && !await store.mediaExists(photo.slice('/media/'.length))) throw new CmsError('image_not_found', 400);
            if (publishing) {
              if (!current.message_ar || !current.message_en) throw new CmsError('chairman_message_required', 400);
              if (!current.photo_url) throw new CmsError('chairman_photo_required', 400);
              if (current.translation_status !== 'current') throw new CmsError('translation_review_required', 400);
              await store.consumeWriteRate(identity.email);
              return respond({ message: await store.publishChairman(input.revision, identity.email) });
            }
            await store.consumeWriteRate(identity.email);
            const draft = saving ? input : { ...current, message_ar: input.message_ar };
            const translated = await translatedChairmanInput(draft, current, env.AI, { force: translating, logger });
            return respond({ message: await store.saveChairman(translated, identity.email) });
          }
          if (path === '/api/admin/staff' && request.method === 'GET') return respond({ members: await store.list() });
          if (!['POST', 'PUT', 'DELETE'].includes(request.method)) throw new CmsError('method_not_allowed', 405);
          await assertMutation(request, identity, env);
          if (path === '/api/admin/media' && request.method === 'POST') {
            await newsroomIdentity(identity, env);
            if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('multipart/form-data;')) throw new CmsError('multipart_required', 415);
            const bytes = await limitedBody(request, MAX_IMAGE + 16384);
            let form;
            try { form = await new Request(request.url, { method: 'POST', headers: { 'Content-Type': request.headers.get('Content-Type') }, body: bytes }).formData(); }
            catch { throw new CmsError('invalid_multipart', 400); }
            const file = form.get('file');
            if ([...form.keys()].length !== 1 || !file || typeof file.arrayBuffer !== 'function' || file.size < 1) throw new CmsError('image_required', 400);
            if (file.size > MAX_IMAGE) throw new CmsError('image_too_large', 413);
            const imageBytes = new Uint8Array(await file.arrayBuffer());
            const format = detectImage(imageBytes);
            if (file.type !== format.type) throw new CmsError('image_type_mismatch', 400);
            await store.consumeWriteRate(identity.email);
            const key = `${crypto.randomUUID()}.${format.extension}`;
            await store.saveMedia(key, format.type, imageBytes.buffer, identity.email);
            return respond({ image: `/media/${key}` }, 201);
          }
          const match = /^\/api\/admin\/staff\/([^/]+)$/.exec(path);
          const id = match?.[1];
          if (id && !staffId.test(id)) throw new CmsError('not_found', 404);
          if (!(path === '/api/admin/staff' && request.method === 'POST') && !(id && ['PUT', 'DELETE'].includes(request.method))) throw new CmsError('not_found', 404);
          const body = await bodyJson(request, 32768);
          const current = id ? await store.get(id) : null;
          if (id && !current) throw new CmsError('staff_not_found', 404);
          if (request.method === 'DELETE') {
            if (!object(body) || Object.keys(body).some(key => key !== 'revision')) throw new CmsError('unexpected_staff_fields', 400);
            const expected = revision(body.revision);
            if (current.revision !== expected) throw new CmsError('revision_conflict', 409);
            await store.consumeWriteRate(identity.email);
            await store.archive(id, expected, identity.email);
            return respond({ success: true });
          }
          const input = staffInput(body, Boolean(id));
          if (current && current.revision !== input.revision) throw new CmsError('revision_conflict', 409);
          if (input.image.startsWith('/media/')) {
            const key = input.image.slice('/media/'.length);
            if (!imageKey.test(key) || !await store.mediaExists(key)) throw new CmsError('image_not_found', 400);
          } else if (input.image && (!current || input.image !== current.image)) throw new CmsError('uploaded_image_required', 400);
          await store.consumeWriteRate(identity.email);
          const translated = await translatedInput(input, current, env.AI);
          const saved = current ? await store.update(id, translated, identity.email) : await store.create(translated, identity.email);
          return respond({ member: saved }, current ? 200 : 201);
        }
        if (path.startsWith('/api/') || path === '/api') throw new CmsError('not_found', 404);
        if (!['GET', 'HEAD'].includes(request.method)) throw new CmsError('method_not_allowed', 405);
        if (!env.ASSETS?.fetch) throw new CmsError('cms_assets_not_configured');
        const response = await env.ASSETS.fetch(request);
        const assetHeaders = new Headers(response.headers);
        for (const [key, value] of headers) assetHeaders.set(key, value);
        if (assetHeaders.get('Content-Type')?.split(';')[0].trim().toLowerCase() === 'text/html') {
          // Cloudflare reads this header nonce and applies it to its injected bot-detection scripts.
          const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
          assetHeaders.set('Content-Security-Policy', csp.replace("script-src 'self'", `script-src 'self' 'nonce-${nonce}'`));
        }
        return new Response(response.body, { status: response.status, headers: assetHeaders });
      } catch (error) {
        if (error instanceof CmsError) {
          if (Number.isSafeInteger(error.retryAfter) && error.retryAfter > 0 && error.retryAfter <= 3600) headers.set('Retry-After', String(error.retryAfter));
          return respond({ error: error.code }, error.status);
        }
        logger.error(JSON.stringify({ event: 'cms_request_failed' }));
        return respond({ error: 'cms_unavailable' }, 503);
      }
    },
    async scheduled(controller, env, context) {
      // Publishing has its own minute cadence; preserve 15-minute reporting/import work.
      if (controller.cron === '* * * * *') {
        context.waitUntil(newsroomNotifications.drain(env));
        context.waitUntil(staffDirectoryJobs.drain(env));
        if (env.CMS_HR_ENABLED === 'true') context.waitUntil(Promise.resolve().then(() => hrApi.scheduled(env)).catch(() => {
          logger.error(JSON.stringify({ event: 'cms_hr_scheduled_failed' }));
        }));
        if (env.CMS_EXPIRY_ENABLED === 'true') context.waitUntil(Promise.resolve().then(() => publishingCenter.expire(env)).catch(() => {
          logger.error(JSON.stringify({ event: 'cms_publication_expiry_failed' }));
        }));
        if (env.CMS_PUBLISHING_ENABLED === 'true') context.waitUntil(Promise.resolve().then(() => publishingCenter.tick(env)).catch(() => {
          logger.error(JSON.stringify({ event: 'cms_publishing_scheduled_failed' }));
        }));
        return;
      }
      // Check YouTube grants once per hour on the existing reporting cadence.
      // No new cron slot or user interaction is needed for revoked-grant cleanup.
      if (controller.cron === '*/15 * * * *' && Number.isFinite(controller.scheduledTime)
        && new Date(controller.scheduledTime).getUTCMinutes() === 0 && env.CMS_YOUTUBE_CLIENT_ID) {
        context.waitUntil(Promise.resolve().then(async () => {
          try { await youtubeOAuth.reconcile(env); } finally { youtubeAnalytics.clear?.(); youtubeLive.clear?.(); }
        }).catch(() => logger.error(JSON.stringify({ event: 'cms_youtube_oauth_reconcile_failed' }))));
      }
      // Reuse the existing reporting trigger: the free account has no spare
      // cron slots. Its tested D1 budget includes the feed announcement work.
      if (env.CMS_SEARCH_DISCOVERY_ENABLED === 'true') context.waitUntil(Promise.resolve().then(() => publishingDiscovery.synchronize(env)).catch(() => {
        try { logger?.error?.(JSON.stringify({ event: 'cms_publication_discovery_scheduled_failed' })); } catch { /* Keep diagnostics independent. */ }
      }));
      if (env.CMS_SEARCH_DISCOVERY_ENABLED === 'true') context.waitUntil(Promise.resolve().then(() => contentDiscovery.synchronize(env)).catch(() => {
        try { logger?.error?.(JSON.stringify({ event: 'cms_content_discovery_scheduled_failed' })); } catch { /* Keep diagnostics independent. */ }
      }));
      const task = Promise.resolve().then(() => facebookComments.synchronize(env)).catch(error => {
        if (error?.code !== 'facebook_comments_sync_busy') logger.error(JSON.stringify({ event: 'cms_facebook_comments_scheduled_failed' }));
      });
      context.waitUntil(task);
      context.waitUntil(Promise.resolve().then(() => radioHistory.collect(env, context)).catch(() => {
        try { logger?.error?.(JSON.stringify({ event: 'cms_radio_history_scheduled_failed' })); } catch { /* Keep collection independent of diagnostics. */ }
      }));
    },
  };
}

export default createCmsWorker();

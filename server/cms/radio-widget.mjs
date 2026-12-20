import { CmsError } from './errors.mjs';
import { radioScheduleMidnight } from './radio-schedule.mjs';

const COUNTRIES_URL = 'https://broadcast.shoutstream.co.uk:2020/country-stats/8078/?header=true';
const COUNTRIES_ORIGIN = new globalThis.URL(COUNTRIES_URL).origin;
const SCHEDULE_URL = 'https://broadcast.shoutstream.co.uk/controller/Event/332/upcomingEvents';
const MAX_HTML = 262144;

const cleanText = (value, limit = 120) => String(value ?? '').replace(/<[^>]*>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\s+/g, ' ').trim().slice(0, limit);

function countryCodeFromImage(image) {
  const source = image.match(/\ssrc\s*=\s*(["'])(.*?)\1/i)?.[2];
  if (!source) return null;
  try {
    const url = new globalThis.URL(source, COUNTRIES_URL);
    if (url.origin !== COUNTRIES_ORIGIN || url.username || url.password || url.search || url.hash) return null;
    return url.pathname.match(/^\/system\/misc\/geoip\/images\/([a-z]{2})\.png$/)?.[1] || null;
  } catch { return null; }
}

export async function fetchRadioCountries(fetchImpl = globalThis.fetch, signal) {
  const controller = new globalThis.AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = globalThis.setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetchImpl(COUNTRIES_URL, {
      method: 'GET',
      headers: { Accept: 'text/html' },
      credentials: 'omit',
      redirect: 'manual',
      signal: controller.signal,
    });
    if (!response.ok) throw new CmsError('radio_countries_unavailable', 502);
    const text = await response.text();
    if (text.length > MAX_HTML) throw new CmsError('radio_countries_unavailable', 502);
    const countries = [];
    const rowPattern = /<tr[^>]*>\s*<td[^>]*>(<img\b[^>]*>)<\/td>\s*<td[^>]*>([^<]+)<\/td>\s*<td[^>]*>(\d+)<\/td>\s*<\/tr>/gi;
    for (const match of text.matchAll(rowPattern)) {
      const country = cleanText(match[1].match(/\salt\s*=\s*(["'])(.*?)\1/i)?.[2] || match[2], 120);
      const listeners = Number(match[3]);
      if (!country || !Number.isSafeInteger(listeners) || listeners < 0) continue;
      const countryCode = countryCodeFromImage(match[1]);
      countries.push({ country, listeners, ...(countryCode ? { countryCode } : {}) });
      if (countries.length > 250) throw new CmsError('radio_countries_unavailable', 502);
    }

    if (!countries.length) throw new CmsError('radio_countries_unavailable', 502);
    return { countries };
  } catch (error) {
    if (error instanceof CmsError) throw error;
    throw new CmsError('radio_countries_unavailable', 502);
  } finally {
    globalThis.clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

export async function fetchRadioSchedule(start, end, fetchImpl = globalThis.fetch, signal) {
  const dayStart = radioScheduleMidnight(start);
  const dayEnd = radioScheduleMidnight(end);
  if (dayEnd.at <= dayStart.at) {
    throw new CmsError('radio_schedule_invalid_date', 400);
  }
  const url = new globalThis.URL(SCHEDULE_URL);
  url.searchParams.set('start', dayStart.query);
  url.searchParams.set('end', dayEnd.query);
  const controller = new globalThis.AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = globalThis.setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      redirect: 'manual',
      signal: controller.signal,
    });
    if (!response.ok) throw new CmsError('radio_schedule_unavailable', 502);
    const text = await response.text();
    if (text.length > 262144) throw new CmsError('radio_schedule_unavailable', 502);
    const value = JSON.parse(text);
    if (!Array.isArray(value) || value.length > 1000) throw new CmsError('radio_schedule_unavailable', 502);
    return value;
  } catch (error) {
    if (error instanceof CmsError) throw error;
    throw new CmsError('radio_schedule_unavailable', 502);
  } finally {
    globalThis.clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

import { CmsError } from './errors.mjs';

const COUNTRIES_URL = 'https://broadcast.shoutstream.co.uk:2020/country-stats/8078/?header=true';
const MAX_HTML = 262144;

const cleanText = (value, limit = 120) => String(value ?? '').replace(/<[^>]*>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\s+/g, ' ').trim().slice(0, limit);

export async function fetchRadioCountries(fetchImpl = globalThis.fetch, signal) {
  const controller = new globalThis.AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = globalThis.setTimeout(() => controller.abort(), 10000);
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
    const rowPattern = /<tr[^>]*>\s*<td[^>]*><img[^>]*alt=["']([^"']+)["'][^>]*><\/td>\s*<td[^>]*>([^<]+)<\/td>\s*<td[^>]*>(\d+)<\/td>\s*<\/tr>/gi;
    for (const match of text.matchAll(rowPattern)) {
      const country = cleanText(match[1] || match[2], 120);
      const listeners = Number(match[3]);
      if (!country || !Number.isSafeInteger(listeners) || listeners < 0) continue;
      countries.push({ country, listeners });
      if (countries.length === 10) break;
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

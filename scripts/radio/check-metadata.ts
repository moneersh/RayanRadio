import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { SHOUTSTREAM_LINKS } from '../../src/features/radio/config/shoutstream';

const publicOrigins = ['https://rayanfm.net', 'https://www.rayanfm.net'] as const;
const metadataFields = ['station', 'online', 'currentSong', 'currentListeners', 'bitrateKbps', 'format',
  'sampleRateHz', 'coverArt', 'trackHistory', 'updatedAt', 'stale', 'historyUpdatedAt', 'historyStale'];
const bodyLimit = 65536;
const maximumAge = 120000;

class MetadataCheckError extends Error {}

function requireValue(value: unknown, message: string): asserts value {
  if (!value) throw new MetadataCheckError(message);
}

function validTimestamp(value: unknown, now: number): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) return false;
  const at = Date.parse(value);
  const normalized = value.replace(/(?:\.(\d{1,3}))?Z$/, (_match, fraction: string | undefined) => `.${(fraction || '').padEnd(3, '0')}Z`);
  return Number.isFinite(at) && new Date(at).toISOString() === normalized && at <= now + 30000 && now - at < maximumAge;
}

function validMetadata(value: unknown, now: number): value is { online: boolean; stale: boolean } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  if (Object.keys(data).length !== metadataFields.length || metadataFields.some(field => !Object.hasOwn(data, field))) return false;
  const nullableNumber = (number: unknown, maximum: number) => number === null
    || Number.isSafeInteger(number) && Number(number) >= 0 && Number(number) <= maximum;
  if (data.station !== 'Rayan FM' || typeof data.online !== 'boolean' || typeof data.stale !== 'boolean'
    || typeof data.historyStale !== 'boolean' || !validTimestamp(data.updatedAt, now)
    || !(data.currentSong === null || typeof data.currentSong === 'string' && data.currentSong.length <= 1000)
    || !nullableNumber(data.currentListeners, Number.MAX_SAFE_INTEGER)
    || !nullableNumber(data.bitrateKbps, 100000) || !nullableNumber(data.sampleRateHz, 768000)
    || !(data.format === null || typeof data.format === 'string' && data.format.length <= 80)
    || !Array.isArray(data.trackHistory) || data.trackHistory.length > 10
    || data.trackHistory.some(track => typeof track !== 'string' || !track.trim() || track.length > 1000)
    || !(data.historyUpdatedAt === null ? data.trackHistory.length === 0 : validTimestamp(data.historyUpdatedAt, now))) return false;
  if (data.coverArt === null || data.coverArt === '') return true;
  if (typeof data.coverArt !== 'string' || data.coverArt.length > 2048) return false;
  try {
    const url = new URL(data.coverArt);
    return url.protocol === 'https:' && url.hostname === 'broadcast.shoutstream.co.uk' && !url.username && !url.password;
  } catch { return false; }
}

async function readMetadata(response: Response, origin: string, signal: AbortSignal) {
  const cancelBody = () => { void response.body?.cancel().catch(() => {}); };
  if (response.status !== 200 || response.redirected) {
    cancelBody();
    throw new MetadataCheckError(`Metadata endpoint returned HTTP ${response.status}; the full CMS route must be deployed`);
  }
  if (response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    cancelBody();
    throw new MetadataCheckError('Metadata endpoint did not return JSON');
  }
  const vary = (response.headers.get('vary') || '').toLowerCase().split(',').map(value => value.trim());
  if (response.headers.get('access-control-allow-origin') !== origin || !vary.includes('origin')) {
    cancelBody();
    throw new MetadataCheckError('Metadata CORS does not allow this website origin');
  }
  const declaredLength = response.headers.get('content-length');
  if (declaredLength !== null && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > bodyLimit)) {
    cancelBody();
    throw new MetadataCheckError('Metadata response exceeds the size limit');
  }
  requireValue(response.body, 'Metadata endpoint returned an empty response');
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '', bytes = 0;
  try {
    requireValue(!signal.aborted, 'Metadata request timed out');
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      requireValue(bytes <= bodyLimit, 'Metadata response exceeds the size limit');
      text += decoder.decode(value, { stream: true });
    }
    requireValue(!signal.aborted, 'Metadata request timed out');
    try { return JSON.parse(text + decoder.decode()) as unknown; }
    catch { throw new MetadataCheckError('Metadata response is not valid JSON'); }
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}

/** Require the deployed rich metadata API; basic status fallback does not satisfy release parity. */
export async function checkRadioMetadata({ fetcher = globalThis.fetch, now = Date.now, timeoutMs = 10000 }: {
  fetcher?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
} = {}) {
  const checks: { name: string; ok: boolean; detail: string }[] = [];
  for (const origin of publicOrigins) {
    const name = `Public metadata (${new URL(origin).hostname})`;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const operation = (async () => {
        const response = await fetcher(SHOUTSTREAM_LINKS.publicMetadata, {
          method: 'GET', redirect: 'manual', credentials: 'omit', cache: 'no-store', signal: controller.signal,
          headers: { Accept: 'application/json', Origin: origin },
        });
        if (controller.signal.aborted) {
          void response.body?.cancel().catch(() => {});
          throw new MetadataCheckError('Metadata request timed out');
        }
        const data = await readMetadata(response, origin, controller.signal);
        requireValue(validMetadata(data, now()), 'Metadata response does not match the full public contract');
        return `Full metadata contract available; station ${data.online ? 'online' : 'offline'}${data.stale ? ' (delayed data)' : ''}`;
      })();
      const deadline = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new MetadataCheckError('Metadata request timed out'));
        }, timeoutMs);
      });
      const detail = await Promise.race([operation, deadline]);
      checks.push({ name, ok: true, detail });
    } catch (error) {
      // Never print remote bodies, track names, cookies, credentials, or arbitrary fetch errors.
      checks.push({ name, ok: false, detail: error instanceof MetadataCheckError ? error.message : 'Metadata request failed' });
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }
  return { checks, failures: checks.filter(check => !check.ok) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await checkRadioMetadata();
  for (const check of result.checks) process.stdout.write(`${check.ok ? 'PASS' : 'FAIL'} ${check.name}: ${check.detail}\n`);
  if (result.failures.length) process.exitCode = 1;
}

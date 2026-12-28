import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { SHOUTSTREAM_LINKS } from '../../src/features/radio/config/shoutstream';

const allowedHosts = new Set(['broadcast.shoutstream.co.uk', 'shoutstream.co.uk', 'www.shoutstream.co.uk', 'clients.shoutstream.co.uk']);
const siteOrigin = 'https://rayanfm.net';

/** Public GETs only. Audio is sampled and canceled instead of downloading a live stream. */
export async function checkShoutstreamLinks(fetcher: typeof fetch = fetch) {
  const checks: { name: string; ok: boolean; detail: string }[] = [];
  const requireValue = (condition: unknown, message: string) => {
    if (!condition) throw new Error(message);
  };
  const request = async (url: string) => {
    const signal = AbortSignal.timeout(15000);
    let current = new URL(url);
    for (let redirects = 0; redirects <= 3; redirects++) {
      requireValue(current.protocol === 'https:' && allowedHosts.has(current.hostname)
        && !current.username && !current.password, 'Unexpected or insecure redirect destination');
      const response = await fetcher(current.href, {
        method: 'GET', redirect: 'manual', credentials: 'omit', signal,
        headers: { Origin: siteOrigin },
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        const location = response.headers.get('location');
        requireValue(location, 'Redirect has no destination');
        current = new URL(location!, current);
        continue;
      }
      if (response.status !== 200) {
        await response.body?.cancel();
        throw new Error(`HTTP ${response.status}`);
      }
      return response;
    }
    throw new Error('Too many redirects');
  };
  const read = async (response: Response, limit: number, sample = false) => {
    const reader = response.body?.getReader();
    requireValue(reader, 'Empty response');
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader!.read();
        if (done) break;
        if (!value.length) continue;
        if (size + value.length > limit && !sample) throw new Error('Response is too large');
        const chunk = value.subarray(0, limit - size);
        chunks.push(chunk);
        size += chunk.length;
        if (sample && size >= limit) break;
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      return bytes;
    } finally { await reader!.cancel().catch(() => {}); }
  };
  const inspect = async (name: string, action: () => Promise<string>) => {
    try { checks.push({ name, ok: true, detail: await action() }); }
    catch (error) {
      checks.push({ name, ok: false, detail: error instanceof Error ? error.message : 'Request failed' });
    }
  };
  for (const [name, url] of [['Live audio', SHOUTSTREAM_LINKS.stream], ['Legacy direct audio', SHOUTSTREAM_LINKS.directStream]]) {
    await inspect(name, async () => {
      const response = await request(url);
      if (!/^audio\//i.test(response.headers.get('content-type') || '')) {
        await response.body?.cancel();
        throw new Error('Expected audio instead of a web page');
      }
      const bytes = await read(response, 4096, true);
      requireValue(bytes.length > 0, 'Stream returned no audio');
      return 'HTTPS audio received';
    });
  }
  await inspect('Track metadata', async () => {
    const response = await request(SHOUTSTREAM_LINKS.metadata);
    const text = new TextDecoder().decode(await read(response, 262144));
    let data;
    try { data = JSON.parse(text); }
    catch { throw new Error('Metadata response is not valid JSON'); }
    requireValue(['*', siteOrigin].includes(response.headers.get('access-control-allow-origin') || ''),
      'Metadata is not accessible to the website through CORS');
    requireValue(data && data.status === true && /rayan|الريّ?ان/i.test(String(data.servername || '')),
      'Rayan FM metadata is unavailable or the station is offline');
    return 'Rayan FM is online; metadata allows website access';
  });
  for (const [name, url] of [
    ['ShoutStream listening page', SHOUTSTREAM_LINKS.player],
    ['Player provider link', SHOUTSTREAM_LINKS.website],
    ['Footer referral link', SHOUTSTREAM_LINKS.referral],
  ]) {
    await inspect(name, async () => {
      const response = await request(url);
      const html = new TextDecoder().decode(await read(response, 1048576));
      requireValue(/text\/html/i.test(response.headers.get('content-type') || '') && html.length > 100,
        'Expected a usable HTML page');
      if (url === SHOUTSTREAM_LINKS.player) {
        requireValue(/Rayan\s*FM/i.test(html) && /AudioPlayer\/8078/.test(html), 'Station player is missing');
      } else {
        requireValue(/shoutstream/i.test(html), 'Provider page is missing');
      }
      return 'HTTPS page available';
    });
  }
  return { checks, failures: checks.filter(check => !check.ok) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await checkShoutstreamLinks();
  for (const check of result.checks) process.stdout.write(`${check.ok ? 'PASS' : 'FAIL'} ${check.name}: ${check.detail}\n`);
  process.stdout.write('This checks current provider availability; it cannot guarantee future uptime.\n');
  if (result.failures.length) process.exitCode = 1;
}

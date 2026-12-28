import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

// Vitest replaces DEV at transform time. Exercise the production variant of
// the actual browser modules separately to catch preview-only CORS regressions.
test('production bundle routes LAN API reads through the preview and keeps deployed origins', async () => {
  const { outputFiles } = await build({
    stdin: {
      contents: `import { radioConfig } from './src/features/radio/config/radio';
        import { fetchRadioStatus } from './src/features/radio/services/radio-status';
        import { fetchNewsroomAnnouncement } from './src/features/news/services/newsroomAnnouncement';
        export { radioConfig, fetchRadioStatus, fetchNewsroomAnnouncement };`,
      resolveDir: process.cwd(),
    },
    bundle: true, write: false, format: 'esm',
    define: { 'import.meta.env': JSON.stringify({ DEV: false, PROD: true, MODE: 'production' }) },
  });
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  try {
    for (const [page, apiBase] of [
      ['http://192.168.12.138:4174', ''],
      ['https://rayanfm.net', 'https://admin.rayanfm.net'],
    ]) {
      globalThis.window = { location: new URL(page) };
      const reads = [];
      globalThis.fetch = async (url, options) => {
        reads.push(url);
        assert.equal(options.credentials, 'omit');
        return url.endsWith('/status')
          ? Response.json({ station: 'Rayan FM', online: true, currentListeners: null, currentSong: null,
            activeSource: null, updatedAt: new Date().toISOString(), stale: false })
          : Response.json({ announcementAr: '', announcementEn: '', announcementEnabled: false, liveNow: false });
      };
      const source = Buffer.from(outputFiles[0].text).toString('base64');
      const { radioConfig, fetchRadioStatus, fetchNewsroomAnnouncement } =
        await import(`data:text/javascript;base64,${source}#${page}`);
      assert.equal(radioConfig.jsonUrl, `${apiBase || page}/api/radio/metadata`);
      await fetchRadioStatus();
      await fetchNewsroomAnnouncement(new AbortController().signal);
      assert.deepEqual(reads, [`${apiBase}/api/radio/status`, `${apiBase}/api/public/newsroom`]);
    }
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
    globalThis.fetch = originalFetch;
  }
});

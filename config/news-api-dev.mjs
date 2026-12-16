const isNewsApi = path => path === '/api/news' || path.startsWith('/api/news/');

/** Serve the checkout's News API using fresh public data until the CMS is released. */
export function newsApiDev({
  enabled = true,
  apiOrigin = 'https://admin.rayanfm.net',
  siteOrigin = 'https://rayanfm.net',
  fetcher,
} = {}) {
  return {
    name: 'rayan-news-api-dev',
    apply: 'serve',
    configureServer(server) {
      if (!enabled) return;
      server.middlewares.use((request, response, next) => {
        let url;
        try {
          // Keep the real local port so an Origin-bearing read stays same-origin.
          const host = request.headers.host || 'localhost';
          const protocol = request.socket?.encrypted ? 'https:' : 'http:';
          url = new globalThis.URL(request.url || '/', `${protocol}//${host}`);
        } catch { return next(); }
        if (!isNewsApi(url.pathname)) return next();
        const controller = new globalThis.AbortController();
        const abort = () => controller.abort();
        const onClose = () => { if (!response.writableEnded) abort(); };
        request.once('aborted', abort);
        response.once('close', onClose);
        const timeout = globalThis.setTimeout(abort, 8000);
        let stopCancellation = () => {};
        const available = () => !response.destroyed && !response.writableEnded;
        const unavailable = () => {
          if (!available()) return;
          response.writeHead(503, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            'Retry-After': '60',
          });
          response.end(request.method === 'HEAD' ? undefined : JSON.stringify({ error: 'news_unavailable' }));
        };
        if (request.aborted || response.destroyed) abort();
        void (async () => {
          try {
            if (controller.signal.aborted) return;
            const headers = new globalThis.Headers({ Accept: 'application/json' });
            for (const name of ['origin', 'access-control-request-method', 'access-control-request-headers']) {
              if (typeof request.headers[name] === 'string') headers.set(name, request.headers[name]);
            }
            const publicRequest = new globalThis.Request(url, {
              method: request.method || 'GET', headers, signal: controller.signal,
            });
            const operation = (async () => {
              const { readDevelopmentNews } = await server.ssrLoadModule('/server/cms/publishing-dev.mjs');
              controller.signal.throwIfAborted();
              return readDevelopmentNews(publicRequest, { apiOrigin, siteOrigin, fetcher });
            })();
            const cancellation = new Promise((_, reject) => {
              const rejectAborted = () => reject(new Error('news_request_aborted'));
              if (controller.signal.aborted) rejectAborted();
              else controller.signal.addEventListener('abort', rejectAborted, { once: true });
              stopCancellation = () => controller.signal.removeEventListener('abort', rejectAborted);
            });
            const result = await Promise.race([operation, cancellation]);
            // This internal handler bounds its JSON output to 2 MiB.
            const body = await result.text();
            controller.signal.throwIfAborted();
            if (!available()) return;
            response.writeHead(result.status, Object.fromEntries(result.headers));
            response.end(request.method === 'HEAD' ? undefined : body);
          } catch {
            unavailable();
          } finally {
            globalThis.clearTimeout(timeout);
            stopCancellation();
            controller.abort();
            request.removeListener('aborted', abort);
            response.removeListener('close', onClose);
          }
        })();
      });
    },
  };
}

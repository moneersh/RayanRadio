const widgetPaths = new Set(['/api/radio/schedule', '/api/radio/countries']);
const errorStatuses = {
  invalid_query: 400,
  method_not_allowed: 405,
  radio_schedule_invalid_date: 400,
  radio_schedule_unavailable: 502,
  radio_countries_unavailable: 502,
};

/** Run public radio reads from this checkout before Vite's remote API proxy. */
export function radioWidgetDev(enabled = true) {
  return {
    name: 'rayan-radio-widget-dev',
    apply: 'serve',
    configureServer(server) {
      if (!enabled) return;
      server.middlewares.use((request, response, next) => {
        const url = new globalThis.URL(request.url || '/', 'http://localhost');
        if (!widgetPaths.has(url.pathname)) return next();
        const controller = new globalThis.AbortController();
        const abort = () => controller.abort();
        const onClose = () => { if (!response.writableEnded) abort(); };
        request.once('aborted', abort);
        response.once('close', onClose);
        if (request.aborted) abort();
        const send = (status, value) => {
          if (response.destroyed || response.writableEnded) return;
          response.writeHead(status, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          });
          response.end(JSON.stringify(value));
        };
        void (async () => {
          try {
            if (request.method !== 'GET') throw Object.assign(new Error('method_not_allowed'), { code: 'method_not_allowed' });
            const schedule = url.pathname === '/api/radio/schedule';
            const start = url.searchParams.get('start');
            const end = url.searchParams.get('end');
            if (schedule ? url.searchParams.size !== 2 || !start || !end : Boolean(url.search)) {
              throw Object.assign(new Error('invalid_query'), { code: 'invalid_query' });
            }
            // Vite invalidates this module when backend source files change.
            const { fetchRadioSchedule, fetchRadioCountries } = await server.ssrLoadModule('/server/cms/radio-widget.mjs');
            if (controller.signal.aborted) return;
            const data = schedule
              ? await fetchRadioSchedule(start, end, undefined, controller.signal)
              : await fetchRadioCountries(undefined, controller.signal);
            send(200, data);
          } catch (error) {
            const fallback = url.pathname === '/api/radio/schedule' ? 'radio_schedule_unavailable' : 'radio_countries_unavailable';
            const code = Object.hasOwn(errorStatuses, error?.code) ? error.code : fallback;
            send(errorStatuses[code], { error: code });
          } finally {
            request.removeListener('aborted', abort);
            response.removeListener('close', onClose);
          }
        })();
      });
    },
  };
}

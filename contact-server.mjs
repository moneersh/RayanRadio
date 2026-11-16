#!/usr/bin/env node
import express from 'express';
import helmet from 'helmet';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createContactRuntime, loadContactEnv } from './server/contact/runtime.mjs';

loadContactEnv();
const root = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));

try {
  if (process.env.CONTACT_SERVE_STATIC === 'true' && !existsSync(path.join(root, 'dist/index.html'))) throw new Error('Build the Vue site before serving it: npm run build');
  const contact = createContactRuntime();
  app.use('/api/contact', contact.router);
  app.get('/api/health', (_req, res) => res.set('Cache-Control', 'no-store').json({ status: 'ok' }));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }));
  if (process.env.CONTACT_SERVE_STATIC === 'true') {
    const dist = path.join(root, 'dist');
    app.use(express.static(dist, { dotfiles: 'deny' }));
    app.use((req, res) => {
      if (req.method !== 'GET' || path.extname(req.path)) return res.status(404).end();
      res.sendFile(path.join(dist, 'index.html'));
    });
  }
  const host = process.env.CONTACT_API_HOST || '127.0.0.1';
  const port = Number(process.env.PORT || process.env.CONTACT_API_PORT || 3001);
  const server = app.listen(port, host, () => console.log(`Rayan FM contact backend listening on http://${host}:${port}`));
  server.on('error', async () => { console.error('Contact backend failed to listen.'); await contact.close(); process.exitCode = 1; });
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  server.maxHeadersCount = 50;
  let closing = false;
  async function shutdown() {
    if (closing) return;
    closing = true;
    server.close();
    server.closeIdleConnections();
    const deadline = setTimeout(() => process.exit(1), 30000);
    deadline.unref();
    await contact.close();
    clearTimeout(deadline);
  }
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

import dotenv from 'dotenv';
import path from 'node:path';
import { ContactStore } from './store.mjs';
import { createGoogleClient, CONTACT_SENDER } from './google.mjs';
import { createContactService } from './service.mjs';
import { createContactRouter } from './http.mjs';

export function loadContactEnv() {
  dotenv.config({ path: '.contact-google.env', quiet: true });
  dotenv.config({ path: '.env.contact.local', quiet: true });
  dotenv.config({ quiet: true });
}

export function createContactRuntime({ env = process.env, logger = console } = {}) {
  for (const key of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN']) {
    if (!env[key]?.trim()) throw new Error(`Configure ${key} with npm run contact:authorize before starting the backend.`);
  }
  if (env.GOOGLE_AUTHORIZED_EMAIL !== CONTACT_SENDER) throw new Error('Authorize the station account with npm run contact:authorize first.');
  if (!env.CONTACT_CHALLENGE_SECRET || env.CONTACT_CHALLENGE_SECRET.length < 32) throw new Error('Set a random CONTACT_CHALLENGE_SECRET of at least 32 characters.');
  const dataDir = path.resolve(env.CONTACT_DATA_DIR || '.contact-data');
  for (const folder of ['public', 'dist', 'src']) {
    const relative = path.relative(path.resolve(folder), dataDir);
    if (relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) throw new Error('CONTACT_DATA_DIR must be outside public, dist and src.');
  }
  const origins = (env.CONTACT_ALLOWED_ORIGINS || (env.NODE_ENV === 'production' ? 'https://rayanfm.net,https://www.rayanfm.net' : 'http://localhost:3000,http://localhost:4173,https://rayanfm.net,https://www.rayanfm.net')).split(',').map(value => value.trim()).filter(Boolean);
  for (const origin of origins) {
    const url = new URL(origin);
    if (url.origin !== origin || (env.NODE_ENV === 'production' && url.protocol !== 'https:')) throw new Error('CONTACT_ALLOWED_ORIGINS must contain exact origins; use HTTPS in production.');
  }
  const clientIpHeader = (env.CONTACT_CLIENT_IP_HEADER || 'x-forwarded-for').toLowerCase();
  if (!['x-forwarded-for', 'cf-connecting-ip'].includes(clientIpHeader)) throw new Error('CONTACT_CLIENT_IP_HEADER must be x-forwarded-for or cf-connecting-ip.');
  const store = new ContactStore(dataDir);
  const service = createContactService({ store, google: createGoogleClient({ env }), secret: env.CONTACT_CHALLENGE_SECRET, logger });
  const router = createContactRouter({ service, origins, trustProxy: env.CONTACT_TRUST_PROXY === 'true', clientIpHeader, logger });
  const timer = setInterval(() => { void service.processPending(); }, 15000);
  timer.unref();
  void service.processPending();
  return { router, store, async close() { clearInterval(timer); await service.close(); } };
}

import { handlePublishingApi } from './publishing-api.mjs';
import { createPublishedNewsSource } from './publishing-dev-source.mjs';

/** Keep the adapter, handler and typed errors in the same Vite SSR module graph. */
export function readDevelopmentNews(request, options = {}) {
  const source = createPublishedNewsSource({ ...options, signal: request.signal });
  return handlePublishingApi(request, {}, source);
}

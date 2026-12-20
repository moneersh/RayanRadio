import type { Plugin } from 'vite';

export function radioMetadataDev(options?: {
  enabled?: boolean;
  apiOrigin?: string;
  siteOrigin?: string;
  fetcher?: typeof fetch;
  now?: () => number;
}): Plugin;

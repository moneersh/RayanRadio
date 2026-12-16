import { WorkerEntrypoint } from 'cloudflare:workers';
import { createYouTubeSyncAdmin } from './sync-admin.mjs';
export { default } from './worker.mjs';

// Named RPC entrypoint is accessible to bound Workers, not public HTTP URLs.
export class YouTubeSyncService extends WorkerEntrypoint {
  status() { return createYouTubeSyncAdmin(this.env).status(); }
  syncNow() { return createYouTubeSyncAdmin(this.env).syncNow(); }
}

import { WorkerEntrypoint } from 'cloudflare:workers';
import { createHrEmailHandler } from './hr-email.mjs';
export { default } from './worker.mjs';

// Only account-owned service bindings can select this entrypoint. Public HTTP
// continues to use the unchanged contact API's default fetch handler.
export class HrEmailService extends WorkerEntrypoint {
  async fetch(request) { return createHrEmailHandler()(request, this.env); }
}

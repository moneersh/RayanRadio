import { WorkerEntrypoint } from 'cloudflare:workers';
import { createHrEmailHandler } from './hr-email.mjs';
import { createHrContactsHandler } from './hr-contacts.mjs';
import { createNewsroomEmailHandler } from './newsroom-email.mjs';
import { createStaffDirectoryHandler } from './staff-directory.mjs';
export { default } from './worker.mjs';

// Only account-owned service bindings can select this entrypoint. Public HTTP
// continues to use the unchanged contact API's default fetch handler.
export class HrEmailService extends WorkerEntrypoint {
  async fetch(request) { return createHrEmailHandler()(request, this.env); }
}

export class HrContactsService extends WorkerEntrypoint {
  async fetch(request) { return createHrContactsHandler()(request, this.env); }
}

export class StaffDirectoryService extends WorkerEntrypoint {
  async fetch(request) { return createStaffDirectoryHandler()(request, this.env); }
}

export class NewsroomEmailService extends WorkerEntrypoint {
  async fetch(request) { return createNewsroomEmailHandler()(request, this.env); }
}

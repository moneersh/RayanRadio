import { createHrEmailHandler } from './hr-email.mjs';
import { NEWSROOM_NOTIFICATION_EVENTS } from '../../shared/newsroom-notifications.mjs';

/** Same durable Gmail receipts as recruitment, with a separate event allowlist. */
export function createNewsroomEmailHandler(options = {}) {
  return createHrEmailHandler({ ...options, events: new Set(NEWSROOM_NOTIFICATION_EVENTS) });
}

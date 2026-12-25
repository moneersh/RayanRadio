import type { NewsroomAnnouncement } from '../../../../shared/newsroom-announcement.mjs';
import { fetchNewsroomAnnouncement } from './newsroomAnnouncement';

// Browsers clamp longer delays to a few milliseconds. Recheck in bounded steps.
export const MAX_ANNOUNCEMENT_TIMER_DELAY = 2_147_483_647;

/** Poll for edits and retire both the text and live state at their own deadline. */
export function watchNewsroomAnnouncement(
  publish: (value: NewsroomAnnouncement | null) => void,
  initial: NewsroomAnnouncement | null = null,
  sameOrigin = false,
) {
  let active = true, generation = 0;
  let value = initial;
  let request: AbortController | undefined;
  let requestTimeout: ReturnType<typeof setTimeout> | undefined;
  let expiryTimer: ReturnType<typeof setTimeout> | undefined;

  function checkExpiry() {
    clearTimeout(expiryTimer);
    if (!active) return;
    const deadline = value?.expiresAt == null ? null : Date.parse(value.expiresAt);
    if (deadline !== null && (!Number.isFinite(deadline) || deadline <= Date.now())) value = null;
    publish(value);
    if (value && deadline !== null) expiryTimer = setTimeout(checkExpiry,
      Math.min(MAX_ANNOUNCEMENT_TIMER_DELAY, Math.max(1, deadline - Date.now())));
  }

  async function refresh() {
    checkExpiry();
    if (!active || document.visibilityState === 'hidden') return;
    request?.abort();
    clearTimeout(requestTimeout);
    const current = ++generation;
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(() => controller.abort(), 8000);
    requestTimeout = timeout;
    try {
      const next = await fetchNewsroomAnnouncement(controller.signal, sameOrigin);
      if (active && current === generation && !controller.signal.aborted) { value = next; checkExpiry(); }
    } catch {
      if (active && current === generation) { value = null; checkExpiry(); }
    } finally { clearTimeout(timeout); }
  }

  checkExpiry();
  void refresh();
  const interval = setInterval(() => void refresh(), 60000);
  const resume = () => { void refresh(); };
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('pageshow', resume);
  return () => {
    active = false;
    generation++;
    request?.abort();
    clearTimeout(requestTimeout);
    clearTimeout(expiryTimer);
    clearInterval(interval);
    document.removeEventListener('visibilitychange', resume);
    window.removeEventListener('pageshow', resume);
  };
}

import { renderNewsroomAnnouncement } from '../../../../shared/newsroom-announcement.mjs';
import { parseNewsroomAnnouncement } from './newsroomAnnouncement';
import { watchNewsroomAnnouncement } from './newsroomAnnouncementWatcher';

/** Keep server-rendered pages current even when the main Vue app cannot start. */
export function installBreakingNews() {
  for (const root of document.querySelectorAll<HTMLElement>('[data-breaking-news-root]')) {
    if (root.dataset.breakingNewsInstalled) continue;
    root.dataset.breakingNewsInstalled = 'true';
    const locale = root.dataset.breakingNewsLocale === 'en' ? 'en' : 'ar';
    let initial = null;
    try { initial = parseNewsroomAnnouncement(JSON.parse(root.dataset.breakingNewsInitial || 'null')); } catch { /* Hide invalid initial state. */ }
    root.removeAttribute('data-breaking-news-initial');
    const stop = watchNewsroomAnnouncement(value => {
      root.innerHTML = value ? renderNewsroomAnnouncement(value, locale) : '';
    }, initial, true);
    // Vue replaces its prerendered main contents in one operation. Retire the
    // fallback's requests/listeners immediately so only the mounted bar polls.
    const observer = new MutationObserver(() => {
      if (!root.isConnected) { stop(); observer.disconnect(); }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
}

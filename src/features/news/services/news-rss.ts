import { newsRssOptions } from '../../../../shared/news-rss.mjs';
import { writeClipboardText } from '../../../utils/clipboard';

export function installNewsRss(document: Document = window.document) {
  const options = newsRssOptions(document.documentElement.lang === 'ar' ? 'ar' : 'en');
  for (const panel of document.querySelectorAll<HTMLElement>('[data-news-rss]')) {
    const feedback = panel.querySelector('[data-news-rss-feedback]');
    for (const button of panel.querySelectorAll<HTMLButtonElement>('[data-news-rss-copy]')) {
      button.addEventListener('click', async () => {
        const field = button.closest('.news-rss-row')?.querySelector('input');
        if (!field) return;
        const copied = await writeClipboardText(field.value);
        if (feedback) feedback.textContent = copied ? options.copied : options.manual;
        if (!copied) { field.focus(); field.select(); }
      });
    }
  }
}

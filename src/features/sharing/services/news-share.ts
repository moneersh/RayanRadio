import QRCode from 'qrcode';
import {
  buildShareLinks,
  normalizeSharePayload,
  shareCopyText,
  SHARE_PLATFORMS,
  SHARE_PLATFORM_LABELS,
  type NormalizedSharePayload,
  type ShareCopyKind,
  type SharePlatformId,
} from '../../../../shared/share-targets.mjs';
import { NEWS_SHARE_COPY } from '../../../../shared/news-share-copy.mjs';
import { writeClipboardText } from '../../../utils/clipboard';

type NewsSharePayload = NormalizedSharePayload & { full: boolean };
type ShareNavigator = {
  share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
  canShare?: (data?: { title?: string; text?: string; url?: string }) => boolean;
};
type ShareWindow = Window & {
  gtag?: (...command: unknown[]) => void;
  dataLayer?: unknown[];
  isSecureContext?: boolean;
};

function payloadFromTrigger(trigger: HTMLElement, doc: Document, attribution: string): NewsSharePayload {
  const attr = (name: string) => trigger.getAttribute(name) || '';
  const fallbackUrl = doc.defaultView?.location.href || 'https://rayanfm.net/news/';
  const normalized = normalizeSharePayload({
    url: attr('data-share-url') || fallbackUrl,
    title: attr('data-share-title'),
    description: attr('data-share-description'),
    content: attr('data-share-content'),
    image: attr('data-share-image'),
    streamUrl: attr('data-share-stream-url'),
    type: attr('data-share-type') || 'news',
    id: attr('data-share-id'),
    attribution,
  });
  return { ...normalized, full: attr('data-share-full') === 'true' };
}

function shareNavigator(doc: Document): ShareNavigator | undefined {
  if (typeof navigator !== 'undefined' && navigator) return navigator as unknown as ShareNavigator;
  return doc.defaultView?.navigator as unknown as ShareNavigator | undefined;
}

function canShareNatively(payload: NormalizedSharePayload, doc: Document): boolean {
  const nav = shareNavigator(doc);
  if (typeof nav?.share !== 'function') return false;
  const view = doc.defaultView as ShareWindow | null;
  if (view && view.isSecureContext === false) return false;
  if (typeof nav.canShare === 'function') {
    try {
      if (!nav.canShare({ title: payload.title, url: payload.url })) return false;
    } catch { return false; }
  }
  return true;
}

function isMobileShareDevice(doc: Document): boolean {
  const view = doc.defaultView;
  if (!view || typeof view.matchMedia !== 'function') return false;
  const coarse = view.matchMedia('(pointer: coarse)').matches;
  return coarse && (view.matchMedia('(max-width: 767px)').matches || view.matchMedia('(hover: none)').matches);
}

/** Enhance the server-rendered news shell with Rayan Smart Share. */
export function installNewsShare(doc: Document = window.document) {
  const dialog = doc.querySelector<HTMLElement>('[data-news-share-dialog]');
  if (!dialog) return () => {};
  const view = doc.defaultView as ShareWindow | null;
  const locale = doc.documentElement.lang === 'en' ? 'en' : 'ar';
  const copy = NEWS_SHARE_COPY[locale];
  const panel = dialog.querySelector<HTMLElement>('.news-share-dialog');
  const closeButton = dialog.querySelector<HTMLButtonElement>('[data-news-share-close]');
  const nativeButton = dialog.querySelector<HTMLButtonElement>('[data-news-share-native]');
  const media = dialog.querySelector<HTMLElement>('[data-news-share-media]');
  const kind = dialog.querySelector<HTMLElement>('[data-news-share-kind]');
  const previewTitle = dialog.querySelector<HTMLElement>('[data-news-share-preview-title]');
  const previewDescription = dialog.querySelector<HTMLElement>('[data-news-share-description]');
  const status = dialog.querySelector<HTMLElement>('[data-news-share-status]');
  const copyContentLabel = dialog.querySelector<HTMLElement>('[data-news-share-copy-label="content"]');
  const qrCanvas = dialog.querySelector<HTMLCanvasElement>('[data-news-share-qr]');
  const qrTitle = dialog.querySelector<HTMLElement>('[data-news-share-qr-title]');
  const qrFallback = dialog.querySelector<HTMLElement>('[data-news-share-qr-fallback]');
  const platformLinks = {} as Record<SharePlatformId, HTMLAnchorElement | null>;
  for (const platform of SHARE_PLATFORMS) {
    platformLinks[platform] = dialog.querySelector<HTMLAnchorElement>(`[data-news-share-platform="${platform}"]`);
  }

  let activePayload: NewsSharePayload | null = null;
  let activeTrigger: HTMLElement | null = null;
  let qrVersion = 0;
  let destroyed = false;

  const setStatus = (message: string, tone: 'success' | 'error' | '' = '') => {
    if (!status) return;
    status.textContent = message;
    status.className = `news-share-status${tone ? ` ${tone}` : ''}`;
  };

  const trackShare = (payload: NewsSharePayload, method: string) => {
    if (!view) return;
    const parameters = {
      content_type: payload.type,
      content_id: payload.id || payload.url,
      share_method: method,
      page_location: view.location.href.split(/[?#]/, 1)[0],
      page_title: doc.title,
      language: locale,
    };
    if (typeof view.gtag === 'function') {
      view.gtag('event', 'rayan_content_share', parameters);
      return;
    }
    const queue = view.dataLayer ||= [];
    function enqueue(..._command: unknown[]) {
      // Match the Arguments entries expected by the existing Google tag.
      // eslint-disable-next-line prefer-rest-params
      queue.push(arguments);
    }
    enqueue('event', 'rayan_content_share', parameters);
  };

  const renderQr = (url: string, title: string) => {
    if (!qrCanvas) return;
    const version = ++qrVersion;
    if (qrTitle) {
      qrTitle.hidden = false;
      qrTitle.textContent = copy.qrTitle;
    }
    if (qrFallback) qrFallback.hidden = true;
    qrCanvas.hidden = false;
    qrCanvas.setAttribute('aria-label', copy.qrLabel.replace('{title}', title || 'Rayan FM 90.2'));
    void Promise.resolve()
      .then(() => QRCode.toCanvas(qrCanvas, url, {
        width: 126,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#25397cff', light: '#ffffffff' },
      }))
      .catch(() => {
        if (version !== qrVersion) return;
        qrCanvas.hidden = true;
        if (qrTitle) qrTitle.hidden = true;
        if (qrFallback) qrFallback.hidden = false;
      });
  };

  const populate = (payload: NewsSharePayload) => {
    dialog.dir = locale === 'ar' ? 'rtl' : 'ltr';
    if (kind) kind.textContent = copy.types[payload.type] || copy.types.page;
    if (previewTitle) previewTitle.textContent = payload.title || 'Rayan FM 90.2';
    if (previewDescription) {
      previewDescription.textContent = payload.description;
      previewDescription.hidden = !payload.description;
    }
    if (media) {
      media.replaceChildren();
      let imageUrl = '';
      try {
        const parsed = new URL(payload.image);
        if (parsed.protocol === 'https:') imageUrl = parsed.href;
      } catch { imageUrl = ''; }
      if (imageUrl) {
        const image = doc.createElement('img');
        image.src = imageUrl;
        image.alt = '';
        image.loading = 'lazy';
        image.decoding = 'async';
        image.addEventListener('error', () => image.remove(), { once: true });
        media.appendChild(image);
      }
    }
    const links = buildShareLinks(payload);
    for (const platform of SHARE_PLATFORMS) {
      const link = platformLinks[platform];
      if (!link) continue;
      const href = links[platform];
      if (!href) {
        link.removeAttribute('href');
        continue;
      }
      link.setAttribute('href', href);
      link.setAttribute('aria-label', copy.shareOn.replace('{platform}', SHARE_PLATFORM_LABELS[platform]));
      if (platform === 'email') {
        link.removeAttribute('target');
        link.setAttribute('rel', 'noopener');
      } else {
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener noreferrer');
      }
    }
    if (copyContentLabel) copyContentLabel.textContent = payload.full ? copy.copyFullContent : copy.copyContent;
    const streamCopy = dialog.querySelector<HTMLButtonElement>('[data-news-share-copy="stream"]');
    if (streamCopy) streamCopy.hidden = !payload.streamUrl;
    if (nativeButton) nativeButton.hidden = !canShareNatively(payload, doc);
    setStatus('');
    if (payload.url && qrCanvas) renderQr(payload.url, payload.title);
  };

  const closeDialog = (restoreFocus = true) => {
    if (dialog.hidden) return;
    dialog.hidden = true;
    doc.body.classList.remove('news-share-open');
    const trigger = activeTrigger;
    activeTrigger = null;
    if (trigger) {
      trigger.setAttribute('aria-expanded', 'false');
      if (restoreFocus) trigger.focus({ preventScroll: true });
    }
  };

  const openDialog = (trigger: HTMLElement, payload: NewsSharePayload, failed = false) => {
    activeTrigger = trigger;
    trigger.setAttribute('aria-expanded', 'true');
    dialog.hidden = false;
    doc.body.classList.add('news-share-open');
    populate(payload);
    if (failed) setStatus(copy.shareFailed, 'error');
    (closeButton || panel)?.focus({ preventScroll: true });
  };

  const shareNative = async (payload: NewsSharePayload): Promise<'shared' | 'cancelled' | 'failed' | 'unavailable'> => {
    const nav = shareNavigator(doc);
    if (!canShareNatively(payload, doc) || typeof nav?.share !== 'function') return 'unavailable';
    try {
      await nav.share({ title: payload.title, text: payload.title, url: payload.url });
      trackShare(payload, 'native');
      return 'shared';
    } catch (error) {
      if ((error as DOMException | undefined)?.name === 'AbortError') return 'cancelled';
      return 'failed';
    }
  };

  const handleTrigger = async (trigger: HTMLElement) => {
    if (destroyed) return;
    const payload = payloadFromTrigger(trigger, doc, copy.attribution);
    activePayload = payload;
    if (isMobileShareDevice(doc) && canShareNatively(payload, doc)) {
      const result = await shareNative(payload);
      if (destroyed || result === 'shared' || result === 'cancelled') {
        if (!destroyed && result === 'shared') trigger.setAttribute('aria-expanded', 'false');
        return;
      }
      openDialog(trigger, payload, result === 'failed');
      return;
    }
    openDialog(trigger, payload);
  };

  const handleCopy = async (button: HTMLElement) => {
    if (!activePayload) return;
    const kindName = button.getAttribute('data-news-share-copy');
    if (!['link', 'headline', 'content', 'stream'].includes(kindName || '') || kindName === 'stream' && !activePayload.streamUrl) return;
    const shareKind = kindName as ShareCopyKind;
    const copied = await writeClipboardText(shareCopyText(shareKind, activePayload));
    if (!copied) {
      setStatus(copy.copyFailed, 'error');
      return;
    }
    setStatus(kindName === 'link' ? copy.linkCopied : kindName === 'headline' ? copy.headlineCopied
      : kindName === 'stream' ? copy.streamCopied : copy.contentCopied, 'success');
    trackShare(activePayload, kindName === 'link' ? 'copy_link' : kindName === 'headline' ? 'copy_headline'
      : kindName === 'stream' ? 'copy_stream' : 'copy_content');
  };

  const handleNative = async () => {
    if (!activePayload) return;
    const result = await shareNative(activePayload);
    if (result === 'shared') closeDialog();
    else if (result === 'failed') setStatus(copy.shareFailed, 'error');
  };

  const focusableItems = () => panel
    ? [...panel.querySelectorAll<HTMLElement>('a[href], button:not([disabled]):not([hidden])')]
      .filter(item => !item.closest('[hidden]'))
    : [];

  const onClick = (event: MouseEvent) => {
    if (destroyed || event.defaultPrevented || event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const trigger = target.closest<HTMLElement>('[data-news-share]');
    if (trigger) {
      event.preventDefault();
      void handleTrigger(trigger);
      return;
    }
    if (dialog.hidden) return;
    if (target.closest('[data-news-share-close]')) {
      event.preventDefault();
      closeDialog();
      return;
    }
    const nativeTrigger = target.closest<HTMLElement>('[data-news-share-native]');
    if (nativeTrigger) {
      event.preventDefault();
      void handleNative();
      return;
    }
    const copyTrigger = target.closest<HTMLElement>('[data-news-share-copy]');
    if (copyTrigger) {
      event.preventDefault();
      void handleCopy(copyTrigger);
      return;
    }
    const platform = target.closest<HTMLElement>('[data-news-share-platform]');
    if (platform && activePayload && activePayload.url) {
      trackShare(activePayload, platform.getAttribute('data-news-share-platform') || '');
      if (platform.tagName === 'A') {
        // Let the browser follow the direct share destination, then restore the page.
        view?.setTimeout(() => { if (!destroyed) closeDialog(); }, 0);
      } else closeDialog();
      return;
    }
    if (event.target === dialog) {
      event.preventDefault();
      closeDialog();
    }
  };

  const onKeydown = (event: KeyboardEvent) => {
    if (destroyed || dialog.hidden) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeDialog();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = focusableItems();
    if (!items.length) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = doc.activeElement;
    if (event.shiftKey && (active === first || !panel?.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const onPageHide = (event: PageTransitionEvent) => {
    if (!event.persisted) destroy();
  };
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    closeDialog(false);
    doc.removeEventListener('click', onClick);
    doc.removeEventListener('keydown', onKeydown);
    view?.removeEventListener('pagehide', onPageHide);
    doc.body.classList.remove('news-share-open');
    doc.querySelectorAll<HTMLElement>('[data-news-share][aria-expanded]').forEach(trigger => trigger.setAttribute('aria-expanded', 'false'));
  };

  doc.addEventListener('click', onClick);
  doc.addEventListener('keydown', onKeydown);
  view?.addEventListener('pagehide', onPageHide);
  return destroy;
}

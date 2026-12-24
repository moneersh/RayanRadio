import { FOOTER_COMMUNITY_COPY } from '../../../../shared/footer-community.mjs';
import { writeClipboardText } from '../../../utils/clipboard';

interface ChannelLink {
  key: string;
  name: string;
  url: string;
}

function configuredChannels(section: HTMLElement): ChannelLink[] {
  return [...section.querySelectorAll<HTMLAnchorElement>('a.social-link[data-platform]')].flatMap(link => {
    if (link.closest('.footer-community') !== section) return [];
    const key = link.getAttribute('data-platform') || '';
    const name = link.querySelector('.social-name')?.textContent?.trim() || '';
    const url = link.getAttribute('href')?.trim() || '';
    if (!key || !name || !url) return [];
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return [];
    } catch { return []; }
    return [{ key, name, url }];
  });
}

/** Small, shared enhancement for Vue and server-rendered community footers. */
export function installFooterSharing(root: ParentNode = document): () => void {
  const node = root as ParentNode & Node;
  const doc = node.ownerDocument || node as Document;
  const eventRoot = root as ParentNode & EventTarget;
  const pending = new Set<HTMLButtonElement>();
  let destroyed = false;

  const handleShare = async (button: HTMLButtonElement, section: HTMLElement) => {
    const locale = section.getAttribute('data-footer-locale') === 'en' ? 'en' : 'ar';
    const copy = FOOTER_COMMUNITY_COPY[locale].sharing;
    const key = button.getAttribute('data-footer-share');
    const channels = configuredChannels(section).filter(channel => key === 'all' || channel.key === key);
    if (!channels.length) return;

    const all = key === 'all';
    const title = all ? copy.title : `Rayan FM · ${channels[0].name}`;
    const text = channels.map(channel => `${channel.name}: ${channel.url}`).join('\n');
    const payload: ShareData = all ? { title, text } : { title, url: channels[0].url };
    const copiedText = all ? `${title}\n${text}` : channels[0].url;
    const status = section.querySelector<HTMLElement>('[data-footer-share-status]');
    const setStatus = (message = '') => {
      if (destroyed || !status) return;
      status.textContent = message;
      status.hidden = !message;
    };

    pending.add(button);
    button.disabled = true;
    setStatus();
    try {
      const nav = typeof navigator === 'undefined' ? doc.defaultView?.navigator : navigator;
      let nativeAvailable = typeof nav?.share === 'function' && doc.defaultView?.isSecureContext !== false;
      if (nativeAvailable && typeof nav?.canShare === 'function') {
        try { nativeAvailable = nav.canShare(payload); } catch { nativeAvailable = false; }
      }
      if (nativeAvailable && nav) {
        try {
          await nav.share(payload);
          setStatus(copy.shared);
          return;
        } catch (error) {
          if (destroyed || (error as { name?: string } | undefined)?.name === 'AbortError') return;
        }
      }
      if (destroyed) return;
      const copied = await writeClipboardText(copiedText);
      setStatus(copied ? all ? copy.copiedAll : copy.copied : copy.failed);
    } finally {
      pending.delete(button);
      if (!destroyed) button.disabled = false;
    }
  };

  const onClick = (event: Event) => {
    if (destroyed || event.defaultPrevented || event instanceof MouseEvent && event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest<HTMLButtonElement>('button[data-footer-share]');
    const section = button?.closest<HTMLElement>('.footer-community');
    if (!button || !section || !node.contains(section) || button.disabled || pending.has(button)) return;
    event.preventDefault();
    void handleShare(button, section);
  };

  eventRoot.addEventListener('click', onClick);
  return () => {
    if (destroyed) return;
    destroyed = true;
    eventRoot.removeEventListener('click', onClick);
    for (const button of pending) button.disabled = false;
    pending.clear();
  };
}

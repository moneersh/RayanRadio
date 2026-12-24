import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFooterSharing } from '../../src/features/sharing/services/footer-share';
import { writeClipboardText } from '../../src/utils/clipboard';
import { FOOTER_COMMUNITY_COPY } from '../../shared/footer-community.mjs';

vi.mock('../../src/utils/clipboard', () => ({ writeClipboardText: vi.fn() }));

const writeText = vi.mocked(writeClipboardText);
let cleanup: (() => void) | undefined;

function createDom(locale: 'ar' | 'en' = 'en') {
  document.body.innerHTML = `<section class="footer-community" data-footer-locale="${locale}">
    <button type="button" data-footer-share="all"><span data-footer-share-label>Share all</span></button>
    <div><a class="social-link" data-platform="facebook" href="https://www.facebook.com/RayanFMRadio"><strong class="social-name">Facebook</strong></a>
      <button type="button" data-footer-share="facebook"><span data-footer-share-label>Share</span></button></div>
    <div><a class="social-link" data-platform="linkedin" href="https://www.linkedin.com/company/rayanfm/posts/"><strong class="social-name">LinkedIn</strong></a>
      <button type="button" data-footer-share="linkedin"><span data-footer-share-label>Share</span></button></div>
    <p data-footer-share-status role="status" hidden></p></section>`;
  const section = document.querySelector<HTMLElement>('.footer-community')!;
  cleanup = installFooterSharing(section);
  return section;
}

const button = (key: string) => document.querySelector<HTMLButtonElement>(`button[data-footer-share="${key}"]`)!;
const status = () => document.querySelector<HTMLElement>('[data-footer-share-status]')!;
async function click(key: string) {
  button(key).click();
  await new Promise(resolve => setTimeout(resolve, 0));
}

beforeEach(() => {
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', {});
  writeText.mockReset();
  writeText.mockResolvedValue(true);
});

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('community footer sharing', () => {
  it('opens native sharing immediately with only the chosen profile URL', async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { share });
    createDom();
    const trigger = button('linkedin');
    trigger.click();
    expect(share).toHaveBeenCalledWith({
      title: 'Rayan FM · LinkedIn', url: 'https://www.linkedin.com/company/rayanfm/posts/',
    });
    expect(trigger.disabled).toBe(true);
    expect(button('facebook').disabled).toBe(false);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(trigger.disabled).toBe(false);
    expect(status().textContent).toBe(FOOTER_COMMUNITY_COPY.en.sharing.shared);
    expect(status().hidden).toBe(false);
    expect(writeText).not.toHaveBeenCalled();
    expect(document.querySelector('.social-name')?.textContent).toBe('Facebook');
  });

  it('shares all configured channels in display order without a misleading single URL', async () => {
    const share = vi.fn(async () => undefined);
    const canShare = vi.fn(() => true);
    vi.stubGlobal('navigator', { share, canShare });
    createDom();
    await click('all');
    const expected = {
      title: FOOTER_COMMUNITY_COPY.en.sharing.title,
      text: 'Facebook: https://www.facebook.com/RayanFMRadio\nLinkedIn: https://www.linkedin.com/company/rayanfm/posts/',
    };
    expect(canShare).toHaveBeenCalledWith(expected);
    expect(share).toHaveBeenCalledWith(expected);
  });

  it.each(['ar', 'en'] as const)('copies an individual URL and then all links with localized feedback in %s', async locale => {
    createDom(locale);
    await click('linkedin');
    expect(writeText).toHaveBeenLastCalledWith('https://www.linkedin.com/company/rayanfm/posts/');
    expect(status().textContent).toBe(FOOTER_COMMUNITY_COPY[locale].sharing.copied);
    await click('all');
    expect(writeText).toHaveBeenLastCalledWith(`${FOOTER_COMMUNITY_COPY[locale].sharing.title}\nFacebook: https://www.facebook.com/RayanFMRadio\nLinkedIn: https://www.linkedin.com/company/rayanfm/posts/`);
    expect(status().textContent).toBe(FOOTER_COMMUNITY_COPY[locale].sharing.copiedAll);
  });

  it('respects native cancellation and does not copy anything', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('Cancelled', 'AbortError'));
    vi.stubGlobal('navigator', { share });
    createDom();
    await click('facebook');
    expect(writeText).not.toHaveBeenCalled();
    expect(status().hidden).toBe(true);
    expect(button('facebook').disabled).toBe(false);
  });

  it('falls back to copying when native sharing fails or cannot accept the payload', async () => {
    const share = vi.fn().mockRejectedValue(new Error('Blocked'));
    const canShare = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
    vi.stubGlobal('navigator', { share, canShare });
    createDom();
    await click('facebook');
    expect(share).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenLastCalledWith('https://www.facebook.com/RayanFMRadio');
    await click('linkedin');
    expect(share).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenLastCalledWith('https://www.linkedin.com/company/rayanfm/posts/');
  });

  it('does not call native sharing in an insecure context', async () => {
    const share = vi.fn();
    vi.stubGlobal('navigator', { share });
    vi.stubGlobal('isSecureContext', false);
    createDom();
    await click('linkedin');
    expect(share).not.toHaveBeenCalled();
    expect(writeText).toHaveBeenCalledWith('https://www.linkedin.com/company/rayanfm/posts/');
  });

  it('reports a copying failure using the current locale without claiming success', async () => {
    writeText.mockResolvedValue(false);
    const section = createDom('en');
    section.setAttribute('data-footer-locale', 'ar');
    await click('all');
    expect(status().textContent).toBe(FOOTER_COMMUNITY_COPY.ar.sharing.failed);
    expect(status().hidden).toBe(false);
    expect(button('all').disabled).toBe(false);
  });

  it('ignores missing and unsafe profiles and does not include links outside its footer', async () => {
    const section = createDom();
    section.querySelector('[data-platform="facebook"]')?.setAttribute('href', 'javascript:alert(1)');
    section.insertAdjacentHTML('beforeend', '<button type="button" data-footer-share="missing">Share</button>');
    document.body.insertAdjacentHTML('beforeend', '<a class="social-link" data-platform="telegram" href="https://t.me/Other"><strong class="social-name">Other</strong></a>');
    await click('facebook');
    await click('missing');
    expect(writeText).not.toHaveBeenCalled();
    await click('all');
    expect(writeText).toHaveBeenCalledWith(`${FOOTER_COMMUNITY_COPY.en.sharing.title}\nLinkedIn: https://www.linkedin.com/company/rayanfm/posts/`);
  });

  it('prevents duplicate pending shares and removes listeners and late feedback on cleanup', async () => {
    let resolveShare!: () => void;
    const share = vi.fn(() => new Promise<void>(resolve => { resolveShare = resolve; }));
    vi.stubGlobal('navigator', { share });
    createDom();
    const trigger = button('facebook');
    trigger.click();
    trigger.click();
    expect(share).toHaveBeenCalledTimes(1);
    expect(trigger.disabled).toBe(true);
    cleanup?.();
    cleanup = undefined;
    expect(trigger.disabled).toBe(false);
    resolveShare();
    await Promise.resolve();
    expect(status().hidden).toBe(true);
    trigger.click();
    expect(share).toHaveBeenCalledTimes(1);
    expect(writeText).not.toHaveBeenCalled();
  });
});

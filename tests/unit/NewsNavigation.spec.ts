import { afterEach, describe, expect, it } from 'vitest';
import { installNewsNavigation } from '../../src/components/layout/news-navigation';

let cleanup: (() => void) | undefined;

function setup() {
  document.body.innerHTML = '<header class="site-header"><details class="mobile-menu"><summary>Menu</summary><nav><a href="/live/">Listen Live</a></nav></details></header><main><button>Other control</button></main>';
  cleanup = installNewsNavigation();
  return {
    menu: document.querySelector<HTMLDetailsElement>('details')!,
    summary: document.querySelector<HTMLElement>('summary')!,
    link: document.querySelector<HTMLAnchorElement>('a')!,
  };
}

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  document.body.innerHTML = '';
});

describe('News mobile navigation', () => {
  it('preserves native details and navigation until Escape closes an open menu', () => {
    const { menu, summary, link } = setup();
    expect(menu.open).toBe(false);
    expect(link.getAttribute('href')).toBe('/live/');
    menu.open = true;
    link.focus();
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    link.dispatchEvent(escape);
    expect(menu.open).toBe(false);
    expect(escape.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(summary);
  });

  it('leaves unrelated keys, handled events and controls outside the header alone', () => {
    const { menu, link } = setup();
    menu.open = true;
    link.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(menu.open).toBe(true);
    const handled = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    handled.preventDefault();
    link.dispatchEvent(handled);
    expect(menu.open).toBe(true);
    document.querySelector('main button')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(menu.open).toBe(true);
  });

  it('removes the enhancement during cleanup without breaking native menu use', () => {
    const { menu, link } = setup();
    cleanup?.();
    menu.open = true;
    link.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(menu.open).toBe(true);
    menu.open = false;
    expect(menu.open).toBe(false);
  });

  it('does not require a mobile menu to be present', () => {
    document.body.innerHTML = '<main>News</main>';
    expect(() => installNewsNavigation()()).not.toThrow();
  });
});

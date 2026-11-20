interface PageScrollPosition {
  top: number;
  left: number;
}

const historyPosition = (): number | null => {
  if (typeof window === 'undefined') return null;
  const position = window.history.state?.position;
  return Number.isSafeInteger(position) ? position : null;
};

const pageScroller = (): HTMLElement | null => typeof document === 'undefined'
  ? null
  : document.querySelector<HTMLElement>('[data-page-scroll]');

/** Track the content scroller independently of Vue Router's window positions. */
export function createPageScroll() {
  const positions = new Map<number, PageScrollPosition>();
  // On Back/Forward, history.state already describes the destination while the
  // content still belongs to the source. Retain that source entry explicitly.
  let activePosition = historyPosition();

  return {
    activate() {
      activePosition = historyPosition();
    },

    save() {
      const scroller = pageScroller();
      if (scroller && activePosition !== null) {
        positions.set(activePosition, { top: scroller.scrollTop, left: scroller.scrollLeft });
      }
    },

    restore(hash: string, isHistoryNavigation: boolean) {
      activePosition = historyPosition();
      const scroller = pageScroller();
      if (!scroller) return;

      const saved = isHistoryNavigation && activePosition !== null
        ? positions.get(activePosition)
        : undefined;
      if (saved) {
        scroller.scrollTo({ ...saved, behavior: 'instant' });
        return;
      }

      // A push after Back can reuse a discarded forward entry's position.
      if (!isHistoryNavigation && activePosition !== null) positions.delete(activePosition);

      const anchor = hash ? document.getElementById(hash.slice(1)) : null;
      if (anchor && scroller.contains(anchor)) {
        scroller.scrollTo({
          top: Math.max(0, scroller.scrollTop + anchor.getBoundingClientRect().top
            - scroller.getBoundingClientRect().top - scroller.clientTop - 112),
          left: 0,
          behavior: 'smooth',
        });
        return;
      }

      scroller.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    },
  };
}

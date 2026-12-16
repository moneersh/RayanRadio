/** Keep the server-rendered mobile menu keyboard behavior aligned with the Vue header. */
export function installNewsNavigation(document: Document = window.document) {
  const header = document.querySelector<HTMLElement>('.site-header');
  const menu = header?.querySelector<HTMLDetailsElement>('.mobile-menu');
  if (!header || !menu) return () => {};

  const onKeydown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || !menu.open) return;
    event.preventDefault();
    menu.open = false;
    menu.querySelector<HTMLElement>('summary')?.focus();
  };
  header.addEventListener('keydown', onKeydown);
  return () => header.removeEventListener('keydown', onKeydown);
}

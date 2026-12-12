const permitted = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'UL', 'OL', 'LI', 'H2', 'H3', 'BLOCKQUOTE', 'A']);
const discarded = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'FORM', 'INPUT', 'BUTTON', 'IMG', 'VIDEO', 'AUDIO']);

/** Defense in depth for previews; the API sanitizes rich text independently. */
export function safeRichText(value: string): string {
  const document = new DOMParser().parseFromString(value, 'text/html');
  const clean = (parent: Element) => {
    for (const node of Array.from(parent.children)) {
      if (discarded.has(node.tagName)) { node.remove(); continue; }
      clean(node);
      if (node.tagName === 'DIV') {
        const paragraph = document.createElement('p');
        paragraph.append(...Array.from(node.childNodes));
        node.replaceWith(paragraph);
        continue;
      }
      if (!permitted.has(node.tagName)) { node.replaceWith(...Array.from(node.childNodes)); continue; }
      const href = node.tagName === 'A' ? node.getAttribute('href') : null;
      for (const attribute of Array.from(node.attributes)) node.removeAttribute(attribute.name);
      if (href) {
        try {
          const link = new URL(href);
          if (link.protocol === 'https:' && !link.username && !link.password) {
            node.setAttribute('href', link.href);
            node.setAttribute('rel', 'noopener noreferrer');
          }
        } catch { /* Unsafe or relative links remain readable text. */ }
      }
    }
  };
  clean(document.body);
  return document.body.innerHTML;
}

export const plainRichText = (value: string) => new DOMParser().parseFromString(safeRichText(value), 'text/html').body.textContent || '';

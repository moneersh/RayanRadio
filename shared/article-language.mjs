const editorialText = value => String(value || '')
  .replace(/https?:\/\/[^\s<>"`]+/giu, ' ')
  .replace(/[^\s<>()[\]"',;:]+/gu, word => word.includes('@') ? ' ' : word)
  .replace(/\b(?:Rayan\s*(?:FM|Radio)?|FM|MHz|YouTube|Instagram|Facebook|WhatsApp|TikTok)\b/giu, ' ');

function counts(value) {
  const text = editorialText(value);
  return { ar: (text.match(/\p{Script=Arabic}/gu) || []).filter(letter => /\p{L}/u.test(letter)).length,
    en: (text.match(/\p{Script=Latin}/gu) || []).filter(letter => /\p{L}/u.test(letter)).length };
}

function dominant({ ar, en }) {
  if (!ar && !en) return null;
  if (ar && ar >= (ar + en) * 0.6) return 'ar';
  if (en && en >= (ar + en) * 0.6) return 'en';
  return null;
}

/** Detect editorial language rather than the language of destinations, contacts or station branding. */
export function detectArticleLanguage(source) {
  if (typeof source === 'string') return dominant(counts(source));
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const body = counts(source.body), title = counts(source.title);
  const bodyLanguage = dominant(body);
  if (bodyLanguage && body.ar + body.en >= 12) return bodyLanguage;
  const primary = { ar: body.ar + title.ar, en: body.en + title.en };
  if (primary.ar + primary.en) return dominant(primary);
  const summary = counts(source.summary);
  if (summary.ar + summary.en) return dominant(summary);
  return dominant(counts(source.author));
}

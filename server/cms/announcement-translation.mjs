import { detectArticleLanguage } from '../../shared/article-language.mjs';
import { CmsError } from './errors.mjs';
import { translateArticle } from './publishing-translation.mjs';

export const ANNOUNCEMENT_TRANSLATION_TIMEOUT = 12000;
const maximumLength = 500;
 
const invalidControls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;
const validText = value => typeof value === 'string' && value.length <= maximumLength && !invalidControls.test(value);
const failureCategory = stage => ['call_timeout', 'total_timeout'].includes(stage) ? 'timeout'
  : stage === 'refusal' ? 'refused' : stage === 'provider' ? 'unavailable' : 'invalid_output';

/** Prepare both public languages without changing or discarding the author's source. */
export async function prepareAnnouncementTranslation(ai, text, { current, logger } = {}) {
  if (!validText(text)) throw new CmsError('newsroom_announcement_invalid', 400);
  const sourceLanguage = text.trim() ? detectArticleLanguage(text) : null;
  const result = { sourceText: text, sourceLanguage, announcementAr: sourceLanguage === 'ar' ? text : '',
    announcementEn: sourceLanguage === 'en' ? text : '', translationStatus: text.trim() ? 'unknown' : 'empty' };
  if (!text.trim() || !sourceLanguage) return result;
  const target = sourceLanguage === 'ar' ? 'en' : 'ar';
  const targetField = target === 'ar' ? 'announcementAr' : 'announcementEn';
  const sourceField = sourceLanguage === 'ar' ? 'announcementAr' : 'announcementEn';
  if (current?.sourceText === text && current.sourceLanguage === sourceLanguage && current.translationStatus === 'current'
    && current[sourceField] === text && validText(current[targetField]) && current[targetField].trim()
    && detectArticleLanguage(current[targetField]) === target) {
    return { ...result, [targetField]: current[targetField], translationStatus: 'current' };
  }
  const failed = category => {
    try { logger?.error?.(JSON.stringify({ event: 'cms_announcement_translation_failed', category })); }
    catch { /* Diagnostics cannot prevent the original draft from being saved. */ }
    return { ...result, translationStatus: 'failed', translationError: category };
  };
  if (typeof ai?.run !== 'function') return failed('not_configured');
  const deadline = globalThis.Date.now() + ANNOUNCEMENT_TRANSLATION_TIMEOUT;
  let timedOut = false, stage = '';
  const boundedAi = { async run(...args) {
    const remaining = deadline - globalThis.Date.now();
    if (remaining <= 0) { timedOut = true; throw new Error('announcement_translation_timeout'); }
    let timer;
    try {
      // A late provider result only settles this race's ignored promise. This
      // helper never writes data, and nothing consumes a partial translation.
      return await Promise.race([
        Promise.resolve().then(() => ai.run(...args)),
        new Promise((_, reject) => { timer = globalThis.setTimeout(() => {
          timedOut = true; reject(new Error('announcement_translation_timeout'));
        }, remaining); }),
      ]);
    } finally { globalThis.clearTimeout(timer); }
  } };
  let translated;
  try {
    translated = await translateArticle(boundedAi, { title: sourceLanguage === 'ar' ? 'إعلان' : 'Announcement', body: text, summary: '', author: '' }, sourceLanguage, {
      logger: { error(diagnostic) {
        try { const parsed = JSON.parse(diagnostic); if (typeof parsed.stage === 'string') stage = parsed.stage; }
        catch { /* Provider content and arbitrary diagnostics are never forwarded. */ }
      } },
    });
  } catch { return failed(timedOut ? 'timeout' : failureCategory(stage)); }
  if (typeof translated?.body !== 'string' || !translated.body.trim() || invalidControls.test(translated.body)) return failed('invalid_output');
  if (translated.body.length > maximumLength) return failed('too_long');
  // Evaluate the actual banner separately: a synthetic translated title must
  // never make a short untranslated body appear to have the target language.
  if (translated.language !== target || detectArticleLanguage(translated.body) !== target) return failed('invalid_output');
  return { ...result, [targetField]: translated.body, translationStatus: 'current' };
}

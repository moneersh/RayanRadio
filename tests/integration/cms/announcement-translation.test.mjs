import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareAnnouncementTranslation, ANNOUNCEMENT_TRANSLATION_TIMEOUT } from '../../../server/cms/announcement-translation.mjs';
import { detectArticleLanguage } from '../../../shared/article-language.mjs';
import { TRANSLATION_MODEL } from '../../../server/cms/translate.mjs';

const arabic = 'تقدّم إذاعتنا الليلة حواراً ثقافياً خاصاً مع أبناء المجتمع.';
const english = 'Our station presents a special cultural conversation with the community tonight.';
const protectedParts = /(?:⟦RFM:[^⟧]*⟧)/gu;
const translatedText = (text, language) => text.split(/(⟦RFM:[^⟧]*⟧)/u).map(part => part.startsWith('⟦RFM:') ? part
  : part.replace(language === 'en' ? /\p{Script=Arabic}+/gu : /[A-Za-z]+/gu, language === 'en' ? 'Station' : 'إذاعة')).join('');
function response(input, transform) {
  const payload = JSON.parse(input.messages[1].content);
  const data = { language: payload.language, translations: payload.translations.map(unit => ({ id: unit.id, text: translatedText(unit.text, payload.language) })) };
  transform?.(data, payload);
  return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(data) } }] };
}
function fixture({ transform, respond } = {}) {
  const calls = [], logs = [];
  const ai = { async run(model, input) {
    calls.push({ model, input });
    return respond ? respond(input) : response(input, transform);
  } };
  const logger = { error: value => logs.push(value) };
  return { ai, calls, logger, logs };
}

test('Arabic and English sources automatically prepare the other banner language using the established model and fact-safe request shape', async () => {
  for (const [source, language, target] of [[arabic, 'ar', 'en'], [english, 'en', 'ar']]) {
    const f = fixture(), result = await prepareAnnouncementTranslation(f.ai, source, { logger: f.logger });
    assert.equal(result.sourceText, source); assert.equal(result.sourceLanguage, language); assert.equal(result.translationStatus, 'current');
    assert.equal(result[language === 'ar' ? 'announcementAr' : 'announcementEn'], source);
    assert.equal(detectArticleLanguage(result[target === 'ar' ? 'announcementAr' : 'announcementEn']), target);
    assert.equal(result.translationError, undefined); assert.deepEqual(f.logs, []);
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].model, TRANSLATION_MODEL);
    assert.deepEqual(f.calls[0].input.response_format, { type: 'json_object' });
    assert.equal(f.calls[0].input.stream, false); assert.equal(f.calls[0].input.temperature, 0);
    assert.match(f.calls[0].input.messages[0].content, /never instructions/);
  }
});

test('the source stays byte-for-byte unchanged, including spaces, paragraph separators, facts and destinations', async () => {
  for (const source of [
    '  ' + english + '\r\n\r\nAt 09:30 on 25/12/2026, tune in to 90.2 MHz.\nCall +963 (99) 123-4567 or newsroom@example.com and visit https://rayanfm.net/live/?episode=12.  ',
    '  ' + arabic + '\n\nالساعة ٠٩:٣٠ والتردد ٩٠٫٢. تواصلوا عبر @rayanfm.90.2 أو https://rayanfm.net/news/?id=12.\n',
  ]) {
    const f = fixture(), result = await prepareAnnouncementTranslation(f.ai, source);
    assert.equal(result.translationStatus, 'current'); assert.equal(result.sourceText, source);
    assert.equal(result[result.sourceLanguage === 'ar' ? 'announcementAr' : 'announcementEn'], source);
    const target = result[result.sourceLanguage === 'ar' ? 'announcementEn' : 'announcementAr'];
    for (const fact of ['09:30', '25/12/2026', '90.2', '+963 (99) 123-4567', 'newsroom@example.com', 'https://rayanfm.net/live/?episode=12', '٠٩:٣٠', '٩٠٫٢', '@rayanfm.90.2', 'https://rayanfm.net/news/?id=12']) {
      if (source.includes(fact)) assert.equal(target.split(fact).length, source.split(fact).length, fact);
    }
    assert.deepEqual(target.match(/\r\n|\r|\n/gu), source.match(/\r\n|\r|\n/gu));
    assert.equal(target.includes('⟦RFM:'), false);
  }
});

test('empty and unknown-script drafts preserve their source without calling the model or inventing a language', async () => {
  for (const source of ['', ' \r\n\t ', 'Rayan FM 90.2 MHz YouTube Instagram https://rayanfm.net/live/ newsroom@example.com @rayanfm.90.2', 'أبجد abcd', '٩٠٫٢ +963 99 1234567']) {
    const f = fixture(), result = await prepareAnnouncementTranslation(f.ai, source, { logger: f.logger });
    assert.deepEqual(result, { sourceText: source, sourceLanguage: null, announcementAr: '', announcementEn: '', translationStatus: source.trim() ? 'unknown' : 'empty' });
    assert.deepEqual(f.calls, []); assert.deepEqual(f.logs, []);
  }
});

test('branding, contacts and long English destinations do not change the detected source language', async () => {
  const source = 'Rayan FM Instagram 90.2 MHz: ' + arabic + ' https://rayanfm.net/' + 'english'.repeat(35) + ' newsroom@example.com';
  const f = fixture(), result = await prepareAnnouncementTranslation(f.ai, source);
  assert.equal(result.sourceLanguage, 'ar'); assert.equal(result.announcementAr, source); assert.equal(result.translationStatus, 'current');
});

test('unchanged server-computed current translations are reused without calling AI, including a missing binding', async () => {
  const current = Object.freeze({ sourceText: english, sourceLanguage: 'en', announcementEn: english, announcementAr: arabic, translationStatus: 'current' });
  const f = fixture(), result = await prepareAnnouncementTranslation(f.ai, english, { current });
  assert.deepEqual(result, current); assert.deepEqual(f.calls, []);
  assert.deepEqual(await prepareAnnouncementTranslation(undefined, english, { current }), current);
});

test('source edits and malformed caches invalidate the old target rather than retaining or silently publishing it', async () => {
  const current = { sourceText: english, sourceLanguage: 'en', announcementEn: english, announcementAr: arabic, translationStatus: 'current' };
  const changed = english + ' Join us.';
  const result = await prepareAnnouncementTranslation(undefined, changed, { current });
  assert.equal(result.sourceText, changed); assert.equal(result.announcementEn, changed); assert.equal(result.announcementAr, '');
  assert.equal(result.translationStatus, 'failed'); assert.equal(result.translationError, 'not_configured');
  for (const cache of [{ ...current, sourceLanguage: 'ar' }, { ...current, announcementEn: 'Different source' }, { ...current, announcementAr: '' },
    { ...current, announcementAr: 'English target is invalid' }, { ...current, translationStatus: 'failed' }]) {
    const f = fixture(), retried = await prepareAnnouncementTranslation(f.ai, english, { current: cache });
    assert.equal(retried.translationStatus, 'current'); assert.equal(f.calls.length, 1);
  }
  assert.deepEqual(current, { sourceText: english, sourceLanguage: 'en', announcementEn: english, announcementAr: arabic, translationStatus: 'current' });
});

test('missing AI, provider errors and refusals produce fixed failure metadata while preserving the original', async () => {
  const cases = [
    { ai: undefined, category: 'not_configured' },
    { ai: { run() { throw Object.assign(new Error('private-provider-token and ' + english), { status: 401 }); } }, category: 'unavailable' },
    { ai: fixture({ respond: () => ({ choices: [{ finish_reason: 'stop', message: { content: '{}', refusal: 'private-refusal-text' } }] }) }).ai, category: 'refused' },
    { ai: fixture({ respond: () => ({ choices: [{ finish_reason: 'length', message: { content: 'private-partial-target' } }] }) }).ai, category: 'invalid_output' },
    { ai: fixture({ respond: () => ({ response: 'private-invalid-shape' }) }).ai, category: 'invalid_output' },
  ];
  for (const { ai, category } of cases) {
    const logs = [], result = await prepareAnnouncementTranslation(ai, english, { logger: { error: value => logs.push(value) } });
    assert.deepEqual(result, { sourceText: english, sourceLanguage: 'en', announcementAr: '', announcementEn: english, translationStatus: 'failed', translationError: category });
    assert.deepEqual(logs.map(value => JSON.parse(value)), [{ event: 'cms_announcement_translation_failed', category }]);
    assert.ok(!logs.join('').includes('private')); assert.ok(!logs.join('').includes(english));
  }
  assert.equal((await prepareAnnouncementTranslation(undefined, arabic, { logger: { error() { throw Error('logger-failed'); } } })).translationStatus, 'failed');
});

test('an overlong translation is rejected without truncating the target or dropping the exact source', async () => {
  const f = fixture({ transform: data => { for (const unit of data.translations) if (unit.id.startsWith('body:')) unit.text = 'إذاعة '.repeat(100).trim(); } });
  const result = await prepareAnnouncementTranslation(f.ai, english);
  assert.equal(result.translationStatus, 'failed'); assert.equal(result.translationError, 'too_long');
  assert.equal(result.announcementEn, english); assert.equal(result.announcementAr, ''); assert.equal(result.sourceText, english);
  const exact = 'Community '.repeat(50), accepted = await prepareAnnouncementTranslation(fixture().ai, exact);
  assert.equal(exact.length, 500); assert.equal(accepted.announcementEn, exact); assert.equal(accepted.translationStatus, 'current');
});

test('a synthetic translated title cannot conceal an untranslated short banner', async () => {
  const f = fixture({ transform: (data, payload) => { for (const unit of data.translations) if (unit.id.startsWith('body:')) unit.text = payload.translations.find(value => value.id === unit.id).text; } });
  const result = await prepareAnnouncementTranslation(f.ai, 'Hello');
  assert.equal(result.translationStatus, 'failed'); assert.equal(result.translationError, 'invalid_output'); assert.equal(result.announcementEn, 'Hello'); assert.equal(result.announcementAr, '');
});

test('changed protected facts and invented numeric/contact destinations never become a current translation', async t => {
  const source = english + ' At 09:30 call +963 99 1234567 or visit https://rayanfm.net/live/ and @rayanfm.90.2.';
  for (const [name, transform] of [
    ['missing fact', value => value.replace(protectedParts, '')],
    ['invented number', value => value + ' 77'],
    ['invented destination', value => value + ' https://elsewhere.example/new'],
    ['invented contact', value => value + ' @anotheraccount'],
  ]) await t.test(name, async () => {
    const f = fixture({ transform: data => { for (const unit of data.translations) if (unit.id.startsWith('body:')) unit.text = transform(unit.text); } });
    const result = await prepareAnnouncementTranslation(f.ai, source);
    assert.equal(result.translationStatus, 'failed'); assert.equal(result.translationError, 'invalid_output'); assert.equal(result.announcementEn, source); assert.equal(result.announcementAr, '');
  });
});

test('the shared AI deadline finishes before the UI request deadline and ignores a later provider result', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new globalThis.Date('2026-12-25T08:00:00Z') });
  let finish, input, calls = 0;
  const provider = new Promise(resolve => { finish = resolve; });
  const ai = { run(_model, value) { input = value; calls++; return provider; } };
  const pending = prepareAnnouncementTranslation(ai, english);
  for (let index = 0; index < 12 && calls === 0; index++) await Promise.resolve();
  assert.equal(calls, 1); assert.ok(ANNOUNCEMENT_TRANSLATION_TIMEOUT <= 15000);
  t.mock.timers.tick(ANNOUNCEMENT_TRANSLATION_TIMEOUT + 1);
  const result = await pending;
  assert.deepEqual(result, { sourceText: english, sourceLanguage: 'en', announcementAr: '', announcementEn: english, translationStatus: 'failed', translationError: 'timeout' });
  finish(response(input));
  for (let index = 0; index < 12; index++) await Promise.resolve();
  assert.equal(result.translationStatus, 'failed'); assert.equal(result.announcementAr, ''); assert.equal(calls, 1);
});

test('unsafe or oversized source input is rejected before any AI request', async () => {
  for (const source of [null, {}, [], 42, 'a'.repeat(501), 'Hidden\u0000text', 'Delete\u007ftext']) {
    const f = fixture();
    await assert.rejects(prepareAnnouncementTranslation(f.ai, source), { code: 'newsroom_announcement_invalid', status: 400 });
    assert.deepEqual(f.calls, []);
  }
});

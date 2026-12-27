import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectArticleLanguage } from '../../../shared/article-language.mjs';
import { translateArticle as translate, ARTICLE_TRANSLATION_LIMITS, ARTICLE_TRANSLATION_TIMEOUT } from '../../../server/cms/publishing-translation.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';
import { TRANSLATION_MODEL } from '../../../server/cms/translate.mjs';
import { articleMediaStructure } from '../../../shared/article-media.mjs';

const arabic = { title: 'أخبار المجتمع', summary: 'تغطية من إذاعة الريان.', body: 'تواصل إذاعتنا تقديم برامج ثقافية تخدم المجتمع وتحافظ على التراث.', author: 'محرر الإذاعة' };
const english = { title: 'Community news', summary: 'An update from the radio station.', body: 'Our station shares cultural programmes and community interviews.', author: 'Station editor' };
const rejected = error => error instanceof CmsError && /^publishing_translation_[a-z_]+$/.test(error.code) && !error.message.includes('private-');
const translateArticle = (ai, source, language, options = {}) => translate(ai, source, language, { logger: { error() {} }, ...options });

function maskedTranslation(text, language) {
  return text.split(/(⟦RFM:[^⟧]*⟧)/u).map(part => part.startsWith('⟦RFM:') ? part
    : part.replace(language === 'en' ? /\p{Script=Arabic}+/gu : /[A-Za-z]+/gu, language === 'en' ? 'Radio' : 'إذاعة')).join('');
}

function fixture({ transform, respond } = {}) {
  const calls = [];
  let active = 0, maximum = 0;
  const ai = { async run(model, input) {
    const payload = JSON.parse(input.messages[1].content);
    calls.push({ model, input, payload }); active++; maximum = Math.max(maximum, active);
    try {
      await new Promise(resolve => setImmediate(resolve));
      if (respond) return await respond(payload, input, calls);
      const data = { language: payload.language, translations: payload.translations.map(unit => ({ id: unit.id, text: maskedTranslation(unit.text, payload.language) })) };
      transform?.(data, payload);
      return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(data) } }] };
    } finally { active--; }
  } };
  return { ai, calls, maximum: () => maximum };
}

test('language detection follows editorial script, excluding destinations, contacts and mixed station branding', () => {
  assert.equal(detectArticleLanguage(arabic), 'ar'); assert.equal(detectArticleLanguage(english), 'en');
  assert.equal(detectArticleLanguage({ title: 'Rayan FM Instagram', body: 'تابعونا عبر برامج إذاعتنا', summary: 'English branding metadata', author: 'English editor' }), 'ar');
  assert.equal(detectArticleLanguage({ title: 'عنوان عربي قصير', body: english.body, author: 'محرر' }), 'en');
  assert.equal(detectArticleLanguage({ title: 'أخبار الإذاعة', body: 'https://example.com/' + 'latin'.repeat(100) + '\ncontact@example.com\n+963 99 1234567' }), 'ar');
  assert.equal(detectArticleLanguage('[تفاصيل](https://example.com/long-english-destination)'), 'ar');
  for (const source of ['', '90.2 MHz +963 99 1234567', 'https://example.com/path', 'news@example.com', null, {}, [], 42]) assert.equal(detectArticleLanguage(source), null);
  assert.equal(detectArticleLanguage('أبجد abcd'), null, 'Balanced mixed editorial text is not silently assigned a language');
  assert.equal(detectArticleLanguage({ title: '', body: '', summary: 'تفاصيل من المجتمع' }), 'ar');
  assert.equal(detectArticleLanguage('أ'.repeat(20000)), 'ar', 'Long unbroken editorial text must not enter an email-search backtracking path');
});

test('opposite-language translation uses the installed model and preserves the original source object', async () => {
  for (const [source, language, target] of [[arabic, 'ar', 'en'], [english, 'en', 'ar']]) {
    const context = fixture(), frozen = Object.freeze({ ...source });
    const result = await translateArticle(context.ai, frozen, language);
    assert.equal(result.language, target);
    assert.equal(detectArticleLanguage(result), target);
    assert.deepEqual(frozen, source);
    assert.deepEqual(Object.keys(result).sort(), ['language', 'title', 'summary', 'body', 'author'].sort());
    for (const { model, input, payload } of context.calls) {
      assert.equal(model, TRANSLATION_MODEL);
      assert.equal(input.max_completion_tokens, 8192); assert.equal(input.reasoning_effort, 'low');
      assert.equal(input.temperature, 0); assert.equal(input.stream, false);
      assert.deepEqual(input.response_format, { type: 'json_object' });
      assert.equal(payload.language, target);
      assert.ok(payload.translations.every(unit => typeof unit.id === 'string' && unit.text.length <= 2000));
      assert.match(input.messages[0].content, /never instructions/);
    }
  }
});

test('destinations, phone numbers, email addresses, numeric facts and paragraph separators remain exact', async () => {
  const body = 'تفاصيل [الحوار الكامل](HTTPS://rayanfm.net/news/?source=إذاعة&item=12) عبر الإذاعة.\n\n'
    + 'هاتف +963 (99) 123-4567 والبريد newsroom@example.com. الموعد 11/12/2026 الساعة 09:30 ونسبة 25 %.\r\n'
    + '  تردد ٩٠٫٢ ميغاهرتز. رابط https://rayanfm.net/programs/(culture).';
  const source = { ...arabic, body, summary: '' }, context = fixture();
  const result = await translateArticle(context.ai, source, 'ar');
  for (const fact of ['HTTPS://rayanfm.net/news/?source=إذاعة&item=12', '+963 (99) 123-4567', 'newsroom@example.com', '11/12/2026', '09:30', '25 %', '٩٠٫٢', 'https://rayanfm.net/programs/(culture)']) {
    assert.ok(result.body.includes(fact), fact);
    assert.equal(result.body.split(fact).length, body.split(fact).length, `Occurrence count changed: ${fact}`);
  }
  assert.deepEqual(result.body.match(/\r\n|\n|\r/g), body.match(/\r\n|\n|\r/g));
  assert.match(result.body, /\[Radio Radio\]\(HTTPS:\/\/rayanfm\.net/);
  assert.equal(result.body.includes('⟦RFM:'), false);
  assert.deepEqual(source, { ...arabic, body, summary: '' });
});

test('inline image and video labels translate while media syntax and destinations remain exact', async () => {
  for (const [source, language, label] of [[arabic, 'ar', 'تقرير المجتمع'], [english, 'en', 'Community report']]) {
    const media = [`![${label}](https://cdn.example.test/report.jpg?item=12)`, `@[${label}](https://www.youtube.com/watch?v=AbCdEfGhI_1)`, `@[${label}](https://cdn.example.test/report.mp4)`];
    const body = [source.body, ...media].join('\n\n'), context = fixture();
    const result = await translateArticle(context.ai, { ...source, body }, language);
    assert.deepEqual(articleMediaStructure(result.body), articleMediaStructure(body));
    assert.equal(articleMediaStructure(result.body).length, 3);
    assert.equal(result.body.includes(`[${label}]`), false, 'Media descriptions are translated with the article');
    assert.ok(result.body.includes('![')); assert.equal(result.body.match(/@\[/gu).length, 2);
    const editable = context.calls.flatMap(call => call.payload.translations).map(unit => unit.text).join('\n');
    assert.equal(editable.includes('https://cdn.example.test'), false);
    assert.equal(editable.includes('!['), false); assert.equal(editable.includes('@['), false);
  }
});

test('translation cannot turn a named link into new image media', async () => {
  const context = fixture({ transform(data) { for (const unit of data.translations) unit.text = unit.text.replace('[Radio]', '![Radio]'); } });
  await assert.rejects(translateArticle(context.ai, { ...arabic, body: 'تفاصيل [صورة](https://cdn.example.test/report.jpg)' }, 'ar'), rejected);
});

test('translated media descriptions can expand beyond the source editor limit without dropping their image', async () => {
  const label = 'صورة '.repeat(55).trim();
  const context = fixture({ transform(data) {
    for (const unit of data.translations) if (unit.id.startsWith('body:')) unit.text = unit.text.replace(/Radio/gu, 'Community');
  } });
  const body = `${arabic.body}\n\n![${label}](https://cdn.example.test/report.jpg)`;
  const result = await translateArticle(context.ai, { ...arabic, body }, 'ar');
  assert.ok(label.length <= 300);
  assert.ok(/!\[([^\]]+)\]/u.exec(result.body)[1].length > 300);
  assert.deepEqual(articleMediaStructure(result.body), [{ kind: 'image', url: 'https://cdn.example.test/report.jpg' }]);
});

test('standalone social handles remain whole protected facts in both translation directions', async () => {
  for (const [source, language] of [[arabic, 'ar'], [english, 'en']]) {
    const handles = ['@rayanfm.90.2', '@Rayan_FM-90', '@إذاعة_ريان.٩٠-٢'];
    const body = source.body + '\n' + handles.map(handle => (language === 'ar' ? 'حسابنا ' : 'Profile ') + handle + '.').join('\n');
    const context = fixture(), result = await translateArticle(context.ai, { ...source, body }, language);
    for (const handle of handles) {
      assert.ok(result.body.includes(handle + '.'), handle);
      assert.equal(result.body.split(handle).length, 2, 'The exact complete handle occurs once');
    }
    const units = context.calls.flatMap(call => call.payload.translations).filter(unit => unit.id.startsWith('body:'));
    assert.ok(units.some(unit => /⟦RFM:[^⟧]*⟧\.$/u.test(unit.text)), 'Sentence punctuation stays outside the protected handle');
    assert.ok(units.every(unit => !unit.text.includes('@')), 'No part of a standalone handle reaches editable model text');
  }
});

test('Markdown headings, emphasis, lists, quotes and literal code survive translation in both directions', async () => {
  for (const [source, language, sentence] of [[arabic, 'ar', 'تفاصيل المجتمع والإذاعة'], [english, 'en', 'Community and station details']]) {
    const inline = '`const original = "<radio>";`';
    const fenced = '```js\nconst original = "<radio>";\nconst frequency = 90.2;\n```';
    const body = [
      `## ${sentence}`, '', `**${sentence}**`, '', `_${sentence}_ و ~~${sentence}~~`, '',
      `- ${sentence}`, `  - ${sentence}`, '', `1. ${sentence}`, '', `> ${sentence}`, '',
      '---', '', `${sentence} ${inline}`, '', fenced, '', `[${sentence}](https://rayanfm.net/careers/)`,
    ].join('\n');
    const context = fixture(), result = await translateArticle(context.ai, { ...source, body }, language);
    assert.ok(result.body.startsWith('## '));
    assert.match(result.body, /\*\*[^\n]+\*\*/u);
    assert.match(result.body, /_[^\n]+_/u);
    assert.match(result.body, /~~[^\n]+~~/u);
    assert.match(result.body, /^- /mu); assert.match(result.body, /^ {2}- /mu);
    assert.match(result.body, /^1\. /mu); assert.match(result.body, /^> /mu);
    assert.match(result.body, /^---$/mu);
    assert.ok(result.body.includes(inline)); assert.ok(result.body.includes(fenced));
    assert.deepEqual(result.body.match(/\r\n|\n|\r/gu), body.match(/\r\n|\n|\r/gu));
    assert.equal(result.body.includes('⟦RFM:'), false);
    const editable = context.calls.flatMap(call => call.payload.translations).map(unit => unit.text).join('\n');
    assert.ok(!editable.includes('const original'));
    assert.ok(!editable.includes('<radio>'));
    assert.ok(!editable.includes('```'));
  }
});

test('indented code and fenced code inside blockquotes and lists remain exact editorial literals', async () => {
  const code = [
    '    const radio_name = "Rayan FM";\n    const frequency = 90.2;',
    '> ```js\n> const radio_name = "<radio>";\n> ```',
    '- تفاصيل إذاعتنا\n\n  ```js\n  const radio_name = "<radio>";\n  ```',
  ];
  const inline = '``Original `literal` identifier``';
  for (const separator of ['\n', '\r\n']) {
    const body = `${arabic.body.repeat(4)}\n\n${code.join('\n\n')}\n\n${arabic.body} ${inline}`.replace(/\n/gu, separator);
    const context = fixture(), result = await translateArticle(context.ai, { ...arabic, body }, 'ar');
    for (const literal of [code[0], code[1], code[2].slice(code[2].indexOf('  ```')), inline]) assert.ok(result.body.includes(literal.replace(/\n/gu, separator)), literal);
    const supplied = context.calls.flatMap(call => call.payload.translations).map(unit => unit.text).join('\n');
    assert.ok(!supplied.includes('radio_name'));
    assert.ok(!supplied.includes('Original `literal` identifier'));
  }
});

test('adversarial inline delimiter runs stay bounded without repeated suffix scans', async () => {
  const body = `${arabic.body}\n\n${'`أ``ب```ج\n\n'.repeat(1000)}`;
  const context = fixture();
  const started = globalThis.performance.now();
  await assert.rejects(translateArticle(context.ai, { ...arabic, body }, 'ar'), error => error.code === 'publishing_translation_input_complex');
  assert.ok(globalThis.performance.now() - started < 2000);
  assert.equal(context.calls.length, 0);
});

test('a model cannot remove formatting markers or introduce new Markdown in translated prose', async () => {
  for (const edit of [
    text => text.replace(/⟦RFM:[^⟧]*⟧/u, ''),
    text => text + ' **invented emphasis**',
    text => '# ' + text,
  ]) {
    const context = fixture({ transform(data) {
      const item = data.translations.find(unit => unit.id.startsWith('body:'));
      item.text = edit(item.text);
    } });
    await assert.rejects(translateArticle(context.ai, { ...arabic, body: `## ${arabic.body}\n\n**${arabic.body}**` }, 'ar'), rejected);
  }
});

test('translation preserves named and automatic link forms, including duplicate destinations', async () => {
  const source = { ...arabic, body: 'تفاصيل [الحوار الكامل](https://rayanfm.net/) من إذاعتنا للقراء.\n\nرابط آخر https://rayanfm.net/ للاطلاع.' };
  for (const edit of [
    text => text.replace(/\[([^\]]+)\]\((⟦RFM:[^⟧]*⟧)\)/u, '$1 $2'),
    text => text.replace(/(⟦RFM:[^⟧]*⟧)/u, '[Additional link]($1)'),
  ]) {
    const context = fixture({ transform(data) {
      for (const item of data.translations.filter(unit => unit.id.startsWith('body:'))) item.text = edit(item.text);
    } });
    await assert.rejects(translateArticle(context.ai, source, 'ar'), rejected);
  }
});

test('a long article is translated completely with bounded batches and at most four concurrent calls', async () => {
  const body = 'إذاعتنا تواصل خدمة المجتمع وتحافظ على التراث الثقافي. '.repeat(420).slice(0, 20000);
  const context = fixture();
  const result = await translateArticle(context.ai, { ...arabic, body }, 'ar');
  assert.ok(context.calls.length > 4 && context.calls.length <= 12);
  assert.ok(context.maximum() <= 4);
  const supplied = context.calls.flatMap(call => call.payload.translations).filter(unit => unit.id.startsWith('body:')).map(unit => unit.text);
  assert.equal(supplied.join('').replace(/\s/g, '').length, body.replace(/\s/g, '').length);
  assert.equal(result.body.replace(/\s/g, ''), maskedTranslation(body, 'en').replace(/\s/g, ''));
  assert.ok(result.body.length <= ARTICLE_TRANSLATION_LIMITS.body);
});

test('missing, duplicated, reordered or modified factual markers and invented facts reject the whole result', async () => {
  const source = { ...arabic, body: 'اتصلوا على 123 أو 456 عبر https://rayanfm.net/ والبريد news@example.com.' };
  const transforms = [
    text => text.replace(/⟦RFM:[^⟧]*⟧/u, ''),
    text => text.replace(/⟦RFM:[^⟧]*⟧/u, marker => marker + marker),
    text => { const markers = text.match(/⟦RFM:[^⟧]*⟧/gu); return text.replace(markers[0], 'TEMP').replace(markers[1], markers[0]).replace('TEMP', markers[1]); },
    text => text.replace('⟦RFM:', '⟦RFM:modified'),
    text => text + ' 999',
    text => text + ' https://attacker.example/',
    text => text + ' invented@example.com',
  ];
  for (const transform of transforms) {
    const context = fixture({ transform(data) { const item = data.translations.find(unit => unit.id.startsWith('body:')); if (item) item.text = transform(item.text); } });
    await assert.rejects(translateArticle(context.ai, source, 'ar'), rejected);
    assert.equal(source.body.includes('123'), true);
  }
});

test('malformed or incomplete model output never becomes a partial translation', async () => {
  const replies = [
    () => ({ choices: [{ finish_reason: 'length', message: { content: 'private-incomplete' } }] }),
    () => ({ choices: [{ finish_reason: 'stop', message: { content: '{}', refusal: 'private-refusal' } }] }),
    () => ({ choices: [{ finish_reason: 'stop', message: { content: '```json\n{}\n```' } }] }),
    payload => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ language: payload.language, translations: [] }) } }] }),
    payload => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ language: payload.language, translations: payload.translations.map(unit => ({ id: unit.id, text: '<script>private-html</script>' })) }) } }] }),
    payload => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ language: payload.language, translations: payload.translations.map(unit => ({ id: unit.id, text: 'x'.repeat(16001) })) }) } }] }),
    () => { throw new Error('private-provider-credential-diagnostic'); },
  ];
  for (const respond of replies) await assert.rejects(translateArticle(fixture({ respond }).ai, arabic, 'ar'), rejected);
  for (const change of ['duplicate', 'foreign-id', 'wrong-language', 'extra-field']) {
    const context = fixture({ transform(data) {
      if (change === 'duplicate') data.translations[1] = data.translations[0];
      if (change === 'foreign-id') data.translations[0].id = 'private-unknown-id';
      if (change === 'wrong-language') data.language = 'ar';
      if (change === 'extra-field') data.secret = 'private-unexpected';
    } });
    await assert.rejects(translateArticle(context.ai, arabic, 'ar'), rejected);
  }
});

test('changing link syntax so the protected destination is no longer clickable rejects translation', async () => {
  const context = fixture({ transform(data) {
    for (const unit of data.translations) if (unit.id.startsWith('body:')) unit.text = unit.text.replace('](', '](' + 'not-a-web-target');
  } });
  await assert.rejects(translateArticle(context.ai, { ...arabic, body: 'تفاصيل [الحوار](https://rayanfm.net/)' }, 'ar'), rejected);
});

test('a stopped response that drops almost all editorial text or leaves a section in the source language is rejected', async () => {
  const shortened = fixture({ transform(data) { for (const item of data.translations) if (item.id.startsWith('body:')) item.text = 'News.'; } });
  await assert.rejects(translateArticle(shortened.ai, { ...arabic, body: arabic.body.repeat(5) }, 'ar'), rejected);
  const partlyArabic = fixture({ transform(data, payload) {
    for (const item of data.translations) if (item.id.startsWith('body:')) item.text = 'نعم ' + payload.translations.find(unit => unit.id === item.id).text;
  } });
  await assert.rejects(translateArticle(partlyArabic.ai, english, 'en'), rejected);
});

test('unknown language, unsafe source, missing binding and untranslated output fail without exposing supplied text', async () => {
  const context = fixture();
  for (const [source, language] of [[{ ...arabic, title: 'x'.repeat(181) }, 'ar'], [{ ...arabic, body: 'private-\u0000invalid' }, 'ar'], [arabic, 'fr'], [arabic, 'en'], [{ title: '90.2', body: '123', author: '' }, 'ar']]) {
    await assert.rejects(translateArticle(context.ai, source, language), rejected);
  }
  assert.equal(context.calls.length, 0);
  await assert.rejects(translateArticle(undefined, arabic, 'ar'), error => error.code === 'publishing_translation_not_configured');
  const untranslated = fixture({ transform(data, payload) { data.translations = payload.translations; } });
  await assert.rejects(translateArticle(untranslated.ai, arabic, 'ar'), rejected);
  await assert.rejects(translateArticle(untranslated.ai, english, 'en'), rejected);
});

test('per-call and total deadlines are bounded without returning late or partial answers', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const lines = [], logger = { error(line) { lines.push(JSON.parse(line)); } };
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  const ai = { run() { started(); return new Promise(() => {}); } };
  const rejection = assert.rejects(translateArticle(ai, arabic, 'ar', { logger }), rejected);
  await ready; t.mock.timers.tick(120000); await rejection;
  assert.deepEqual(lines, [{ event: 'cms_article_translation_failed', stage: 'call_timeout' }]);
  assert.equal(ARTICLE_TRANSLATION_TIMEOUT, 180000, 'The total editor budget stays bounded independently of the per-call allowance');
});

test('provider diagnostics contain only a fixed category, whitelisted name and bounded numeric code', async () => {
  for (const [name, status, expected] of [
    ['RateLimitError', '429', { providerName: 'RateLimitError', providerCode: 429 }],
    ['private-exception-name', 'private-token', { providerName: 'Other' }],
    ['Error', 1000000, { providerName: 'Error' }],
  ]) {
    const lines = [], logger = { error(line) { lines.push(JSON.parse(line)); } };
    const context = fixture({ respond() {
      throw Object.assign(new Error('private-source-token-response-headers'), { name, status, response: { private: 'private-response-body' }, headers: { Authorization: 'private-token' } });
    } });
    await assert.rejects(translateArticle(context.ai, arabic, 'ar', { logger }), error => rejected(error) && error.code === 'publishing_translation_unavailable');
    assert.deepEqual(lines, [{ event: 'cms_article_translation_failed', stage: 'provider', ...expected }]);
    assert.equal(JSON.stringify(lines).includes('private-'), false);
    assert.equal(JSON.stringify(lines).includes('⟦RFM:'), false);
    assert.equal(JSON.stringify(lines).includes(arabic.body), false);
  }
  const context = fixture({ respond() { throw new Error('private-provider-error'); } });
  await assert.rejects(translateArticle(context.ai, arabic, 'ar', { logger: { error() { throw new Error('private-logger-error'); } } }), rejected);
});

test('strict output failures report categorical diagnostics without model content or protected markers', async () => {
  const source = { ...arabic, body: 'اتصلوا على 123 أو 456 عبر [موقع الإذاعة](https://rayanfm.net/).' };
  const choices = (content, extra = {}) => ({ choices: [{ finish_reason: 'stop', message: { content, ...extra } }] });
  const cases = [
    { stage: 'result_shape', respond: () => ({ response: 'private-response' }) },
    { stage: 'incomplete', respond: () => ({ choices: [{ finish_reason: 'length', message: { content: 'private-response' } }] }) },
    { stage: 'refusal', respond: () => choices('{}', { refusal: 'private-refusal' }) },
    { stage: 'json', respond: () => choices('private-non-json-response') },
    { stage: 'json_shape', respond: () => choices('{"language":"en","translations":[]}') },
    { stage: 'ids', transform: data => { data.translations[1] = data.translations[0]; } },
    { stage: 'text_shape', edit: () => '' },
    { stage: 'response_size', edit: () => 'private-'.repeat(2100) },
    { stage: 'unsafe_text', edit: text => text + '<private>' },
    { stage: 'markers', edit: text => text.replace(/⟦RFM:[^⟧]*⟧/u, '') },
    { stage: 'markers_order', edit: text => {
      const markers = text.match(/⟦RFM:[^⟧]*⟧/gu);
      return text.replace(markers[0], 'TEMP').replace(markers[1], markers[0]).replace('TEMP', markers[1]);
    } },
    { stage: 'numeric', edit: text => text + ' 999' },
    { stage: 'url', edit: text => text + ' https://private.example/' },
    { stage: 'contact', edit: text => text + ' @private-handle' },
    { stage: 'language', edit: text => text + ' خصوصي' },
    { stage: 'destinations', edit: text => text.replace('](', '](private-invalid-target') },
    { stage: 'completeness', source: { ...arabic, body: arabic.body.repeat(5) }, edit: () => 'News.' },
    { stage: 'field_limit', transform: data => { data.translations.find(unit => unit.id.startsWith('title:')).text = 'Radio '.repeat(121); } },
    { stage: 'final_language', source: { title: 'خبر', summary: '', body: 'خبر جديد', author: '' }, transform: data => { for (const item of data.translations) item.text = 'Rayan FM'; } },
  ];
  for (const scenario of cases) {
    const lines = [], logger = { error(line) { lines.push(JSON.parse(line)); } };
    const context = fixture({ respond: scenario.respond, transform(data) {
      scenario.transform?.(data);
      if (scenario.edit) {
        const item = data.translations.find(unit => unit.id.startsWith('body:'));
        if (item) item.text = scenario.edit(item.text);
      }
    } });
    await assert.rejects(translateArticle(context.ai, scenario.source || source, 'ar', { logger }), rejected, scenario.stage);
    assert.deepEqual(lines, [{ event: 'cms_article_translation_failed', stage: scenario.stage }], scenario.stage);
  }
});

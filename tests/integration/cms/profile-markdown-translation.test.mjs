import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers';
import { renderArticleMarkdown } from '../../../shared/article-markdown.mjs';
import { articleLinkStructure } from '../../../shared/article-links.mjs';
import { articleMediaStructure } from '../../../shared/article-media.mjs';
import { translateStaffText, prepareMarkdownTranslation, markdownTranslationChunks } from '../../../server/cms/translate.mjs';
import { translateChairmanText, CHAIRMAN_MESSAGE_LIMIT } from '../../../server/cms/chairman.mjs';

const marker = /⟦FMT:[^⟧]*⟧/gu;
const english = text => text.split(/(⟦FMT:[^⟧]*⟧)/u).map(part => part.startsWith('⟦FMT:') ? part : part.replace(/\p{Script=Arabic}+/gu, 'Radio')).join('');
const response = content => ({ choices: [{ finish_reason: 'stop', message: { content } }] });
const unavailable = { code: 'translation_unavailable' };

test('biography translation preserves Markdown, CRLF, links, contacts and literal nested code', async () => {
  const code = '> ```js\r\n> const label = "العربية";\r\n> ```';
  const source = '## خبرة\r\n\r\n**إعداد البرامج** و_ثقافة_.\r\n- عمل إذاعي\r\n1. حوار للمجتمع\r\n\r\n'
    + '[المزيد](https://rayanfm.net/programs/?lang=ar&item=12)\r\n+963 940 780 144\r\nnewsroom@example.com\r\n'
    + '`const title = "نص"`\r\n\r\n' + code;
  let calls = 0;
  const ai = { async run(_model, input) {
    calls++;
    const { text } = JSON.parse(input.messages[1].content);
    assert.ok(text.includes('⟦FMT:'));
    for (const literal of ['const label', 'const title', 'https://rayanfm.net', 'newsroom@example.com', '+963']) assert.equal(text.includes(literal), false);
    return response(english(text));
  } };
  const translated = await translateStaffText(ai, source, 9600, { markdown: true });
  assert.equal(calls, 1);
  assert.equal(translated, source.replace('`const title = "نص"`', 'PROTECTED_INLINE').replace(code, 'PROTECTED_BLOCK')
    .replace(/\p{Script=Arabic}+/gu, 'Radio').replace('PROTECTED_INLINE', '`const title = "نص"`').replace('PROTECTED_BLOCK', code));
  assert.deepEqual(articleLinkStructure(translated), articleLinkStructure(source));
  const rendered = renderArticleMarkdown(translated);
  assert.match(rendered, /<h2>/);
  assert.match(rendered, /<strong>/);
  assert.match(rendered, /<ol>/);
  assert.match(rendered, /const label = &quot;العربية&quot;;/);
});

test('shared Markdown translation preserves image/video destinations and translates their descriptions', async () => {
  const source = 'تقرير المجتمع\n\n![تغطية إذاعية](https://cdn.example.test/report.jpg)\n\n@[لقاء المجتمع](https://www.youtube.com/watch?v=AbCdEfGhI_1)';
  const ai = { async run(_model, input) {
    const { text } = JSON.parse(input.messages[1].content);
    assert.equal(text.includes('!['), false); assert.equal(text.includes('@['), false);
    assert.equal(text.includes('https://'), false);
    return response(english(text));
  } };
  for (const translated of [await translateStaffText(ai, source, 9600, { markdown: true }), await translateChairmanText(ai, source)]) {
    assert.deepEqual(articleMediaStructure(translated), articleMediaStructure(source));
    assert.equal(articleMediaStructure(translated).length, 2);
    assert.ok(translated.includes('![Radio Radio]')); assert.ok(translated.includes('@[Radio Radio]'));
    const rendered = renderArticleMarkdown(translated);
    assert.match(rendered, /class="article-image"/); assert.match(rendered, /class="article-video"/);
  }
});

test('plain job title translation keeps the existing provider contract and does not enable Markdown', async () => {
  let supplied;
  const result = await translateStaffText({ async run(_model, input) {
    supplied = input;
    return response('Program presenter');
  } }, 'مقدم برامج', 2560);
  assert.equal(result, 'Program presenter');
  assert.equal(JSON.parse(supplied.messages[1].content).text, 'مقدم برامج');
  assert.equal(supplied.messages[0].content.includes('⟦FMT:'), false);
  assert.equal(supplied.max_completion_tokens, 4096);
});

test('setext headings, dividers, escaped punctuation and hard breaks retain their Markdown semantics', async () => {
  const source = 'عنوان\n=====\n\nنص  \r\nسطر ثان.\n\n---\n\n\\#نص حرفي';
  const ai = { async run(_model, input) { return response(english(JSON.parse(input.messages[1].content).text)); } };
  const result = await translateStaffText(ai, source, 9600, { markdown: true });
  assert.equal(result, source.replace(/\p{Script=Arabic}+/gu, 'Radio'));
  const html = renderArticleMarkdown(result);
  assert.match(html, /<h2>/);
  assert.match(html, /<br>/);
  assert.match(html, /<hr>/);
  assert.match(html, /#Radio Radio/);
});

test('case-insensitive bare HTTP destinations are protected even without other formatting', async () => {
  const source = 'تفاصيل الإذاعة HTTPS://RAYANFM.NET/programs/?lang=ar&item=12';
  const ai = { async run(_model, input) {
    const { text } = JSON.parse(input.messages[1].content);
    assert.equal(text.includes('HTTPS://'), false);
    return response(english(text));
  } };
  assert.equal(await translateStaffText(ai, source, 9600, { markdown: true }), 'Radio Radio HTTPS://RAYANFM.NET/programs/?lang=ar&item=12');
  assert.equal(await translateChairmanText(ai, source), 'Radio Radio HTTPS://RAYANFM.NET/programs/?lang=ar&item=12');
});

test('single-character setext underlines preserve headings in biography and chairman translations', async () => {
  for (const underline of ['=', '-']) {
    const source = `عنوان\n${underline}\n\nرسالة إذاعية.`;
    const ai = { async run(_model, input) {
      const { text } = JSON.parse(input.messages[1].content);
      assert.ok(text.includes('⟦FMT:'), 'Setext syntax must use the protected Markdown path');
      assert.equal(text.includes(underline), false, 'The underline itself must be protected');
      return response(english(text));
    } };
    for (const result of [await translateStaffText(ai, source, 9600, { markdown: true }), await translateChairmanText(ai, source)]) {
      assert.equal(result, `Radio\n${underline}\n\nRadio Radio.`);
      assert.match(renderArticleMarkdown(result), /<h2>Radio<\/h2>/);
    }
  }
});

test('biography formatting or fact tampering, injected markup and incomplete prose fail without partial output', async () => {
  const source = '## خبرة\n\n**رسالة إذاعية طويلة للمجتمع والتراث والثقافة وتوثيق الحوارات الإعلامية.**\n[الإذاعة](https://rayanfm.net/)\n90.2';
  for (const transform of [
    text => text.replace(marker, ''),
    text => text + (text.match(marker) || [])[0],
    text => text.replace(/⟦FMT:[^⟧]*⟧/u, '⟦FMT:unknown:0⟧'),
    text => text + '<script>alert(1)</script>',
    text => text + '**new markup**',
    text => text + 'https://evil.example/',
    text => text + '99',
    text => text.replace(/(⟦FMT:[^⟧]*⟧)(⟦FMT:[^⟧]*⟧)(⟦FMT:[^⟧]*⟧)/u, '$1$2    $3'),
    text => text.replace(/(Radio\.)(⟦FMT:[^⟧]*⟧)/u, '$1 $2'),
    text => (text.match(marker) || []).join('') + ' A.',
  ]) await assert.rejects(translateStaffText({ async run(_model, input) {
    return response(transform(english(JSON.parse(input.messages[1].content).text)));
  } }, source, 9600, { markdown: true }), unavailable);
  await assert.rejects(translateStaffText({ async run(_model, input) {
    return response(english(JSON.parse(input.messages[1].content).text));
  } }, source, 10, { markdown: true }), unavailable);
});

test('full-sized Markdown chairman translation retains exact code and formatting across bounded concurrent sections', async () => {
  const code = '    const title = "نص عربي";\r\n';
  const prefix = '## رسالة إلى المجتمع\r\n\r\n';
  const prose = 'رسالة إذاعية للمجتمع والثقافة والتراث. '.repeat(1500).slice(0, CHAIRMAN_MESSAGE_LIMIT - prefix.length - code.length - 4);
  const source = prefix + prose + '\r\n\r\n' + code;
  assert.equal(source.length, CHAIRMAN_MESSAGE_LIMIT);
  let active = 0, maximum = 0;
  const lengths = [];
  const result = await translateChairmanText({ async run(_model, input) {
    const supplied = JSON.parse(input.messages[1].content);
    lengths.push(supplied.text.length);
    active++; maximum = Math.max(maximum, active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return response(english(supplied.text));
  } }, source);
  assert.equal(result, (prefix + prose + '\r\n\r\n').replace(/\p{Script=Arabic}+/gu, 'Radio') + code);
  assert.ok(lengths.length > 10);
  assert.ok(lengths.every(length => length <= 2500));
  assert.ok(maximum <= 4);
});

test('literal-only code is retained without a provider call and malformed delimiter runs remain bounded', async () => {
  let calls = 0;
  const ai = { async run() { calls++; throw Error('must not translate literal code'); } };
  const source = '```js\nconst title = "نص عربي";\n```';
  assert.equal(await translateStaffText(ai, source, 9600, { markdown: true }), source);
  assert.equal(await translateChairmanText(ai, source), source);
  assert.equal(calls, 0);
  const started = globalThis.performance.now();
  const plan = prepareMarkdownTranslation('## عنوان\n' + '`'.repeat(49980));
  const chunks = markdownTranslationChunks(plan.text, 2500);
  assert.ok(chunks.every(chunk => chunk.text.length <= 2500));
  assert.equal(chunks.map(chunk => chunk.text + chunk.separator).join(''), plan.text);
  assert.ok(globalThis.performance.now() - started < 1500);
});

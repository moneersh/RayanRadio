import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { JSDOM } from 'jsdom';
import { articleMarkdownCodeRanges, articleMarkdownPlainText, renderArticleMarkdown, validateArticleMarkdown } from '../../../shared/article-markdown.mjs';

const documentOf = source => new JSDOM(`<article>${renderArticleMarkdown(source)}</article>`).window.document;

test('Arabic and English article Markdown produces semantic headings, emphasis, lists, quotes and code', () => {
  for (const [heading, text] of [['Responsibilities', 'Prepare radio programs'], ['المهام والمسؤوليات', 'إعداد البرامج الإذاعية']]) {
    const document = documentOf(`## ${heading}\n\n**${text}** and _emphasis_ and ~~old~~.\n\n- First\n- Second\n\n1. One\n2. Two\n\n> Quote\n\nUse \`code\`.\n\n---\n\n\`\`\`html\n<script>inert</script>\n\`\`\``);
    assert.equal(document.querySelector('h2').textContent, heading);
    assert.equal(document.querySelector('strong').textContent, text);
    assert.equal(document.querySelector('em').textContent, 'emphasis');
    assert.equal(document.querySelector('s').textContent, 'old');
    assert.equal(document.querySelectorAll('ul > li').length, 2);
    assert.equal(document.querySelectorAll('ol > li').length, 2);
    assert.equal(document.querySelector('blockquote p').textContent, 'Quote');
    assert.equal(document.querySelector('p > code').textContent, 'code');
    assert.equal(document.querySelector('pre[dir="ltr"] > code').textContent, '<script>inert</script>\n');
    assert.ok(document.querySelector('hr'));
    assert.equal(document.querySelector('script'), null);
  }
});

test('article-body headings cannot add another H1 or skip rendered heading levels', () => {
  const document = documentOf('# Introduction\n\n## Another section\n\n##### Nested\n\n##### Same\n\n###### Child\n\n### Return');
  assert.equal(document.querySelector('h1'), null);
  assert.deepEqual([...document.querySelectorAll('h2,h3,h4,h5,h6')].map(element => element.tagName), ['H2', 'H2', 'H3', 'H3', 'H4', 'H3']);
  const issues = validateArticleMarkdown('# Introduction\n\n## Another section\n\n##### Nested');
  assert.ok(issues.some(issue => issue.line === 1 && /already supplies H1/.test(issue.message)));
  assert.ok(issues.some(issue => issue.line === 5 && /skipping heading levels/.test(issue.message)));
});

test('embedded Markdown headings fit program panels and employee biography outlines', () => {
  for (const headingLevel of [3, 4]) {
    const document = new JSDOM(renderArticleMarkdown('# Section\n\n### Subsection\n\n###### Deep heading', { headingLevel })).window.document;
    assert.deepEqual([...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(element => element.tagName), [`H${headingLevel}`, `H${headingLevel + 1}`, `H${Math.min(6, headingLevel + 2)}`]);
    assert.equal(document.querySelector('h1'), null);
  }
});

test('existing named links, bare Arabic URLs and standalone phone direction retain their public contract', () => {
  const document = documentOf('اقرأ [**التفاصيل**](https://example.com/?a=1&b=2) ثم https://rayanfm.net/contact/،\n\n+963 940 780 144\n\nhttps://rayanfm.net/');
  const links = [...document.querySelectorAll('a')];
  assert.equal(links.length, 3);
  assert.equal(links[0].href, 'https://example.com/?a=1&b=2');
  assert.equal(links[0].querySelector('bdi strong').textContent, 'التفاصيل');
  for (const anchor of links) {
    assert.equal(anchor.className, 'article-link');
    assert.equal(anchor.target, '_blank');
    assert.equal(anchor.rel, 'noopener noreferrer');
    assert.equal(anchor.dir, 'auto');
  }
  assert.equal(links[1].textContent, 'https://rayanfm.net/contact/');
  assert.match(links[1].parentElement.textContent, /،$/);
  assert.equal([...document.querySelectorAll('p')].find(element => element.textContent === '+963 940 780 144').dir, 'ltr');
  assert.equal(links[2].parentElement.dir, 'ltr');
  for (const href of ['https://example.com/?q=_value_', 'https://example.com/?q=a*b*c', 'https://example.com/?q=**value**']) {
    const current = documentOf(`Read ${href} today.`);
    assert.equal(current.querySelector('a').href, href);
    assert.equal(current.querySelector('em,strong'), null);
  }
  for (const [source, selector] of [['**Visit https://example.com**', 'strong a'], ['_Visit https://example.com_', 'em a'], ['~~Visit https://example.com~~', 's a']]) {
    const current = documentOf(source);
    assert.equal(current.querySelector(selector).href, 'https://example.com/');
    assert.deepEqual(validateArticleMarkdown(source), []);
  }
  assert.equal(documentOf('<https://example.com/?q=_value_>').querySelector('a').href, 'https://example.com/?q=_value_');
});

test('unsafe, unfinished, title-bearing links and inline images stay literal and do not create destinations', () => {
  for (const source of [
    '[Read](javascript:alert(1);https://example.com)', '[Read](data:text/html,<script>alert(1)</script>)',
    '[Read](https://user:password@example.com)', '[Read](https://example.com\\@evil.test)',
    '[Read](https://example.com "title")', '[Read](https://example.com',
    '![Image](https://example.com/image.jpg)', '![Image](data:image/svg+xml,<svg onload=alert(1)>)',
  ]) {
    const document = documentOf(source);
    assert.equal(document.querySelector('a,img,iframe,script,svg'), null, source);
    assert.equal(document.querySelector('article').textContent.trim(), source, source);
    assert.ok(validateArticleMarkdown(source).length, source);
  }
  const escaped = documentOf('\\[Read](https://example.com)');
  assert.equal(escaped.querySelector('a'), null, 'An escaped Markdown link is not re-parsed by bare URL linking');
});

test('raw HTML and attribute payloads remain text, and untrusted code-language labels create no attributes', () => {
  const source = '<img src="https://tracker.example/pixel" onerror="alert(1)">\n\n<svg><a xlink:href="javascript:alert(1)">x</a></svg>\n\n[<img src=x onerror=alert(1)>](https://example.com/?a=1&b=2)\n\n```x" onclick="alert(1)\n</code></pre><iframe src=https://example.com>\n```';
  const document = documentOf(source);
  assert.equal(document.querySelector('img,svg,iframe,script,[onerror],[onclick],[style]'), null);
  assert.equal(document.querySelectorAll('a').length, 1);
  assert.equal(document.querySelector('a').textContent, '<img src=x onerror=alert(1)>');
  assert.match(document.querySelector('pre code').textContent, /<iframe/);
  assert.equal(document.querySelector('pre code').attributes.length, 0);
});

test('formatting checks report line numbers without rejecting ordinary text or diagnosing code contents', () => {
  const source = '##No space\n\n```markdown\n#not a heading\n<img src=x>\n![x](https://example.com/x)';
  const issues = validateArticleMarkdown(source);
  assert.deepEqual(issues.map(issue => issue.line), [1, 3]);
  assert.match(issues[0].message, /space after #/);
  assert.match(issues[1].message, /Close this code block/);
  assert.deepEqual(validateArticleMarkdown('Plain text.\nAnother line.\n\n## A section\n\n**Bold** and _emphasis_.'), []);
  assert.deepEqual(validateArticleMarkdown('> ```text\n> literal\n> ```'), []);
  assert.deepEqual(validateArticleMarkdown('~~~js\ncode\n~~~~'), []);
  assert.match(validateArticleMarkdown('**Unfinished heading')[0].message, /both sides of \*\*/);
  assert.match(validateArticleMarkdown('~~Unfinished strike')[0].message, /both sides of ~~/);
  assert.deepEqual(validateArticleMarkdown('2 ** 3 and word_under_score and `**literal` and \\**escaped'), []);
});

test('plain captions remove formatting while retaining named destinations, line breaks and literal code', () => {
  const source = '## Apply today\n\n**Read** [the opportunity](https://rayanfm.net/careers/) then https://rayanfm.net/contact/.\nNext line.\n\n- _First_\n- Second\n\n`**literal**`';
  assert.equal(articleMarkdownPlainText(source), 'Apply today\n\nRead the opportunity (https://rayanfm.net/careers/) then https://rayanfm.net/contact/.\nNext line.\n\nFirst\n\nSecond\n\n**literal**');
  assert.equal(articleMarkdownPlainText('[https://rayanfm.net/](https://rayanfm.net/)'), 'https://rayanfm.net/');
  assert.equal(articleMarkdownPlainText('[bad](javascript:alert(1))'), '[bad](javascript:alert(1))');
});

test('complete translated bodies longer than source limits remain formatted and are never truncated', () => {
  const content = 'تفاصيل البرنامج الإذاعي '.repeat(2500);
  const source = `## Translation\n\n${content}\n\n**THE END**`;
  assert.ok(source.length > 20000 && source.length < 80000);
  const document = documentOf(source);
  assert.equal(document.querySelector('strong').textContent, 'THE END');
  assert.ok(document.querySelector('article').textContent.includes(content.trimEnd()));
  assert.ok(articleMarkdownPlainText(source).endsWith('THE END'));
  const oversized = '<script>'.repeat(11000);
  const fallback = documentOf(oversized);
  assert.equal(fallback.querySelector('script'), null);
  assert.equal(fallback.querySelector('article').textContent, oversized);
});

test('translation code ranges use exact original CRLF offsets and include nested and indented blocks', () => {
  const source = '## Title\r\n\r\nA `literal` paragraph.\r\n\r\n> ```js\r\n> code();\r\n> ```\r\n\r\n    indented();\r\n';
  const ranges = articleMarkdownCodeRanges(source);
  assert.deepEqual(ranges.blocks.map(range => source.slice(range.start, range.end)), ['> ```js\r\n> code();\r\n> ```\r\n', '    indented();\r\n']);
  assert.ok(ranges.inline.some(range => source.slice(range.start, range.end) === 'A `literal` paragraph.\r\n'));
});

test('maximum-size malformed bracket runs stay bounded and preserve every character', () => {
  for (const source of ['['.repeat(20000), '['.repeat(79999) + ']', '<a'.repeat(39999), 'https://example.com/' + ')'.repeat(79000), '> '.repeat(10000)]) {
    const start = performance.now();
    const html = renderArticleMarkdown(source);
    const plain = articleMarkdownPlainText(source);
    validateArticleMarkdown(source);
    assert.ok(performance.now() - start < 2000, `Bounded parsing for ${source.length} characters`);
    assert.ok(html.length);
    if (source.startsWith('[')) assert.equal(plain, source);
  }
});

test('missing and non-string input never reaches Markdown parsing', () => {
  for (const source of ['', null, undefined, 12, {}]) {
    assert.equal(renderArticleMarkdown(source), '');
    assert.equal(articleMarkdownPlainText(source), '');
    assert.deepEqual(validateArticleMarkdown(source), []);
  }
});

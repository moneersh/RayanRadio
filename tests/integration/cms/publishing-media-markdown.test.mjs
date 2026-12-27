import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { JSDOM } from 'jsdom';
import { articleImageMarkup, articleImageUrl, articleMediaReferences, articleMediaStructure, articleVideoMarkup, articleVideoUrl } from '../../../shared/article-media.mjs';
import { articleMarkdownPlainText, renderArticleMarkdown, validateArticleMarkdown } from '../../../shared/article-markdown.mjs';

const documentOf = source => new JSDOM(`<article>${renderArticleMarkdown(source)}</article>`).window.document;

test('image helpers accept HTTPS raster images and serialize safe descriptions and URL parentheses', () => {
  for (const extension of ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'JPG']) {
    const source = `https://images.example/report.${extension}?size=large&token=abc`;
    assert.equal(articleImageUrl(source), source);
    const markup = articleImageMarkup('صورة الخبر', source);
    const document = documentOf(markup);
    const image = document.querySelector('img.article-image');
    assert.equal(image.src, source);
    assert.equal(image.alt, 'صورة الخبر');
    assert.equal(image.getAttribute('loading'), 'lazy');
    assert.equal(image.getAttribute('decoding'), 'async');
    assert.deepEqual(validateArticleMarkdown(markup), []);
  }
  assert.equal(articleImageMarkup('', 'https://example.com/photo(1).jpg'), '![Image](https://example.com/photo%281%29.jpg)');
  assert.equal(articleImageMarkup('Bad [description]', 'https://example.com/photo.jpg'), null);
  assert.equal(articleImageMarkup('Line\nbreak', 'https://example.com/photo.jpg'), null);
});

test('unsafe image URLs and markup payloads cannot create media or attributes', () => {
  for (const source of ['http://example.com/photo.jpg', 'data:image/png;base64,AAAA', 'javascript:alert(1)', 'https://example.com/photo.svg', 'https://example.com/photo.svg?name=photo.jpg', 'https://example.com/page.html', 'https://user:pass@example.com/photo.jpg', 'https://example.com\\@evil.test/photo.jpg', 'https://example.com/photo.jpg\n', 'https://example.com/%0aphoto.jpg']) {
    assert.equal(articleImageUrl(source), null, source);
    assert.equal(articleImageMarkup('Photo', source), null, source);
  }
  const label = '<img src=x onerror=alert(1)> "quoted"';
  const document = documentOf(articleImageMarkup(label, 'https://example.com/photo.jpg?x=1&y=2'));
  assert.equal(document.querySelectorAll('img').length, 1);
  assert.equal(document.querySelector('img').alt, label);
  assert.equal(document.querySelector('[onerror],script,iframe'), null);
});

test('known video links create only canonical provider frames without autoplay', () => {
  for (const source of ['https://youtu.be/Abcdefg1234?autoplay=1', 'https://www.youtube.com/watch?v=Abcdefg1234&autoplay=1', 'https://youtube.com/shorts/Abcdefg1234', 'https://www.youtube-nocookie.com/embed/Abcdefg1234']) {
    const video = articleVideoUrl(source);
    assert.equal(video.kind, 'youtube');
    assert.equal(video.embedUrl, 'https://www.youtube-nocookie.com/embed/Abcdefg1234');
    const markup = articleVideoMarkup('Video report', source);
    const iframe = documentOf(`Before\n\n${markup}\n\nAfter`).querySelector('.article-video iframe');
    assert.equal(iframe.src, video.embedUrl);
    assert.equal(iframe.title, 'Video report');
    assert.equal(iframe.getAttribute('loading'), 'lazy');
    assert.equal(iframe.hasAttribute('allowfullscreen'), true);
    assert.equal(iframe.getAttribute('allow').includes('autoplay'), false);
    assert.deepEqual(validateArticleMarkdown(markup), []);
  }
  for (const source of ['https://vimeo.com/123456789', 'https://player.vimeo.com/video/123456789']) {
    const video = articleVideoUrl(source);
    assert.equal(video.kind, 'vimeo');
    assert.equal(documentOf(articleVideoMarkup('تقرير مرئي', source)).querySelector('iframe').src, 'https://player.vimeo.com/video/123456789');
  }
});

test('direct HTTPS videos render as native players with controls and source MIME types', () => {
  for (const [extension, type] of [['mp4', 'video/mp4'], ['webm', 'video/webm'], ['ogv', 'video/ogg'], ['ogg', 'video/ogg']]) {
    const url = `https://media.example/report.${extension}?v=1&lang=ar`;
    const document = documentOf(articleVideoMarkup('تقرير الخبر', url));
    const video = document.querySelector('.article-video video');
    assert.equal(video.controls, true);
    assert.equal(video.getAttribute('preload'), 'metadata');
    assert.equal(video.getAttribute('aria-label'), 'تقرير الخبر');
    assert.equal(video.querySelector('source').src, url);
    assert.equal(video.querySelector('source').type, type);
    assert.equal(video.hasAttribute('autoplay'), false);
    assert.equal(document.querySelector('iframe'), null);
  }
});

test('untrusted video providers, credentials, unsafe schemes and malformed IDs remain literal', () => {
  for (const source of ['https://youtube.com.evil.test/watch?v=Abcdefg1234', 'https://evil.test/embed/Abcdefg1234', 'https://youtube.com/watch?v=short', 'https://youtube.com/watch?v=Abcdefg1234&v=Xbcdefg1234', 'https://youtube.com:444/watch?v=Abcdefg1234', 'https://vimeo.com/123/extra', 'https://player.vimeo.com/video/123/other', 'http://example.com/video.mp4', 'https://user:pass@example.com/video.mp4', 'javascript:alert(1)', 'data:video/mp4;base64,AAAA']) {
    assert.equal(articleVideoUrl(source), null, source);
    const markup = `@[Video](${source})`;
    const document = documentOf(markup);
    assert.equal(document.querySelector('iframe,video,a,script'), null, source);
    assert.equal(document.querySelector('article').textContent.trim(), markup, source);
    assert.ok(validateArticleMarkdown(markup).length, source);
  }
});

test('media syntax is inert in code and when escaped, and it works between ordinary paragraphs', () => {
  const image = '![Photo](https://example.com/photo.jpg)', video = '@[Report](https://youtu.be/Abcdefg1234)';
  for (const source of [`\`${image}\` and \`${video}\``, `\`\`\`markdown\n${image}\n${video}\n\`\`\``, `\\${image}\n\n\\${video}`]) {
    const document = documentOf(source);
    assert.equal(document.querySelector('img,iframe,video,a'), null, source);
    assert.ok(document.querySelector('article').textContent.includes(image));
    assert.ok(document.querySelector('article').textContent.includes(video));
  }
  const document = documentOf(`Before ${image} after.\n\nWatch ${video} here.`);
  assert.equal(document.querySelectorAll('img').length, 1);
  assert.equal(document.querySelectorAll('iframe').length, 1);
  assert.match(document.querySelector('article').textContent, /Before\s+after/);
});

test('plain social captions keep media descriptions and destinations without embed syntax', () => {
  const source = '## News\n\n![صورة الخبر](https://example.com/news.jpg)\n\n@[Video report](https://youtu.be/Abcdefg1234)';
  assert.equal(articleMarkdownPlainText(source), 'News\n\nصورة الخبر (https://example.com/news.jpg)\n\nVideo report (https://youtu.be/Abcdefg1234)');
});

test('translation media ranges preserve exact source locations, ordered destinations and escaped syntax', () => {
  const source = 'Intro\r\n\r\n![صورة](https://example.com/photo.jpg)\r\n\r\n@[Report](https://youtu.be/Abcdefg1234)\n\\![Escaped](https://example.com/ignored.jpg)';
  const references = articleMediaReferences(source);
  assert.equal(references.length, 2);
  assert.deepEqual(references.map(reference => source.slice(reference.labelStart, reference.labelEnd)), ['صورة', 'Report']);
  assert.deepEqual(references.map(reference => source.slice(reference.start, reference.end)), ['![صورة](https://example.com/photo.jpg)', '@[Report](https://youtu.be/Abcdefg1234)']);
  assert.deepEqual(articleMediaStructure(source), [{ kind: 'image', url: 'https://example.com/photo.jpg' }, { kind: 'video', url: 'https://youtu.be/Abcdefg1234' }]);
  const expandedLabel = 'Translated image description '.repeat(25);
  assert.ok(expandedLabel.length > 300 && expandedLabel.length < 1200);
  assert.equal(articleImageMarkup(expandedLabel, 'https://example.com/photo.jpg'), null, 'New source descriptions stay within the editor limit');
  assert.equal(documentOf(`![${expandedLabel}](https://example.com/photo.jpg)`).querySelector('img').alt, expandedLabel);
});

test('malformed maximum-sized media candidates stay bounded', () => {
  for (const source of ['!['.repeat(40000), '@['.repeat(40000), '@[Video]('.repeat(8000)]) {
    const start = performance.now();
    renderArticleMarkdown(source); articleMarkdownPlainText(source); validateArticleMarkdown(source); articleMediaReferences(source);
    assert.ok(performance.now() - start < 2000);
  }
});

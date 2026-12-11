import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleLinkUrl, articleLinkMarkup, articleTextSegments, articlePlainText } from '../../../shared/article-links.mjs';

test('article addresses accept only absolute HTTP(S) without credentials or ambiguous browser input', () => {
  assert.equal(articleLinkUrl('HTTPS://EXAMPLE.COM/contact?a=1&b=2#details'), 'https://example.com/contact?a=1&b=2#details');
  assert.equal(articleLinkUrl('http://localhost:8080/read'), 'http://localhost:8080/read');
  assert.equal(articleLinkUrl('https://مثال.إختبار/مقال'), new URL('https://مثال.إختبار/مقال').href);
  for (const value of [null, undefined, 12, '', 'javascript:alert(1)', 'data:text/html,test', 'mailto:radio@example.com',
    '/news/', '//example.com/', 'https:///example.com', 'https://', 'https://user:password@example.com',
    'https://@example.com', 'https://example.com\\@evil.test', 'https://example.com/a b',
    'https://example.com/\nnext', '\thttps://example.com/', 'https://example.com/\u0000', 'https://example.com/\u202eevil',
    'https://example.com/"onclick=x', 'https://example.com/<script>', 'https://example.com/`test']) {
    assert.equal(articleLinkUrl(value), null, String(value));
  }
});

test('named-link builder round-trips Arabic labels and URL punctuation without accepting link structure in labels', () => {
  const markup = articleLinkMarkup('  اقرأ التفاصيل  ', 'https://example.com/story_(radio)?a=1&b=2');
  assert.equal(markup, '[اقرأ التفاصيل](https://example.com/story_%28radio%29?a=1&b=2)');
  assert.deepEqual(articleTextSegments(markup), [{ text: 'اقرأ التفاصيل', href: 'https://example.com/story_%28radio%29?a=1&b=2' }]);
  assert.equal(articleLinkMarkup('', 'https://example.com'), 'https://example.com/');
  assert.equal(articleLinkMarkup(null, 'https://example.com'), 'https://example.com/');
  const bare = articleLinkMarkup('', 'https://example.com/?filter[]=news');
  assert.equal(bare, 'https://example.com/?filter[]=news');
  assert.equal(articlePlainText(bare), bare);
  assert.deepEqual(articleTextSegments(bare), [{ text: bare, href: bare }]);
  for (const label of ['bad\nlabel', 'bad\tlabel', '[nested]', 'trailing]', 'back\\slash', '\u202elabel', 3]) {
    assert.equal(articleLinkMarkup(label, 'https://example.com'), null);
  }
  assert.equal(articleLinkMarkup('Read', 'javascript:alert(1)'), null);
});

test('article segments preserve old text and paragraphs while automatically linking full web URLs', () => {
  const body = 'بداية الخبر.\n\nراجع [التفاصيل](https://example.com/details?a=1&b=2) أو https://rayanfm.net/contact/.\nنهاية.';
  assert.deepEqual(articleTextSegments(body), [
    { text: 'بداية الخبر.\n\nراجع ' },
    { text: 'التفاصيل', href: 'https://example.com/details?a=1&b=2' },
    { text: ' أو ' },
    { text: 'https://rayanfm.net/contact/', href: 'https://rayanfm.net/contact/' },
    { text: '.\nنهاية.' },
  ]);
  assert.equal(articlePlainText(body), 'بداية الخبر.\n\nراجع التفاصيل (https://example.com/details?a=1&b=2) أو https://rayanfm.net/contact/.\nنهاية.');
  for (const value of ['', null, undefined, {}]) {
    assert.deepEqual(articleTextSegments(value), []); assert.equal(articlePlainText(value), '');
  }
  const old = 'نص قديم بلا روابط.\nالسطر الثاني.\n\n+963 940 780 144';
  assert.deepEqual(articleTextSegments(old), [{ text: old }]); assert.equal(articlePlainText(old), old);
});

test('automatic URLs discard sentence punctuation and unmatched closing brackets while preserving balanced URL parentheses', () => {
  for (const [body, visible] of [
    ['Read https://example.com/path.,!?;:', 'https://example.com/path'],
    ['اقرأ https://example.com/path،؛؟۔…', 'https://example.com/path'],
    ['(https://example.com/story_(radio)).', 'https://example.com/story_(radio)'],
    ['https://example.com/story_(radio)', 'https://example.com/story_(radio)'],
    ['https://example.com/path]}»', 'https://example.com/path'],
    ['https://[::1]/path', 'https://[::1]/path'],
  ]) {
    const links = articleTextSegments(body).filter(segment => segment.href);
    assert.equal(links.length, 1, body); assert.equal(links[0].text, visible);
    assert.equal(links[0].href, articleLinkUrl(visible));
    assert.equal(articleTextSegments(body).map(segment => segment.text).join(''), body);
  }
  assert.deepEqual(articleTextSegments('embeddedhttps://example.com/path'), [{ text: 'embeddedhttps://example.com/path' }]);
});

test('invalid named links, unsafe targets and image-like markup stay completely inert including embedded safe-looking URLs', () => {
  for (const value of [
    '[Read](javascript:alert(1);https://example.com)',
    '[Read](data:text/html,<a href="https://example.com">click</a>)',
    '[Read](https://user:password@example.com)',
    '[Read](https://example.com\\@evil.test)',
    '[Read](https://example.com "title")',
    '[Read](https://example.com/<script>)',
    '[Read](https://example.com',
    '[Read https://example.com',
    '[https://example.com]',
    '[outer [nested](https://example.com)',
    '![](https://example.com/image.jpg)',
    '![Image](https://example.com/image.jpg)',
    '[](https://example.com)',
  ]) {
    assert.deepEqual(articleTextSegments(value), [{ text: value }], value);
    assert.equal(articlePlainText(value), value);
  }
  const value = '[invalid](javascript:https://example.com) then https://rayanfm.net/';
  assert.deepEqual(articleTextSegments(value), [
    { text: '[invalid](javascript:https://example.com) then ' },
    { text: 'https://rayanfm.net/', href: 'https://rayanfm.net/' },
  ]);
});

test('safe label text remains literal rather than interpreting HTML or other Markdown', () => {
  const text = '[<img src=x onerror=alert(1)>](https://example.com/?a=1&b=2) **bold** _italic_';
  assert.deepEqual(articleTextSegments(text), [
    { text: '<img src=x onerror=alert(1)>', href: 'https://example.com/?a=1&b=2' },
    { text: ' **bold** _italic_' },
  ]);
  assert.equal(articlePlainText(text), '<img src=x onerror=alert(1)> (https://example.com/?a=1&b=2) **bold** _italic_');
});

test('maximum article-sized punctuation and bracket runs preserve text without repeated suffix scanning', () => {
  const suffix = ')'.repeat(19000), body = `https://example.com/${suffix}`;
  assert.deepEqual(articleTextSegments(body), [{ text: 'https://example.com/', href: 'https://example.com/' }, { text: suffix }]);
  const plainBrackets = '[note]'.repeat(3000);
  assert.deepEqual(articleTextSegments(plainBrackets), [{ text: plainBrackets }]);
  const brokenLines = '[unfinished\n'.repeat(1500);
  assert.deepEqual(articleTextSegments(brokenLines), [{ text: brokenLines }]);
});

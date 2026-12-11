import { CmsError } from './errors.mjs';

const origin = 'https://rayanfm.net';
const news = `${origin}/news/`;
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const address = post => `${news}${encodeURIComponent(post.slug)}/`;
const iso = value => Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
const readableDate = value => iso(value) ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'Asia/Damascus' }).format(new Date(value)) : '';
const direction = value => /\p{Script=Arabic}/u.test(value || '') ? 'rtl' : 'ltr';
const picture = value => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ['rayanfm.net', 'www.rayanfm.net', 'admin.rayanfm.net'].includes(url.hostname)
      && !url.username && !url.password && !url.port && !url.search && !url.hash
      && /^\/media\/[A-Za-z0-9_-]{1,100}\.(?:jpe?g|png|webp)$/.test(url.pathname) ? url.href : '';
  } catch { return ''; }
};

const styles = `
:root{font-family:Arial,sans-serif;color:#172348;background:#f5f7fb;line-height:1.7;color-scheme:light}*{box-sizing:border-box}body{margin:0}a{color:#25397c;text-underline-offset:.2em}a:focus-visible{outline:3px solid #f57e20;outline-offset:5px}header,footer{background:#fff;border-block:1px solid #dce3ef}header{border-top:4px solid #f57e20}nav,main,footer>div{max-width:1080px;margin:auto;padding:24px}nav{display:flex;align-items:center;justify-content:space-between;gap:20px;flex-wrap:wrap}.brand{text-decoration:none;font-weight:800;font-size:1.5rem}.brand span{color:#a8480c;font-size:.85rem;margin-inline-start:8px}nav>div,footer>div{display:flex;gap:20px;flex-wrap:wrap}main{min-height:65vh;padding-block:48px 72px}.eyebrow{color:#a8480c;text-transform:uppercase;font-size:.8rem;font-weight:700;letter-spacing:.08em}h1{font-size:clamp(2rem,5vw,3.25rem);line-height:1.3;margin-block:12px 20px;overflow-wrap:anywhere}h2{line-height:1.4}.intro{max-width:700px;color:#53617c}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));gap:24px;margin-block-start:36px}.card,article{background:#fff;border:1px solid #dce3ef;border-radius:16px;overflow:hidden}.card img{width:100%;height:210px;object-fit:cover}.card>div{padding:24px}.card h2{margin-block:8px 12px}.card p{overflow-wrap:anywhere}.meta{color:#5c6780;font-size:.9rem}.article-wrap{max-width:820px}.article-head,.article-body{padding:clamp(24px,5vw,48px)}.article-head{padding-block-end:20px}.article-head h1{font-size:clamp(1.8rem,4vw,2.65rem)}.lead{font-size:1.15rem;color:#53617c}.hero{display:block;width:100%;max-height:580px;object-fit:contain;background:#edf0f6}.article-body{font-size:1.1rem;padding-block-start:16px;overflow-wrap:anywhere}.article-body p{white-space:pre-wrap;margin-block:0 1.25em}.empty{padding:32px;background:#fff;border:1px solid #dce3ef;border-radius:16px;margin-top:32px}footer{font-size:.9rem}footer>div{justify-content:space-between}@media(max-width:480px){nav,main,footer>div{padding-inline:18px}main{padding-block-start:30px}nav>div{gap:14px}.article-head,.article-body{padding-inline:22px}}
`;

function layout({ title, description, canonical, content, nonce, structured = null, image = '', language = 'en' }) {
  const json = structured ? `<script type="application/ld+json" nonce="${nonce}">${JSON.stringify(structured).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')}</script>` : '';
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title><meta name="description" content="${escape(description)}"><link rel="canonical" href="${escape(canonical)}"><link rel="alternate" type="application/rss+xml" title="Rayan FM News" href="${news}rss.xml"><meta property="og:site_name" content="Rayan FM"><meta property="og:type" content="${structured ? 'article' : 'website'}"><meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}"><meta property="og:url" content="${escape(canonical)}">${image ? `<meta property="og:image" content="${escape(image)}">` : ''}<style nonce="${nonce}">${styles}</style>${json}</head><body><header><nav aria-label="Main navigation"><a class="brand" href="${origin}/">Rayan FM <span>90.2</span></a><div><a href="${news}">News · الأخبار</a><a href="${origin}/programs/">Programs</a><a href="${origin}/about/">About</a><a href="${origin}/contact/">Contact</a></div></nav></header>${content}<footer><div><span>Rayan FM · راديو الريان</span><span><a href="${news}rss.xml">RSS feed</a> · <a href="${origin}/privacy-policy/">Privacy policy</a></span></div></footer></body></html>`;
}

function archive({ posts, nextOffset, offset = 0 }, nonce) {
  const cards = posts.map(post => {
    const image = picture(post.imageUrl);
    return `<section class="card" dir="${direction(post.title)}">${image ? `<img src="${escape(image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}<div><p class="meta"><time datetime="${escape(iso(post.publishedAt) || '')}">${escape(readableDate(post.publishedAt))}</time></p><h2><a href="${escape(address(post))}">${escape(post.title)}</a></h2><p>${escape(post.summary)}</p>${post.author ? `<p class="meta">${escape(post.author)}</p>` : ''}</div></section>`;
  }).join('');
  const page = offset / 100 + 1;
  const pagination = offset || nextOffset != null ? `<nav aria-label="News pages">${offset ? `<a href="${news}${page > 2 ? `?page=${page - 1}` : ''}">← Newer articles</a>` : '<span></span>'}${nextOffset != null ? `<a href="${news}?page=${page + 1}">Older articles →</a>` : ''}</nav>` : '';
  return layout({ title: 'News & Updates | Rayan FM', description: 'News, stories and announcements from Rayan FM 90.2.', canonical: news + (page > 1 ? `?page=${page}` : ''), nonce,
    content: `<main><p class="eyebrow">From the newsroom</p><h1>News & Updates <span lang="ar" dir="rtl">الأخبار</span></h1><p class="intro">Stories, station announcements and community updates from Rayan FM 90.2.</p>${posts.length ? `<div class="grid">${cards}</div>` : '<p class="empty">No articles have been published yet. الأخبار المنشورة ستظهر هنا.</p>'}${pagination}</main>` });
}

function article(post, nonce) {
  const image = picture(post.imageUrl);
  const published = iso(post.publishedAt);
  const updated = iso(post.updatedAt);
  const structured = {
    '@context': 'https://schema.org', '@type': 'Article', headline: post.title, description: post.summary,
    mainEntityOfPage: address(post), url: address(post), ...(published ? { datePublished: published } : {}),
    ...(updated ? { dateModified: updated } : {}), ...(image ? { image: [image] } : {}),
    ...(post.author ? { author: { '@type': 'Person', name: post.author } } : {}),
    publisher: { '@type': 'Organization', name: 'Rayan FM', url: origin },
  };
  return layout({ title: `${post.title} | Rayan FM`, description: post.summary, canonical: address(post), nonce, image, structured,
    language: direction(post.title + post.body) === 'rtl' ? 'ar' : 'en',
    content: `<main class="article-wrap"><p><a href="${news}">← All news · الأخبار</a></p><article dir="${direction(post.title + post.body)}"><div class="article-head"><h1>${escape(post.title)}</h1><p class="meta">${escape(post.author)}${post.author && published ? ' · ' : ''}<time datetime="${escape(published || '')}">${escape(readableDate(post.publishedAt))}</time></p>${post.summary ? `<p class="lead">${escape(post.summary)}</p>` : ''}</div>${image ? `<img class="hero" src="${escape(image)}" alt="" referrerpolicy="no-referrer">` : ''}<div class="article-body">${post.body.split(/\n\s*\n/).map(paragraph => `<p>${escape(paragraph)}</p>`).join('')}</div></article></main>` });
}

export async function renderPublishingPublic(request, env, center) {
  const url = new URL(request.url);
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))));
  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=0, must-revalidate',
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src https://rayanfm.net https://www.rayanfm.net https://admin.rayanfm.net; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  });
  if (url.hostname !== 'rayanfm.net' && url.hostname !== 'www.rayanfm.net') headers.set('X-Robots-Tag', 'noindex, nofollow');
  const respond = (body, status = 200) => new Response(request.method === 'HEAD' ? null : body, { status, headers });
  const redirect = path => { headers.set('Location', origin + path); return respond(null, 308); };
  if (!['GET', 'HEAD'].includes(request.method)) { headers.set('Allow', 'GET, HEAD'); headers.set('X-Robots-Tag', 'noindex'); return respond('Method not allowed', 405); }
  if (url.pathname === '/news') return redirect('/news/');
  if (url.hostname === 'www.rayanfm.net') return redirect(url.pathname);
  try {
    if (url.pathname === '/news/') {
      const page = url.searchParams.get('page') || '1';
      if (!/^[1-9]\d{0,4}$/.test(page) || Number(page) > 10001 || url.searchParams.getAll('page').length > 1) throw new CmsError('publication_not_found', 404);
      const offset = (Number(page) - 1) * 100;
      const result = await center.publicList(env, { offset });
      if (offset && !result.posts.length) throw new CmsError('publication_not_found', 404);
      return respond(archive({ ...result, offset }, nonce));
    }
    const sitemapPage = /^\/news\/sitemap-([1-9]\d{0,4})\.xml$/.exec(url.pathname);
    if (['/news/rss.xml', '/news/sitemap.xml'].includes(url.pathname) || sitemapPage) {
      const offset = sitemapPage ? (Number(sitemapPage[1]) - 1) * 100 : 0;
      if (offset > 1000000) throw new CmsError('publication_not_found', 404);
      const { posts, total = posts.length } = await center.publicList(env, { offset });
      if (offset && !posts.length) throw new CmsError('publication_not_found', 404);
      if (url.pathname.endsWith('/rss.xml')) {
        headers.set('Content-Type', 'application/rss+xml; charset=utf-8');
        return respond(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>Rayan FM News</title><link>${news}</link><description>News and updates from Rayan FM 90.2</description><atom:link href="${news}rss.xml" rel="self" type="application/rss+xml"/>${posts.map(post => `<item><title>${escape(post.title)}</title><link>${escape(address(post))}</link><guid isPermaLink="true">${escape(address(post))}</guid><description>${escape(post.summary)}</description>${iso(post.publishedAt) ? `<pubDate>${new Date(post.publishedAt).toUTCString()}</pubDate>` : ''}</item>`).join('')}</channel></rss>`);
      }
      headers.set('Content-Type', 'application/xml; charset=utf-8');
      if (!sitemapPage) return respond(`<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Array.from({ length: Math.max(1, Math.ceil(total / 100)) }, (_, index) => `<sitemap><loc>${news}sitemap-${index + 1}.xml</loc></sitemap>`).join('')}</sitemapindex>`);
      return respond(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${news}</loc></url>${posts.map(post => `<url><loc>${escape(address(post))}</loc>${iso(post.updatedAt) ? `<lastmod>${iso(post.updatedAt)}</lastmod>` : ''}</url>`).join('')}</urlset>`);
    }
    const match = /^\/news\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(url.pathname);
    if (!match || match[1].length > 100) throw new CmsError('publication_not_found', 404);
    const post = await center.publicGet(env, match[1]);
    if (!url.pathname.endsWith('/')) return redirect(`/news/${match[1]}/`);
    return respond(article(post, nonce));
  } catch (error) {
    const missing = error instanceof CmsError && error.status === 404;
    headers.set('X-Robots-Tag', 'noindex, nofollow');
    headers.set('Cache-Control', 'no-store');
    const title = missing ? 'Article not found' : 'News temporarily unavailable';
    if (!missing) headers.set('Retry-After', '60');
    return respond(layout({ title: `${title} | Rayan FM`, description: title, canonical: news, nonce,
      content: `<main><h1>${title}</h1><p>${missing ? 'This article is not available.' : 'Please try again shortly.'}</p><p><a href="${news}">Back to news</a></p></main>` }), missing ? 404 : 503);
  }
}

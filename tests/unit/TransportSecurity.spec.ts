import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { JSDOM } from 'jsdom';

const html = readFileSync('index.html', 'utf8');
const bootstrap = html.match(/<script data-transport-security>([\s\S]*?)<\/script>/)?.[1];
if (!bootstrap) throw new Error('The transport security bootstrap must be present.');
const documents: JSDOM[] = [];

function boot(address: string, savedRedirect?: string) {
  let current = new URL(address);
  const dom = new JSDOM(html, { url: address });
  documents.push(dom);
  const document = dom.window.document;
  const image = document.createElement('img');
  image.id = 'transport-probe-image';
  image.src = `http://${current.host}/assets/probe.png`;
  const script = document.createElement('script');
  script.id = 'transport-probe-script';
  script.src = `http://${current.host}/assets/probe.js`;
  const stylesheet = document.createElement('link');
  stylesheet.id = 'transport-probe-style';
  stylesheet.rel = 'stylesheet';
  stylesheet.href = `http://${current.host}/assets/probe.css`;
  document.body.append(image, script, stylesheet);

  const location = {
    get protocol() { return current.protocol; },
    get hostname() { return current.hostname; },
    get href() { return current.href; },
    get pathname() { return current.pathname; },
    get search() { return current.search; },
    get hash() { return current.hash; },
    replace: vi.fn(),
  };
  const history = {
    replaceState: vi.fn((_state: unknown, _unused: string, target: string) => {
      current = new URL(target, current);
      dom.reconfigure({ url: current.href });
    }),
  };
  const sessionStorage = dom.window.sessionStorage;
  if (savedRedirect) sessionStorage.setItem('spa-redirect', savedRedirect);
  runInNewContext(bootstrap!, { location, window: { location }, document, history, sessionStorage });
  document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
  const upgradePolicies = () => Array.from(document.querySelectorAll('meta[http-equiv]'))
    .filter(meta => meta.getAttribute('http-equiv')?.toLowerCase() === 'content-security-policy'
      && meta.getAttribute('content')?.includes('upgrade-insecure-requests'));
  return { location, history, sessionStorage, image, script, stylesheet, upgradePolicies };
}

afterEach(() => documents.splice(0).forEach(dom => dom.window.close()));

describe('production HTTPS and local preview transport', () => {
  it.each([
    'http://192.168.12.138:4173/',
    'http://192.168.12.138:4174/',
    'http://192.168.255.255:3000/live/',
    'http://10.0.0.1:4173/',
    'http://10.255.255.255:4174/',
    'http://172.16.0.1:4173/',
    'http://172.31.255.255:4174/',
    'http://169.254.12.34:4173/',
    'http://localhost:4173/',
    'http://dev.localhost:4174/',
    'http://127.0.0.1:4173/',
    'http://127.4.5.6:3000/',
    'http://[::1]:4173/',
  ])('keeps local preview navigation and assets on HTTP at %s', address => {
    const result = boot(address);
    const origin = new URL(address).origin;
    expect(result.location.replace).not.toHaveBeenCalled();
    expect(result.upgradePolicies()).toHaveLength(0);
    expect(result.image.src).toBe(`${origin}/assets/probe.png`);
    expect(result.script.src).toBe(`${origin}/assets/probe.js`);
    expect(result.stylesheet.href).toBe(`${origin}/assets/probe.css`);
  });

  it('retains public HTTPS redirection with port, path, query and fragment', () => {
    const result = boot('http://rayanfm.net:8080/en/live/?play=1#player');
    expect(result.location.replace).toHaveBeenCalledOnce();
    expect(result.location.replace).toHaveBeenCalledWith('https://rayanfm.net:8080/en/live/?play=1#player');
    expect(result.upgradePolicies()).toHaveLength(1);
    expect(result.image.src).toBe('https://rayanfm.net:8080/assets/probe.png');
    expect(result.script.src).toBe('https://rayanfm.net:8080/assets/probe.js');
    expect(result.stylesheet.href).toBe('https://rayanfm.net:8080/assets/probe.css');
  });

  it('keeps the production upgrade policy and resource protection on HTTPS without redirecting', () => {
    const result = boot('https://www.rayanfm.net/en/live/');
    expect(result.location.replace).not.toHaveBeenCalled();
    expect(result.upgradePolicies()).toHaveLength(1);
    expect(result.image.src).toBe('https://www.rayanfm.net/assets/probe.png');
    expect(result.script.src).toBe('https://www.rayanfm.net/assets/probe.js');
    expect(result.stylesheet.href).toBe('https://www.rayanfm.net/assets/probe.css');
  });

  it.each([
    'http://192.168.12.138.evil.example:4174/',
    'http://10.0.0.1.evil.example:4174/',
    'http://localhost.example:4174/',
    'http://172.15.0.1:4174/',
    'http://172.32.0.1:4174/',
    'http://169.253.12.34:4174/',
    'http://192.169.12.138:4174/',
    'http://198.51.100.7:4174/',
    'http://preview.example:4174/',
  ])('does not exempt public or deceptive hostnames from HTTPS: %s', address => {
    const result = boot(address);
    expect(result.location.replace).toHaveBeenCalledOnce();
    expect(result.location.replace).toHaveBeenCalledWith(address.replace(/^http:/, 'https:'));
    expect(result.upgradePolicies()).toHaveLength(1);
    expect(result.image.src.startsWith('https:')).toBe(true);
  });

  it('still restores a saved SPA redirect on the local preview', () => {
    const path = '/en/live/?play=1#player';
    const result = boot('http://192.168.12.138:4174/', path);
    expect(result.location.replace).not.toHaveBeenCalled();
    expect(result.history.replaceState).toHaveBeenCalledOnce();
    expect(result.history.replaceState).toHaveBeenCalledWith(null, '', path);
    expect(result.location.href).toBe(`http://192.168.12.138:4174${path}`);
    expect(result.sessionStorage.getItem('spa-redirect')).toBeNull();
  });

  it('still restores GitHub Pages query-style SPA routes on the local preview', () => {
    const result = boot('http://192.168.12.138:4174/?/en/live/?play=1#player');
    expect(result.location.replace).not.toHaveBeenCalled();
    expect(result.location.href).toBe('http://192.168.12.138:4174/en/live/?play=1#player');
    expect(result.upgradePolicies()).toHaveLength(0);
  });

  it('consumes obsolete saved redirects without replacing a non-root route', () => {
    const address = 'http://192.168.12.138:4174/en/live/';
    const result = boot(address, '/careers/');
    expect(result.history.replaceState).not.toHaveBeenCalled();
    expect(result.location.href).toBe(address);
    expect(result.sessionStorage.getItem('spa-redirect')).toBeNull();
  });
});

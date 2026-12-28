/** Local preview servers can proxy public API reads, including from LAN devices. */
export function isLocalPublicApiPage(location: Pick<Location, 'protocol' | 'hostname'> | undefined = typeof window === 'undefined' ? undefined : window.location): boolean {
  if (!location || !['http:', 'https:'].includes(location.protocol)) return false;
  const host = location.hostname;
  if (host === 'localhost' || host === '[::1]') return true;
  const octets = host.split('.');
  if (octets.length !== 4 || octets.some(part => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return false;
  const [a, b] = octets.map(Number);
  return a === 127 || a === 10 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168;
}

export const STAFF_CMS_ORIGIN = 'https://admin.rayanfm.net';

/** Vite preview marks its HTML only when its public-read adapter is available. */
export function isPublicApiPreview(): boolean {
  return typeof document !== 'undefined'
    && document.querySelector('meta[name="rayan-preview-api"][content="same-origin"]') !== null;
}

/** Only the public CMS origin belongs in frontend configuration. */
export function resolveStaffApiOrigin(baseUrl: string | undefined, development = false): string | null {
  const configured = baseUrl?.trim();
  if (!configured) return development || isPublicApiPreview() ? '' : STAFF_CMS_ORIGIN;
  if (!/^https?:\/\/[^/]+\/?$/i.test(configured) || /[\s\\@?#]/.test(configured)
    || [...configured].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) return null;
  try {
    const url = new URL(configured);
    const loopback = url.hostname === 'localhost' || url.hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(url.hostname);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash
      || (url.protocol !== 'https:' && !(development && url.protocol === 'http:' && loopback))) return null;
    return url.origin === STAFF_CMS_ORIGIN && isPublicApiPreview() ? '' : url.origin;
  } catch { return null; }
}


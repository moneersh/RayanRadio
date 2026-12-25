export const STAFF_CMS_ORIGIN = 'https://admin.rayanfm.net';

/** Only the public CMS origin belongs in frontend configuration. */
export function resolveStaffApiOrigin(baseUrl: string | undefined, development = false): string | null {
  const configured = baseUrl?.trim();
  if (!configured) return development ? '' : STAFF_CMS_ORIGIN;
  if (!/^https?:\/\/[^/]+\/?$/i.test(configured) || /[\s\\@?#]/.test(configured)
    || [...configured].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) return null;
  try {
    const url = new URL(configured);
    const loopback = url.hostname === 'localhost' || url.hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(url.hostname);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash
      || (url.protocol !== 'https:' && !(development && url.protocol === 'http:' && loopback))) return null;
    return url.origin;
  } catch { return null; }
}


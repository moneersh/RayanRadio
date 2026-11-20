interface ContactApiEndpoints {
  contact: string;
  challenge: string;
}

/** The optional public setting is an origin, with an optional trailing slash. */
export function resolveContactApi(baseUrl: string | undefined, development = false): ContactApiEndpoints | null {
  const configured = baseUrl?.trim();
  if (!configured) return { contact: "/api/contact", challenge: "/api/contact/challenge" };
  // eslint-disable-next-line no-control-regex -- Control characters cannot appear in an API origin.
  if (!/^https?:\/\/[^/]+\/?$/i.test(configured) || /[\s\\@?#\u0000-\u001f\u007f]/.test(configured)) return null;
  try {
    const url = new URL(configured);
    const loopback = url.hostname === "localhost" || url.hostname === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(url.hostname);
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash
      || (url.protocol !== "https:" && !(development && url.protocol === "http:" && loopback))) return null;
    return { contact: `${url.origin}/api/contact`, challenge: `${url.origin}/api/contact/challenge` };
  } catch {
    return null;
  }
}

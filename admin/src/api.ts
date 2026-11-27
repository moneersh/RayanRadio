export class ApiError extends Error {
  constructor(public status: number, public code: string, public retryAfterSeconds?: number) {
    super(code);
  }
}

type SessionListener = (error: ApiError) => void;
const sessionListeners = new Set<SessionListener>();

/** The shell clears every protected view when Cloudflare Access rejects a session. */
export function onSessionInvalidated(listener: SessionListener): () => void {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
}

function fail(error: ApiError): never {
  if ((error.status === 401 || error.status === 403)
    && ['sign_in_required', 'access_denied', 'unauthorized', 'unexpected_response'].includes(error.code)) {
    for (const listener of sessionListeners) {
      try { listener(error); } catch { /* A view must not prevent the request from failing. */ }
    }
  }
  throw error;
}

function retryAfter(response: Response): number | undefined {
  const header = response.headers.get('Retry-After')?.trim();
  if (!header) return;
  const seconds = /^\d{1,4}$/.test(header) ? Number(header) : Math.ceil((Date.parse(header) - Date.now()) / 1000);
  return Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 3600 ? seconds : undefined;
}

/** Access cookies stay in the browser; credentials never enter browser storage. */
export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { ...options, credentials: 'same-origin', redirect: 'manual' });
  } catch {
    throw new ApiError(0, 'connection_failed');
  }
  if (response.type === 'opaqueredirect' || response.status === 0) fail(new ApiError(401, 'sign_in_required'));
  const type = response.headers.get('content-type') || '';
  if (!type.includes('application/json')) {
    fail(new ApiError(response.status === 403 ? 403 : response.ok || response.status === 401 ? 401 : response.status, 'unexpected_response', retryAfter(response)));
  }
  let data: unknown;
  try { data = await response.json(); }
  catch { fail(new ApiError(response.status, 'unexpected_response')); }
  if (!response.ok) {
    const code = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string' ? data.error : 'request_failed';
    fail(new ApiError(response.status, code, retryAfter(response)));
  }
  return data as T;
}

export function errorMessage(error: unknown, action = 'save'): string {
  if (!(error instanceof ApiError)) return 'Something went wrong. Your changes are still here; please try again.';
  if (error.code === 'cms_auth_not_configured') return 'Google administrator sign-in is awaiting Cloudflare Access setup. Editing stays locked until setup is complete.';
  if (error.status === 401) return 'Your sign-in has expired. Sign in with the approved Google account to continue.';
  if (error.status === 403) return 'This action is not allowed for your current session. Sign in again with the approved Google account.';
  if (error.status === 409) return 'This profile was updated in another session. Load the latest saved profile before making more changes.';
  if (error.code === 'staff_not_found') return 'This profile is no longer available. Load the latest saved directory to continue.';
  if (error.status === 429) return 'Too many requests. Wait a moment before trying again.';
  if (error.status === 413) return 'The photo is too large after optimization. Please choose a smaller image.';
  if (error.status === 415) return 'Choose a valid JPG, PNG, or WebP photo.';
  if (error.code.includes('translat')) return 'English translation is unavailable. The profile has not been saved; please try again.';
  if ((error.status === 400 || error.status === 422) && action !== 'delete') return 'Check the profile fields and photo, then try again.';
  if (error.status === 0) return 'The CMS could not be reached. Check your connection and try again.';
  if (action === 'delete') return 'The deletion could not be confirmed. Reload the saved profile to check its current status before trying again.';
  return action === 'upload' ? 'The photo could not be uploaded. Please try again.' : action === 'load' ? 'The staff directory could not be loaded. Please try again.' : 'The profile could not be saved. Your changes are still here; please try again.';
}

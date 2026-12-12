import { ApiError, request } from '../api';
import type { AdminSession } from '../types';

export const HR_ROOT = '/api/admin/hr';
export const hrRead = <T>(path: string, signal?: AbortSignal) => request<T>(HR_ROOT + path, { signal });
export const hrWrite = <T>(path: string, method: string, data: unknown, session: AdminSession) => request<T>(HR_ROOT + path, {
  method, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken }, body: JSON.stringify(data),
});
export function hrError(error: unknown): string {
  if (!(error instanceof ApiError)) return 'The request could not be completed. Your changes are still here.';
  if (error.status === 401) return 'Your sign-in has expired. Sign in again to continue.';
  if (error.status === 403) return 'You do not have permission to perform this recruitment action.';
  if (error.code === 'hr_resume_scan_changed') return 'The scan status changed. Reload the application before downloading; clean files use Download resume and infected files remain blocked.';
  if (error.code === 'hr_delivery_retry_unsafe') return 'This delivery cannot be safely retried. Refresh its status and check Gmail or Google Contacts before any further action.';
  if (error.status === 409) return 'This record changed in another session. Reload the saved record before editing again.';
  if (error.status === 404) return 'This recruitment record is no longer available.';
  if (error.status === 429) return 'Too many requests. Wait a moment before trying again.';
  if (error.code === 'hr_resume_infected') return 'This document was flagged as infected and cannot be downloaded.';
  if (error.code === 'hr_unscanned_acknowledgement_required') return 'Confirm the unscanned-document warning before downloading.';
  if (error.code.includes('scan') || error.code.includes('quarantin')) return 'This document is quarantined until a private malware scan confirms that it is clean.';
  if (error.code.includes('deadline')) return 'The application deadline must be a valid future date before publication.';
  if (error.status === 400 || error.status === 422) return 'Check the required fields and recruitment stage, then try again.';
  if (error.status === 0) return 'The CMS could not be reached. Check your connection and try again.';
  return 'Recruitment data is temporarily unavailable. Please try again.';
}

/** Binary downloads use the same Access session and never create a public file URL. */
async function download(path: string, filename: string, type: 'csv' | 'document', options: RequestInit = {}) {
  let response: Response;
  try { response = await fetch(HR_ROOT + path, { ...options, credentials: 'same-origin', redirect: 'manual', signal: AbortSignal.timeout(20000) }); }
  catch { throw new ApiError(0, 'connection_failed'); }
  if (response.type === 'opaqueredirect' || response.status === 0) throw new ApiError(401, 'sign_in_required');
  const contentType = response.headers.get('Content-Type') || '';
  if (!response.ok || /(?:text\/html|application\/json)/i.test(contentType)) {
    let code = 'download_unavailable';
    if (/application\/json/i.test(contentType)) {
      const data = await response.json().catch(() => null);
      if (typeof data?.error === 'string') code = data.error;
    }
    throw new ApiError(response.status, code);
  }
  if (type === 'csv' && !/^text\/csv\b/i.test(contentType)) throw new ApiError(502, 'download_unavailable');
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = Array.from(filename, char => char === '/' || char === '\\' || char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 ? '_' : char).join('').slice(0, 180) || 'download';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const hrDownload = (path: string, filename: string, type: 'csv' | 'document') => download(path, filename, type);
export const hrDownloadUnscanned = (id: string, filename: string, session: AdminSession) => download(
  `/files/${encodeURIComponent(id)}/download-unscanned`, `unscanned-${filename}`, 'document', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken },
    body: JSON.stringify({ acknowledge_unscanned: true }),
  },
);

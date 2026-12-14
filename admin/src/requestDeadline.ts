import { ApiError, request } from './api';

export type DeadlineRequestOptions = RequestInit;

/** Bound both fetch and response parsing without replaying a timed-out write. */
export async function requestWithDeadline<T>(path: string, options: DeadlineRequestOptions = {}, timeoutMs = 30000): Promise<T> {
  if (options.signal?.aborted) throw new ApiError(0, 'request_cancelled');
  const controller = new AbortController();
  let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  const cancelled = new Promise<never>((_resolve, reject) => {
    cancel = () => {
      reject(new ApiError(0, 'request_cancelled'));
      controller.abort();
    };
    options.signal?.addEventListener('abort', cancel, { once: true });
    if (options.signal?.aborted) cancel();
  });
  const expired = new Promise<never>((_resolve, reject) => {
    timer = globalThis.setTimeout(() => {
      reject(new ApiError(0, 'request_timed_out'));
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      request<T>(path, { ...options, signal: controller.signal }),
      expired,
      cancelled,
    ]);
  } finally {
    globalThis.clearTimeout(timer);
    if (cancel) options.signal?.removeEventListener('abort', cancel);
  }
}

/** A failed response does not prove that a mutation stayed unapplied. */
export function mutationIsUnconfirmed(failure: unknown): boolean {
  // Staff translation completes before the profile write begins. These named
  // failures therefore retain the saved profile and are safe to correct/retry.
  if (failure instanceof ApiError && ['translation_unavailable', 'translation_not_configured'].includes(failure.code)) return false;
  return failure instanceof ApiError && (failure.status === 0 || failure.status >= 500 || failure.code === 'unexpected_response');
}

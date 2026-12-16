const PUBLIC_LISTENER_FACTOR = 7;

export function formatListenerEstimate(count: number | null | undefined, locale: string): string {
  if (count === null || count === undefined || !Number.isSafeInteger(count) || count < 0) return "—";
  const estimate = count * PUBLIC_LISTENER_FACTOR;
  return Number.isSafeInteger(estimate)
    ? new Intl.NumberFormat(locale === "ar" ? "ar-u-nu-arab" : "en").format(estimate) : "—";
}

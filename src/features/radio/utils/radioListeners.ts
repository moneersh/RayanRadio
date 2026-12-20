export function formatListenerEstimate(count: number | null | undefined, locale: string): string {
  if (count === null || count === undefined || !Number.isSafeInteger(count) || count < 0) return "—";
  return new Intl.NumberFormat(locale === "ar" ? "ar-u-nu-arab" : "en").format(count);
}

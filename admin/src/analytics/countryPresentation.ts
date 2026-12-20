/** Display aliases leave the provider's country codes and measurements intact. */
export function countryDisplayName(value: string, code?: string): string {
  const name = value.trim().normalize('NFKC').toLowerCase();
  if (code?.trim().toUpperCase() === 'IL' || ['il', 'israel', 'isreal', 'إسرائيل', 'اسرائيل'].includes(name)) {
    return 'Golan Heights';
  }
  return value;
}

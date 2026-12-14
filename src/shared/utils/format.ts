/**
 * Formats an integer amount in paise (100 paise = ₹1) into Indian Rupee currency format.
 */
export function formatInrFromPaise(paise: number, locale = 'en-IN'): string {
  if (!Number.isInteger(paise)) {
    throw new RangeError('Monetary amounts must be integer paise');
  }
  const rupees = paise / 100;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: paise % 100 === 0 ? 0 : 2,
  }).format(rupees);
}

export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

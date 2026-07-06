/**
 * Price parsing utilities.
 *
 * Booking sites render prices in many locale formats:
 *   "$1,234.56"   (US)        -> 1234.56
 *   "1.234,56 €"  (EU)        -> 1234.56
 *   "₩150,000"    (KR)        -> 150000
 *   "1 234,50"    (FR)        -> 1234.50
 *   "USD 99"                  -> 99
 *
 * The goal is to turn a messy price string into a single numeric value,
 * or `null` when no number can be found. This is intentionally conservative:
 * it extracts the first number-like token and normalizes its separators.
 */

// Space characters used as thousands separators (regular, non-breaking, narrow no-break).
const THOUSAND_SPACES = /[   ]/g;

/**
 * Parse a raw price string into a numeric value.
 * @returns the numeric price, or `null` if none could be extracted.
 */
export function parsePrice(input: string | null | undefined): number | null {
  if (input == null) return null;

  // Join space-separated thousand groups first: "1 234 567" -> "1234567".
  // Only spaces that sit directly before a group of exactly 3 digits count.
  const preNormalized = String(input).replace(
    /(\d)[   ](?=\d{3}(?:\D|$))/g,
    '$1',
  );

  // Extract the first number-like token (digits with , . separators).
  const match = preNormalized.match(/\d[\d.,]*\d|\d/);
  if (!match) return null;

  let token = match[0].replace(THOUSAND_SPACES, '');

  const hasComma = token.includes(',');
  const hasDot = token.includes('.');

  if (hasComma && hasDot) {
    // Whichever separator appears last is the decimal separator.
    if (token.lastIndexOf(',') > token.lastIndexOf('.')) {
      token = token.replace(/\./g, '').replace(',', '.');
    } else {
      token = token.replace(/,/g, '');
    }
  } else if (hasComma) {
    token = normalizeSingleSeparator(token, ',');
  } else if (hasDot) {
    token = normalizeSingleSeparator(token, '.');
  }

  const value = Number(token);
  return Number.isFinite(value) ? value : null;
}

/**
 * Decide whether a lone separator is a decimal point or a thousands grouping.
 * "1234,56" -> decimal (2 trailing digits) ; "1,234" / "1.234" -> thousands.
 */
function normalizeSingleSeparator(token: string, sep: ',' | '.'): string {
  const parts = token.split(sep);
  const last = parts[parts.length - 1] ?? '';
  // A single separator followed by something other than 3 digits => decimal.
  if (parts.length === 2 && last.length !== 3) {
    return `${parts[0]}.${last}`;
  }
  // Otherwise treat every separator as a thousands grouping and drop them.
  return parts.join('');
}

/**
 * Format a numeric price back into a human-readable string with currency.
 */
export function formatPrice(value: number | null, currency = ''): string {
  if (value == null) return 'N/A';
  const formatted = value.toLocaleString('en-US', {
    maximumFractionDigits: 2,
  });
  return currency ? `${currency} ${formatted}` : formatted;
}

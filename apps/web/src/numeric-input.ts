export const MAX_SAFE_QUANTITY = 1_000_000_000;

export interface IntegerSanitizeResult {
  value: string;
  accepted: boolean;
  reason: 'ok' | 'max' | 'min-zero';
}

/**
 * Strictly accepts non-negative ASCII digits (0-9).
 * Strips letters, signs (-/+), decimals, spaces, and symbols silently so
 * typing mistakes never leave invalid characters or trigger false errors.
 */
export function sanitizeNonNegativeInteger(
  raw: string,
  {
    min = 0,
    max = MAX_SAFE_QUANTITY,
    excludeZero = false,
  }: { min?: number; max?: number; excludeZero?: boolean } = {},
): IntegerSanitizeResult {
  const digitsOnly = raw.replace(/\D+/g, '');
  if (digitsOnly === '') return { value: '', accepted: true, reason: 'ok' };

  const normalized = digitsOnly.replace(/^0+(?=\d)/, '');
  const numeric = Number(normalized);

  if (normalized === '0' && (min >= 1 || excludeZero)) {
    return { value: '', accepted: false, reason: 'min-zero' };
  }
  if (!Number.isSafeInteger(numeric) || numeric > max) {
    return { value: normalized, accepted: false, reason: 'max' };
  }
  return { value: normalized, accepted: true, reason: 'ok' };
}

/**
 * Strictly accepts geographic decimal coordinates (e.g. -5.1945, -80.6328):
 * optional leading '-', digits 0-9, and at most one decimal dot (converting ',' to '.').
 * Blocks 'e', 'E', '+', letters, spaces, and extra symbols.
 */
export function sanitizeCoordinate(raw: string): string {
  const withDot = raw.replace(/,/g, '.');
  let out = '';
  let hasDot = false;
  for (let i = 0; i < withDot.length; i++) {
    const ch = withDot[i];
    if (ch === '-' && out.length === 0) {
      out += '-';
    } else if (ch >= '0' && ch <= '9') {
      out += ch;
    } else if (ch === '.' && !hasDot) {
      hasDot = true;
      out += out === '' || out === '-' ? '0.' : '.';
    }
  }
  return out;
}

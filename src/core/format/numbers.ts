// How numbers are written in a figure. Journals differ on the decimal mark, on
// P versus p and on how an interval is joined, so all of that is in one place.

export type DecimalMark = '.' | ',' | '·';
export type IntervalSeparator = 'dash' | 'to' | 'comma';

export interface NumberFormat {
  decimalMark: DecimalMark;
  /** "0.032" (true) or ".032" for P values and other numbers below 1. */
  leadingZeroP: boolean;
  /** Written before a P value; may use markup, e.g. "*P*". */
  pSymbol: string;
  interval: IntervalSeparator;
}

export const DEFAULT_NUMBER_FORMAT: NumberFormat = {
  decimalMark: '.',
  leadingZeroP: true,
  pSymbol: '*P*',
  interval: 'dash'
};

export const MINUS = '−';
const EN_DASH = '–';

const localise = (digits: string, format: NumberFormat): string => {
  const signed = digits.startsWith('-') ? MINUS + digits.slice(1) : digits;
  return format.decimalMark === '.' ? signed : signed.replace('.', format.decimalMark);
};

/** Fixed decimals, a true minus sign, and never "−0.00". */
export function formatFixed(value: number, decimals: number, format: NumberFormat = DEFAULT_NUMBER_FORMAT): string {
  if (Number.isNaN(value)) return '';
  if (!Number.isFinite(value)) return value > 0 ? '∞' : `${MINUS}∞`;
  const places = Math.max(0, Math.min(12, decimals));
  let digits = value.toFixed(places);
  if (/^-0(\.0*)?$/.test(digits)) digits = digits.slice(1);
  return localise(digits, format);
}

/** The shortest exact form, for tick labels and counts: 0.95, 10, 1500. */
export function formatPlain(value: number, format: NumberFormat = DEFAULT_NUMBER_FORMAT): string {
  if (!Number.isFinite(value)) return formatFixed(value, 0, format);
  const clean = Number(value.toPrecision(10));
  const magnitude = Math.abs(clean);
  if (magnitude !== 0 && (magnitude < 1e-6 || magnitude >= 1e9)) {
    const [mantissa, exponent] = clean.toExponential().split('e');
    const power = `10^${localise(String(Number(exponent)), format)}^`;
    return Number(mantissa) === 1 ? power : `${localise(mantissa!, format)}×${power}`;
  }
  return localise(String(clean), format);
}

/** Rounded to significant digits, without trailing zeros beyond them. */
export const formatSignificant = (
  value: number, digits: number, format: NumberFormat = DEFAULT_NUMBER_FORMAT
): string => {
  if (!Number.isFinite(value) || value === 0) return formatFixed(value, 0, format);
  const decimals = Math.max(0, digits - 1 - Math.floor(Math.log10(Math.abs(value))));
  return formatFixed(Number(value.toPrecision(digits)), Math.min(decimals, 12), format);
};

export interface IntervalOptions {
  decimals: number;
  /** Text around the interval; '' leaves the brackets out. */
  brackets?: 'round' | 'square' | 'none';
}

export function formatInterval(
  low: number, high: number, { decimals, brackets = 'round' }: IntervalOptions,
  format: NumberFormat = DEFAULT_NUMBER_FORMAT
): string {
  const a = formatFixed(low, decimals, format);
  const b = formatFixed(high, decimals, format);
  // A dash between negative numbers reads as another minus sign.
  const style = format.interval === 'dash' && (low < 0 || high < 0) ? 'to' : format.interval;
  const joined = style === 'dash' ? `${a}${EN_DASH}${b}`
    : style === 'to' ? `${a} to ${b}`
      : `${a}${format.decimalMark === ',' ? ';' : ','} ${b}`;
  return brackets === 'round' ? `(${joined})` : brackets === 'square' ? `[${joined}]` : joined;
}

export const formatEstimate = (
  value: number, low: number, high: number, options: IntervalOptions, format: NumberFormat = DEFAULT_NUMBER_FORMAT
): string => `${formatFixed(value, options.decimals, format)} ${formatInterval(low, high, options, format)}`;

/**
 * The value part of a P value: "0.032", "<0.001", ">0.99". Two decimals from
 * 0.1 up (three between 0.045 and 0.055, where rounding would hide which side
 * of 0.05 it is on), three below.
 */
export function formatPValue(p: number, format: NumberFormat = DEFAULT_NUMBER_FORMAT): string {
  if (Number.isNaN(p)) return '';
  let out: string;
  if (p < 0.001) out = '<0.001';
  else if (p > 0.99) out = '>0.99';
  else out = p.toFixed(p < 0.0995 ? 3 : 2);
  if (!format.leadingZeroP) out = out.replace('0.', '.');
  return format.decimalMark === '.' ? out : out.replace('.', format.decimalMark);
}

/** "*P* = 0.032" or "*P* < 0.001". */
export function formatPLabel(p: number, format: NumberFormat = DEFAULT_NUMBER_FORMAT, symbol = format.pSymbol): string {
  const value = formatPValue(p, format);
  if (!value) return '';
  return /^[<>]/.test(value) ? `${symbol} ${value[0]} ${value.slice(1)}` : `${symbol} = ${value}`;
}

export const formatPercent = (fraction: number, decimals = 0, format: NumberFormat = DEFAULT_NUMBER_FORMAT): string =>
  `${formatFixed(fraction * 100, decimals, format)}%`;

export const formatCount = (value: number): string => {
  const digits = String(Math.round(value));
  // Thin spaces from five digits up, which no decimal convention contradicts.
  return digits.replace('-', '').length < 5 ? digits.replace('-', MINUS) : digits.replace('-', MINUS).replace(/\B(?=(\d{3})+$)/g, '\u2009');
};

/** Decimals that show `step` exactly, e.g. 0.25 -> 2. */
export function decimalsFor(step: number): number {
  for (let decimals = 0; decimals < 10; decimals += 1) {
    const scaled = step * 10 ** decimals;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-6 * Math.max(1, Math.abs(scaled))) return decimals;
  }
  return 10;
}

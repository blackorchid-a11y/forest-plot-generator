import { formatFixed, formatInterval, type NumberFormat } from '@core/format/numbers';
import { normalQuantile } from '@core/stats/distributions';
import type { AgreementResult } from './compute';
import type { AgreementSpec } from './spec';

// The words and numbers shared by the figure and its results.

/** "A − B", or "A / B" for a ratio, in the order chosen. */
export function subtraction(result: Pick<AgreementResult, 'a' | 'b'>, spec: AgreementSpec): string {
  const [first, second] = spec.order === 'aMinusB' ? [result.a, result.b] : [result.b, result.a];
  return spec.difference === 'ratio' ? `${first} / ${second}` : `${first} − ${second}`;
}

const LONGEST_KEPT = 22;

/** `together` keeps short names, and the unit with its name, on one line. */
export function axisTitles(names: Pick<AgreementResult, 'a' | 'b' | 'unit'>, spec: AgreementSpec, together = false): { x: string; y: string } {
  const keep = (name: string) => (together && name.length <= LONGEST_KEPT ? name.replaceAll(' ', '\u00A0') : name);
  const result = { a: keep(names.a), b: keep(names.b) };
  const unit = names.unit ? `${together ? '\u00A0' : ' '}(${names.unit})` : '';
  const base = spec.against === 'mean' ? 'mean' : spec.against === 'a' ? result.a : result.b;
  return {
    x: `${spec.against === 'mean' ? `${spec.difference === 'ratio' ? 'Geometric mean' : 'Mean'} of ${result.a} and ${result.b}` : base}${unit}`,
    y: spec.difference === 'ratio' ? `Ratio, ${subtraction(result, spec)}`
      : `Difference, ${subtraction(result, spec)}${spec.difference === 'percent' ? ` (% of ${base})` : unit}`
  };
}

/** A difference as written in the figure, with a % sign where it needs one. */
export const differenceText = (value: number, result: Pick<AgreementResult, 'decimals'>, spec: AgreementSpec, format: NumberFormat): string =>
  `${formatFixed(value, result.decimals, format)}${spec.difference === 'percent' ? '%' : ''}`;

/** An acceptable difference as it was typed: 10, not 10.0. */
export function acceptText(value: number, result: Pick<AgreementResult, 'decimals'>, spec: AgreementSpec, format: NumberFormat): string {
  const typed = /\.(\d+)$/.exec(String(value))?.[1]?.length ?? 0;
  return differenceText(value, { decimals: Math.min(result.decimals, typed) }, spec, format);
}

export const intervalText = (low: number, high: number, result: Pick<AgreementResult, 'decimals'>, format: NumberFormat): string =>
  (Number.isNaN(low) ? '' : formatInterval(low, high, { decimals: result.decimals }, format));

/** 1.96 for limits that hold 95% of the differences. */
export const multiple = (spec: AgreementSpec, format: NumberFormat): string => formatFixed(normalQuantile((1 + spec.coverage) / 2), 2, format);

const centile = (share: number, format: NumberFormat): string => {
  const value = Number((share * 100).toFixed(2));
  const last = String(value).at(-1);
  const ending = value % 1 === 0 && Math.floor(value / 10) !== 1 ? (last === '1' ? 'st' : last === '2' ? 'nd' : last === '3' ? 'rd' : 'th') : 'th';
  return `${formatFixed(value, value % 1 ? (value * 10) % 1 ? 2 : 1 : 0, format)}${ending} centile`;
};

export interface LineNames {
  upper: string;
  bias: string;
  lower: string;
}

export function lineNames(result: Pick<AgreementResult, 'method'>, spec: AgreementSpec, format: NumberFormat): LineNames {
  if (result.method === 'percentile') {
    const tail = (1 - spec.coverage) / 2;
    return spec.labels === 'sd' ? { upper: centile(1 - tail, format), bias: 'Median', lower: centile(tail, format) } : { upper: 'Upper limit', bias: 'Median', lower: 'Lower limit' };
  }
  if (spec.labels !== 'sd') return { upper: 'Upper limit', bias: 'Mean', lower: 'Lower limit' };
  const z = multiple(spec, format);
  return { upper: `+${z} SD`, bias: 'Mean', lower: `−${z} SD` };
}

/** "0.10*x* − 2.8", the equation of a sloping line. */
export function equation(intercept: number, slope: number, decimals: number, format: NumberFormat): string {
  const places = slope === 0 ? 2 : Math.min(6, Math.max(2, 1 - Math.floor(Math.log10(Math.abs(slope)))));
  const constant = formatFixed(Math.abs(intercept), decimals, format);
  return `${formatFixed(slope, places, format)}\u2009*x* ${intercept < 0 ? '−' : '+'} ${constant}`;
}

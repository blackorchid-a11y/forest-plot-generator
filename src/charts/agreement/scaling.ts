import { mean } from '@core/stats/summary';
import type { AgreementSpec } from './spec';

// Differences can be read as they are, as a percentage, or as a ratio. Ratios
// are analysed as differences of logarithms and turned back for the figure.

export interface Scaling {
  /** Difference as analysed. */
  difference: (a: number, b: number) => number;
  /** From the scale of the analysis to that of the figure. */
  show: (value: number) => number;
  /** Place on the x axis. */
  x: (a: number, b: number) => number;
  /** The size of the measurement as the regression sees it, and back. */
  position: (a: number, b: number) => number;
  unposition: (value: number) => number;
  /** One method's own values as analysed, and the mean of repeated ones. */
  analysed: (values: readonly number[]) => number[];
  average: (values: readonly number[]) => number;
  /** −1 for B − A. */
  sign: 1 | -1;
  /** Why this pair cannot be used, if it cannot. */
  problem: (a: number | null, b: number | null) => string | null;
  decimals: (sd: number, typed: number) => number;
}

/** Decimals that leave a number of this size three significant digits. */
const digitsFor = (size: number): number => (size > 0 && Number.isFinite(size) ? Math.max(0, 2 - Math.floor(Math.log10(size))) : 0);

export function analysisScale({ difference, against, order }: AgreementSpec): Scaling {
  const sign = order === 'aMinusB' ? 1 : -1;
  const ratio = difference === 'ratio';
  const x = (a: number, b: number): number => (against === 'a' ? a : against === 'b' ? b : ratio ? Math.sqrt(a * b) : (a + b) / 2);
  const same = (v: number) => v;
  return {
    sign, x,
    difference: (a, b) => (ratio ? sign * Math.log(a / b) : difference === 'percent' ? (sign * 100 * (a - b)) / x(a, b) : sign * (a - b)),
    show: ratio ? Math.exp : same,
    position: (a, b) => (ratio ? Math.log(x(a, b)) : x(a, b)),
    unposition: ratio ? Math.exp : same,
    analysed: (values) => (ratio ? values.map(Math.log) : [...values]),
    average: (values) => (ratio ? Math.exp(mean(values.map(Math.log))) : mean(values)),
    problem: (a, b) => {
      if (ratio && ((a !== null && a <= 0) || (b !== null && b <= 0))) return 'a ratio needs values above 0, so this row is left out.';
      if (difference === 'percent' && a !== null && b !== null && !(x(a, b) > 0)) return 'a percentage needs a value above 0 to refer to, so this row is left out.';
      return null;
    },
    decimals: (sd, typed) => (ratio ? Math.min(4, Math.max(2, digitsFor(sd) - 1)) : difference === 'percent' ? Math.min(4, Math.max(1, digitsFor(sd) - 1))
      : Math.min(6, typed + 1, digitsFor(sd)))
  };
}

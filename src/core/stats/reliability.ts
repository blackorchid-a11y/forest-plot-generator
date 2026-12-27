import type { Estimate } from './agreement';
import { betaQuantile, normalQuantile } from './distributions';
import { correlation, deviance, mean } from './summary';

// Single-number measures of agreement between two methods. They depend on how
// much the subjects differ, so they go with a Bland-Altman plot, not instead.

/** Upper quantile of F. */
const fQuantile = (p: number, df1: number, df2: number): number => {
  const b = betaQuantile(p, df1 / 2, df2 / 2);
  return (df2 * b) / (df1 * (1 - b));
};

export interface Icc {
  /** ICC(2,1): absolute agreement, methods as a sample of all methods. */
  agreement: Estimate;
  /** ICC(3,1): consistency, so a constant bias does not count. */
  consistency: Estimate;
}

/** Intraclass correlations for one measurement by each of two methods (McGraw and Wong 1996), as ICC() of DescTools and psych. */
export function intraclass(x: readonly number[], y: readonly number[], level = 0.95): Icc | null {
  const n = x.length;
  if (n < 3) return null;
  const pooled = (mean(x) + mean(y)) / 2;
  const halves = x.map((v, i) => (v + y[i]!) / 2);
  const msb = (2 * deviance(halves)) / (n - 1);
  const msj = n * ((mean(x) - pooled) ** 2 + (mean(y) - pooled) ** 2);
  const mse = deviance(x.map((v, i) => v - y[i]!)) / 2 / (n - 1);
  if (!(msb > 0) || !(mse > 0)) return null;
  const p = (1 + level) / 2;
  const f = msb / mse;
  const low = f / fQuantile(p, n - 1, n - 1);
  const high = f * fQuantile(p, n - 1, n - 1);
  const icc2 = (msb - mse) / (msb + mse + (2 * (msj - mse)) / n);

  // Satterthwaite's degrees of freedom for the absolute agreement.
  const fj = msj / mse;
  const part = n * (1 + icc2) - 2 * icc2;
  const v = ((n - 1) * (2 * icc2 * fj + part) ** 2) / ((n - 1) * 4 * icc2 ** 2 * fj ** 2 + part ** 2);
  const rest = 2 * msj + (2 * n - 2 - n) * mse;
  const fu = fQuantile(p, n - 1, v);
  const fl = fQuantile(p, v, n - 1);
  return {
    agreement: { value: icc2, low: (n * (msb - fu * mse)) / (fu * rest + n * msb), high: (n * (fl * msb - mse)) / (rest + n * fl * msb) },
    consistency: { value: (msb - mse) / (msb + mse), low: (low - 1) / (low + 1), high: (high - 1) / (high + 1) }
  };
}

export interface Concordance extends Estimate {
  /** Pearson's r, and how far the best line is from the line of equality (1 = on it). */
  r: number;
  accuracy: number;
}

/** Lin's concordance correlation coefficient with its z-transformed interval (Biometrics 1989 and 2000), as CCC() of DescTools. */
export function concordance(x: readonly number[], y: readonly number[], level = 0.95): Concordance | null {
  const n = x.length;
  const vx = deviance(x) / n;
  const vy = deviance(y) / n;
  if (n < 3 || !(vx > 0) || !(vy > 0)) return null;
  const r = correlation(x, y);
  const shift = mean(y) - mean(x);
  const value = (2 * r * Math.sqrt(vx * vy)) / (vx + vy + shift ** 2);
  const accuracy = (2 * Math.sqrt(vx * vy)) / (vx + vy + shift ** 2);
  const u2 = shift ** 2 / Math.sqrt(vx * vy);
  // Written with accuracy = value / r, so that r = 0 does no harm.
  const s2 = ((1 - r * r) * accuracy ** 2 * (1 - value ** 2) + 2 * value ** 2 * accuracy * (1 - value) * u2 - 0.5 * value ** 2 * accuracy ** 2 * u2 ** 2) / (n - 2);
  const half = (normalQuantile((1 + level) / 2) * Math.sqrt(Math.max(0, s2))) / (1 - value ** 2);
  const z = Math.atanh(value);
  return { value, low: Math.tanh(z - half), high: Math.tanh(z + half), r, accuracy };
}

import { normalQuantile, normalUpper } from './distributions';
import { ascending } from './summary';

// Shapiro-Wilk test of normality, after Royston's algorithm AS R94 (Applied
// Statistics 1995;44:547-551), which is what shapiro.test in R runs.

/** Sizes the approximation was made for. */
export const SHAPIRO_MIN = 3;
export const SHAPIRO_MAX = 5000;

const polynomial = (c: readonly number[], x: number): number => c.reduceRight((total, k) => total * x + k, 0);

export interface NormalityTest {
  w: number;
  p: number;
}

/** Null for fewer than 3 or more than 5,000 values, or when all are equal. */
export function shapiroWilk(values: readonly number[]): NormalityTest | null {
  const n = values.length;
  if (n < SHAPIRO_MIN || n > SHAPIRO_MAX) return null;
  const x = ascending(values);
  const range = x[n - 1]! - x[0]!;
  // Differences no larger than rounding count as none.
  if (!(range > Math.abs(x[n - 1]!) * 1e-14) || !Number.isFinite(range)) return null;

  // Weights for the lower half; the upper half mirrors them.
  const half = Math.floor(n / 2);
  const a = new Array<number>(half).fill(0);
  if (n === 3) a[0] = Math.SQRT1_2;
  else {
    const m = a.map((_, i) => normalQuantile((i + 1 - 0.375) / (n + 0.25)));
    const total = 2 * m.reduce((s, v) => s + v * v, 0);
    const root = Math.sqrt(total);
    const u = 1 / Math.sqrt(n);
    a[0] = polynomial([0, 0.221157, -0.147981, -2.07119, 4.434685, -2.706056], u) - m[0]! / root;
    let factor: number;
    if (n > 5) {
      a[1] = polynomial([0, 0.042981, -0.293762, -1.752461, 5.682633, -3.582633], u) - m[1]! / root;
      factor = Math.sqrt((total - 2 * m[0]! ** 2 - 2 * m[1]! ** 2) / (1 - 2 * a[0] ** 2 - 2 * a[1] ** 2));
    } else factor = Math.sqrt((total - 2 * m[0]! ** 2) / (1 - 2 * a[0] ** 2));
    for (let i = n > 5 ? 2 : 1; i < half; i += 1) a[i] = -m[i]! / factor;
  }
  const weight = (i: number): number => (i < half ? -a[i]! : n - 1 - i < half ? a[n - 1 - i]! : 0);

  // W is a squared correlation; 1 − W is formed directly to keep its digits.
  const centre = x.reduce((s, v) => s + v / range, 0) / n;
  let ssa = 0;
  let ssx = 0;
  let sax = 0;
  for (let i = 0; i < n; i += 1) {
    const w = weight(i);
    const d = x[i]! / range - centre;
    ssa += w * w;
    ssx += d * d;
    sax += w * d;
  }
  const both = Math.sqrt(ssa * ssx);
  const rest = Math.max(0, ((both - sax) * (both + sax)) / (ssa * ssx));
  const w = 1 - rest;
  if (n === 3) return { w, p: Math.min(1, Math.max(0, (6 / Math.PI) * (Math.asin(Math.sqrt(w)) - Math.PI / 3))) };

  let y = Math.log(rest);
  const size = Math.log(n);
  let mean: number;
  let spread: number;
  if (n <= 11) {
    const gamma = polynomial([-2.273, 0.459], n);
    if (y >= gamma) return { w, p: 0 };
    y = -Math.log(gamma - y);
    mean = polynomial([0.544, -0.39978, 0.025054, -6.714e-4], n);
    spread = Math.exp(polynomial([1.3822, -0.77857, 0.062767, -0.0020322], n));
  } else {
    mean = polynomial([-1.5861, -0.31082, -0.083751, 0.0038915], size);
    spread = Math.exp(polynomial([-0.4803, -0.082676, 0.0030302], size));
  }
  return { w, p: normalUpper((y - mean) / spread) };
}

import { normalQuantile, normalUpper } from './distributions';
import { ascending, sum } from './summary';

// The Shapiro–Wilk test of normality by Royston's algorithm AS R94, as in R.

const poly = (c: readonly number[], x: number): number => c.reduceRight((total, v) => total * x + v, 0);

/** Null outside 3 to 5000 values, or when all are equal. */
export function shapiroWilk(values: readonly number[]): { w: number; p: number } | null {
  const n = values.length;
  if (n < 3 || n > 5000) return null;
  const x = ascending(values);
  const range = x[n - 1]! - x[0]!;
  if (!(range > Math.abs(x[n - 1]!) * 1e-14)) return null;

  const half = Math.floor(n / 2);
  const a = new Array<number>(half).fill(Math.SQRT1_2);
  if (n > 3) {
    const m = a.map((_, i) => normalQuantile((i + 0.625) / (n + 0.25)));
    const m2 = 2 * sum(m.map((v) => v * v));
    const root = Math.sqrt(m2);
    const u = 1 / Math.sqrt(n);
    a[0] = poly([0, 0.221157, -0.147981, -2.07119, 4.434685, -2.706056], u) - m[0]! / root;
    let from = 1;
    let scale: number;
    if (n > 5) {
      a[1] = poly([0, 0.042981, -0.293762, -1.752461, 5.682633, -3.582633], u) - m[1]! / root;
      scale = Math.sqrt((m2 - 2 * m[0]! ** 2 - 2 * m[1]! ** 2) / (1 - 2 * a[0]! ** 2 - 2 * a[1]! ** 2));
      from = 2;
    } else scale = Math.sqrt((m2 - 2 * m[0]! ** 2) / (1 - 2 * a[0]! ** 2));
    for (let i = from; i < half; i += 1) a[i] = -m[i]! / scale;
  }
  // 1 − W is calculated directly, because W is often close to 1.
  const weight = (i: number) => (i < half ? -a[i]! : i >= n - half ? a[n - 1 - i]! : 0);
  const centre = sum(x) / n;
  let ssa = 0;
  let ssx = 0;
  let sax = 0;
  x.forEach((v, i) => {
    const d = (v - centre) / range;
    const c = weight(i);
    ssa += c * c;
    ssx += d * d;
    sax += c * d;
  });
  const both = Math.sqrt(ssa * ssx);
  const lack = ((both - sax) * (both + sax)) / (ssa * ssx);
  const w = 1 - lack;
  if (n === 3) return { w, p: Math.min(1, Math.max(0, (6 / Math.PI) * (Math.asin(Math.sqrt(w)) - Math.asin(Math.sqrt(0.75))))) };
  let y = Math.log(lack);
  const ln = Math.log(n);
  let mu: number;
  let sigma: number;
  if (n <= 11) {
    const gamma = poly([-2.273, 0.459], n);
    if (y >= gamma) return { w, p: 0 };
    y = -Math.log(gamma - y);
    mu = poly([0.544, -0.39978, 0.025054, -6.714e-4], n);
    sigma = Math.exp(poly([1.3822, -0.77857, 0.062767, -0.0020322], n));
  } else {
    mu = poly([-1.5861, -0.31082, -0.083751, 0.0038915], ln);
    sigma = Math.exp(poly([-0.4803, -0.082676, 0.0030302], ln));
  }
  return { w, p: normalUpper((y - mu) / sigma) };
}

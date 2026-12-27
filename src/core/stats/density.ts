import { findRoot } from './distributions';
import { quantile, sd } from './summary';

// Kernel density estimates for violins, with the two bandwidth rules of R's
// density(). The curve is summed exactly; density() rounds the data to a grid
// first, so it can differ from this in the third significant digit.

/** Silverman's rule of thumb, R's default (bw.nrd0). */
export function ruleOfThumb(x: readonly number[]): number {
  if (x.length < 2) return NaN;
  const s = sd(x);
  const spread = Math.min(s, (quantile(x, 0.75) - quantile(x, 0.25)) / 1.34) || s || Math.abs(x[0]!) || 1;
  return 0.9 * spread * x.length ** -0.2;
}

const BINS = 1000;

/**
 * Sheather and Jones' bandwidth (bw.SJ), which follows several peaks better.
 * Null when the data are too sparse for it.
 */
export function sheatherJones(x: readonly number[]): number | null {
  const n = x.length;
  const scale = Math.min(sd(x), (quantile(x, 0.75) - quantile(x, 0.25)) / 1.349);
  if (n < 4 || !(scale > 0)) return null;
  const low = Math.min(...x);
  const width = ((Math.max(...x) - low) * 1.01) / BINS;
  // How many pairs lie each number of bins apart.
  const held = new Map<number, number>();
  for (const v of x) {
    // As in R's C code, bins are counted from zero, not from the smallest value.
    const bin = Math.trunc(v / width);
    held.set(bin, (held.get(bin) ?? 0) + 1);
  }
  const pairs = new Float64Array(BINS + 2);
  const bins = [...held];
  bins.forEach(([p, c], i) => {
    pairs[0]! += (c * (c - 1)) / 2;
    for (let j = 0; j < i; j += 1) pairs[Math.min(BINS + 1, Math.abs(p - bins[j]![0]))]! += c * bins[j]![1];
  });
  const functional = (h: number, term: (d: number) => number, own: number, power: number) => {
    let total = 0;
    for (let i = 0; i <= BINS; i += 1) {
      const d = ((i * width) / h) ** 2;
      if (d >= 1000) break;
      total += Math.exp(-d / 2) * term(d) * pairs[i]!;
    }
    return (2 * total + n * own) / (n * (n - 1) * h ** power * Math.sqrt(2 * Math.PI));
  };
  const fourth = (h: number) => functional(h, (d) => d * d - 6 * d + 3, 3, 5);
  const sixth = (h: number) => functional(h, (d) => d ** 3 - 15 * d * d + 45 * d - 15, -15, 7);
  const top = -sixth(1.23 * scale * n ** (-1 / 9));
  if (!(top > 0) || !Number.isFinite(top)) return null;
  const alpha = 1.357 * (fourth(1.24 * scale * n ** (-1 / 7)) / top) ** (1 / 7);
  if (!Number.isFinite(alpha)) return null;
  const gap = (h: number) => (1 / (2 * Math.sqrt(Math.PI) * n) / fourth(alpha * h ** (5 / 7))) ** 0.2 - h;
  let high = 1.144 * scale * n ** -0.2;
  let from = 0.1 * high;
  for (let i = 1; gap(from) * gap(high) > 0; i += 1) {
    if (i > 99) return null;
    if (i % 2) high *= 1.2; else from /= 1.2;
  }
  const found = findRoot(gap, from, high, 1e-10 * high);
  return Number.isFinite(found) ? found : null;
}

/** Height of a Gaussian kernel density at each point of `at`. */
export function kernelDensity(x: readonly number[], bandwidth: number, at: readonly number[]): number[] {
  const sorted = Float64Array.from(x).sort();
  const reach = bandwidth * 8;
  const constant = 1 / (x.length * bandwidth * Math.sqrt(2 * Math.PI));
  let from = 0;
  return at.map((point, i) => {
    // Points further than 8 bandwidths away add nothing; `at` usually ascends.
    if (i > 0 && point < at[i - 1]!) from = 0;
    while (from < sorted.length && sorted[from]! < point - reach) from += 1;
    let total = 0;
    for (let j = from; j < sorted.length && sorted[j]! <= point + reach; j += 1) total += Math.exp(-0.5 * ((point - sorted[j]!) / bandwidth) ** 2);
    return total * constant;
  });
}

import { gaussLegendre, logGamma, normalCdf, normalQuantile, tQuantile } from './distributions';

// The noncentral t distribution, for exact intervals of a mean plus or minus a
// multiple of the SD. It is integrated over the distribution of the SD, which
// keeps full precision at any size; pt() in R is only approximate for a
// noncentrality above 37.62, as about 350 pairs of measurements already give.

const NODES = gaussLegendre(24);

/** P(T ≤ t), and its derivative, for T = (Z + ncp) / s with s² a chi-square over its df. */
function cdfAndDensity(t: number, df: number, ncp: number): [number, number] {
  const spread = 1 / Math.sqrt(2 * df);
  const low = Math.max(0, 1 - 9 * spread);
  const high = 1 + 9 * spread + (df < 6 ? 4 / df : 0);
  const constant = (df / 2) * Math.log(df / 2) - logGamma(df / 2) + Math.LN2;
  // Splitting where the normal part turns over keeps both halves smooth.
  const turn = t !== 0 ? ncp / t : NaN;
  const width = Math.abs(1 / t);
  const cuts = [low, 1 - 3 * spread, 1, 1 + 3 * spread, high, turn - 4 * width, turn, turn + 4 * width]
    .filter((s) => s >= low && s <= high).sort((a, b) => a - b);
  let total = 0;
  let slope = 0;
  for (let k = 1; k < cuts.length; k += 1) {
    const half = (cuts[k]! - cuts[k - 1]!) / 2;
    if (!(half > 0)) continue;
    const mid = (cuts[k]! + cuts[k - 1]!) / 2;
    for (let i = 0; i < NODES.x.length; i += 1) {
      const s = mid + NODES.x[i]! * half;
      const weight = NODES.w[i]! * half * Math.exp(constant + (df - 1) * Math.log(s) - (df * s * s) / 2);
      if (weight < 1e-18) continue;
      const z = t * s - ncp;
      total += weight * normalCdf(z);
      slope += weight * s * Math.exp(-0.5 * z * z);
    }
  }
  return [Math.min(1, total), slope / Math.sqrt(2 * Math.PI)];
}

export const noncentralTCdf = (t: number, df: number, ncp: number): number => cdfAndDensity(t, df, ncp)[0];

/** The value that T stays below with probability p. */
export function noncentralTQuantile(p: number, df: number, ncp: number): number {
  if (!(p > 0 && p < 1) || !(df > 0)) return NaN;
  if (ncp === 0) return tQuantile(p, df);
  // A normal approximation (Johnson and Welch) to start from.
  const z = normalQuantile(p);
  let t = ncp + z * Math.sqrt(1 + (ncp * ncp) / (2 * df));
  let low = -Infinity;
  let high = Infinity;
  for (let i = 0; i < 100; i += 1) {
    const [value, density] = cdfAndDensity(t, df, ncp);
    if (value < p) low = t; else high = t;
    let next = t - (value - p) / density;
    // Newton's steps, held between the values already tried.
    if (!(next > low && next < high) || !Number.isFinite(next)) {
      next = high === Infinity ? low + 2 * (Math.abs(low - ncp) + 1) : low === -Infinity ? high - 2 * (Math.abs(high - ncp) + 1) : (low + high) / 2;
    }
    if (Math.abs(next - t) <= 1e-12 * Math.max(1, Math.abs(next))) return next;
    t = next;
  }
  return t;
}

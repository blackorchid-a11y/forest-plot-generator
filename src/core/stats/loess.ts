import { tQuantile } from './distributions';
import type { LineFit } from './linear';

// Local regression (LOESS): at every x, a line or parabola through the nearest
// points, which count less the further away they are. Matches loess() in R with
// surface = "direct" and statistics = "exact".

export interface LoessFit {
  n: number;
  span: number;
  degree: 1 | 2;
  /** Standard deviation of the residuals. */
  sigma: number;
  /** Degrees of freedom for intervals; not a whole number. */
  df: number;
  /** Trace of the smoother: how many parameters the curve is worth. */
  parameters: number;
  at: LineFit['at'];
}

interface Local {
  y: number;
  /** Sum of the squared weights the data get in this fitted value. */
  norm: number;
  /** Weight that a point at this very x gets. */
  own: number;
  /** Weights of the data from `from` on. */
  from: number;
  row: Float64Array;
}

/** Exact degrees of freedom need n³ steps; beyond this many points they no longer change the interval. */
const EXACT_LIMIT = 300;
/** Beyond this many different x values the curve's spread is worked out at this many of them and interpolated. */
const NODES = 640;

export function fitLoess(xs: readonly number[], ys: readonly number[], { span = 0.75, degree = 2 }: { span?: number; degree?: 1 | 2 } = {}): LoessFit | null {
  const n = xs.length;
  const order = xs.map((_, i) => i).sort((a, b) => xs[a]! - xs[b]!);
  const x = Float64Array.from(order, (i) => xs[i]!);
  const y = Float64Array.from(order, (i) => ys[i]!);
  const near = Math.min(n, Math.floor(n * span + 1e-5));
  const distinct = [...new Set(x)];
  if (near < degree + 2 || distinct.length < degree + 2) return null;

  const local = (at: number): Local => {
    // The window of `near` points closest to `at`.
    let low = 0;
    let high = n - near;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (at - x[middle]! > x[middle + near]! - at) low = middle + 1;
      else high = middle;
    }
    let from = low;
    let to = low + near - 1;
    let reach = Math.max(at - x[from]!, x[to]! - at) ** 2 * Math.max(1, span);
    // Many equal x values can fill the window: widen it until it holds a curve.
    const enough = () => {
      let values = 0;
      for (let i = from; i <= to && values <= degree; i += 1) if ((x[i]! - at) ** 2 < reach && (i === from || x[i] !== x[i - 1])) values += 1;
      return values > degree;
    };
    while (!enough() && (from > 0 || to < n - 1)) {
      const left = from > 0 ? at - x[from - 1]! : Infinity;
      const right = to < n - 1 ? x[to + 1]! - at : Infinity;
      if (left <= right) from -= 1; else to += 1;
      reach = Math.max(reach, Math.min(left, right) ** 2 * 1.002);
    }
    const h = Math.sqrt(reach) || 1;
    let [s0, s1, s2, s3, s4] = [0, 0, 0, 0, 0];
    const row = new Float64Array(to - from + 1);
    // Written out because it runs millions of times for a few thousand points.
    for (let i = from; i <= to; i += 1) {
      const u = (x[i]! - at) / h;
      const d = u < 0 ? -u : u;
      if (d >= 1) continue;
      const c = 1 - d * d * d;
      const w = c * c * c;
      row[i - from] = w;
      const u2 = u * u;
      s0 += w;
      s1 += w * u;
      s2 += w * u2;
      s3 += w * u2 * u;
      s4 += w * u2 * u2;
    }
    // First row of the inverse of the local normal equations.
    let [a, b, c] = [0, 0, 0];
    const determinant = s0 * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s2 * s3) + s2 * (s1 * s3 - s2 * s2);
    if (degree === 2 && determinant > 1e-13 * s0 ** 3) {
      a = (s2 * s4 - s3 * s3) / determinant;
      b = (s2 * s3 - s1 * s4) / determinant;
      c = (s1 * s3 - s2 * s2) / determinant;
    } else {
      const small = s0 * s2 - s1 * s1;
      a = small > 1e-13 * s0 * s0 ? s2 / small : 1 / s0;
      b = small > 1e-13 * s0 * s0 ? -s1 / small : 0;
    }
    let value = 0;
    let norm = 0;
    for (let i = from; i <= to; i += 1) {
      const u = (x[i]! - at) / h;
      const l = row[i - from]! * (a + b * u + c * u * u);
      row[i - from] = l;
      value += l * y[i]!;
      norm += l * l;
    }
    return { y: value, norm, own: a, from, row };
  };

  const exact = n <= EXACT_LIMIT;
  const nodes = distinct.length <= NODES ? distinct : Array.from({ length: NODES }, (_, i) => distinct[Math.round((i * (distinct.length - 1)) / (NODES - 1))]!);
  const fits = nodes.map(local);
  let node = 0;
  let trace = 0;
  let norm = 0;
  let residual = 0;
  const rows: Local[] = [];
  for (let i = 0; i < n; i += 1) {
    while (node < nodes.length - 1 && nodes[node + 1]! <= x[i]!) node += 1;
    const a = fits[node]!;
    const b = fits[Math.min(node + 1, nodes.length - 1)]!;
    const share = b === a ? 0 : (x[i]! - nodes[node]!) / (nodes[node + 1]! - nodes[node]!);
    const mix = (key: 'y' | 'norm' | 'own') => a[key] + share * (b[key] - a[key]);
    trace += mix('own');
    norm += mix('norm');
    residual += (y[i]! - mix('y')) ** 2;
    if (exact) rows.push(a);
  }
  const delta1 = n - 2 * trace + norm;
  if (!(delta1 > 0)) return null;
  const delta2 = exact ? squaredTrace(rows, n) : delta1;
  const sigma = Math.sqrt(residual / delta1);
  const df = delta1 ** 2 / delta2;
  const critical = new Map<number, number>();
  return {
    n, span, degree, sigma, df, parameters: trace,
    at: (value, level = 0.95) => {
      if (!critical.has(level)) critical.set(level, tQuantile((1 + level) / 2, df));
      const t = critical.get(level)!;
      const fit = local(value);
      const half = t * sigma * Math.sqrt(fit.norm);
      const far = t * sigma * Math.sqrt(1 + fit.norm);
      return { y: fit.y, confidence: { low: fit.y - half, high: fit.y + half }, prediction: { low: fit.y - far, high: fit.y + far } };
    }
  };
}

/** Trace of ((I − L)(I − L)ᵀ)², with L the matrix that turns the data into fitted values. */
function squaredTrace(rows: readonly Local[], n: number): number {
  const residual = rows.map((r, i) => {
    const full = new Float64Array(n);
    r.row.forEach((v, j) => { full[r.from + j] = -v; });
    full[i]! += 1;
    return full;
  });
  let total = 0;
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j <= i; j += 1) {
      const a = residual[i]!;
      const b = residual[j]!;
      let s = 0;
      for (let k = 0; k < n; k += 1) s += a[k]! * b[k]!;
      total += (i === j ? 1 : 2) * s * s;
    }
  }
  return total;
}

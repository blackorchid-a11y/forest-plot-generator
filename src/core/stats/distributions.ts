// Probability distributions. Everything the charts test or quote rests on
// these, so they aim for close to full double precision and are compared with R
// in test/stats.

export const Z95 = 1.959963984540054;

const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7
];

/** ln Γ(z). */
export function logGamma(z: number): number {
  if (z < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * z))) - logGamma(1 - z);
  const zm = z - 1;
  let sum = LANCZOS[0]!;
  for (let i = 1; i < LANCZOS.length; i += 1) sum += LANCZOS[i]! / (zm + i);
  const t = zm + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(sum);
}

const logFactorials: number[] = [0, 0];
export function logFactorial(n: number): number {
  if (n < 2) return 0;
  if (n > 5000) return logGamma(n + 1);
  for (let i = logFactorials.length; i <= n; i += 1) logFactorials.push(logFactorials[i - 1]! + Math.log(i));
  return logFactorials[n]!;
}

export const logChoose = (n: number, k: number): number =>
  k < 0 || k > n ? -Infinity : logFactorial(n) - logFactorial(k) - logFactorial(n - k);

/** Regularised upper incomplete gamma Q(a, x). */
export function gammaQ(a: number, x: number): number {
  if (!(x > 0)) return 1;
  if (x === Infinity) return 0;
  const prefix = Math.exp(-x + a * Math.log(x) - logGamma(a));
  if (x < a + 1) {
    let term = 1 / a;
    let sum = term;
    for (let n = 1; n < 10000; n += 1) {
      term *= x / (a + n);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * 1e-16) break;
    }
    return Math.min(1, Math.max(0, 1 - sum * prefix));
  }
  let b = x + 1 - a;
  let c = 1e300;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 10000; i += 1) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-16) break;
  }
  return Math.min(1, prefix * h);
}

/** P(Z > z), accurate in the far tail. */
export function normalUpper(z: number): number {
  if (Number.isNaN(z)) return NaN;
  const half = 0.5 * gammaQ(0.5, (z * z) / 2);
  return z >= 0 ? half : 1 - half;
}

export const normalCdf = (z: number): number => normalUpper(-z);
export const normalPdf = (z: number): number => Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
export const normalTwoSided = (z: number): number => gammaQ(0.5, (z * z) / 2);

/** Inverse of the normal CDF (Wichura's AS 241, about 1e-16). */
export function normalQuantile(p: number): number {
  if (!(p > 0)) return p === 0 ? -Infinity : NaN;
  if (!(p < 1)) return p === 1 ? Infinity : NaN;
  const q = p - 0.5;
  if (Math.abs(q) <= 0.425) {
    const r = 0.180625 - q * q;
    return q * (((((((2509.0809287301226727 * r + 33430.575583588128105) * r + 67265.770927008700853) * r
      + 45921.953931549871457) * r + 13731.693765509461125) * r + 1971.5909503065514427) * r + 133.14166789178437745) * r
      + 3.387132872796366608) / (((((((5226.495278852545925 * r + 28729.085735721942674) * r + 39307.89580009271061) * r
      + 21213.794301586595867) * r + 5394.1960214247511077) * r + 687.1870074920579083) * r + 42.313330701600911252) * r + 1);
  }
  let r = Math.sqrt(-Math.log(q < 0 ? p : 1 - p));
  let value: number;
  if (r <= 5) {
    r -= 1.6;
    value = (((((((7.7454501427834140764e-4 * r + 0.0227238449892691845833) * r + 0.24178072517745061177) * r
      + 1.27045825245236838258) * r + 3.64784832476320460504) * r + 5.7694972214606914055) * r + 4.6303378461565452959) * r
      + 1.42343711074968357734) / (((((((1.05075007164441684324e-9 * r + 5.475938084995344946e-4) * r
      + 0.0151986665636164571966) * r + 0.14810397642748007459) * r + 0.68976733498510000455) * r + 1.6763848301838038494) * r
      + 2.05319162663775882187) * r + 1);
  } else {
    r -= 5;
    value = (((((((2.01033439929228813265e-7 * r + 2.71155556874348757815e-5) * r + 0.0012426609473880784386) * r
      + 0.026532189526576123093) * r + 0.29656057182850489123) * r + 1.7848265399172913358) * r + 5.4637849111641143699) * r
      + 6.6579046435011037772) / (((((((2.04426310338993978564e-15 * r + 1.4215117583164458887e-7) * r
      + 1.8463183175100546818e-5) * r + 7.868691311456132591e-4) * r + 0.0148753612908506148525) * r
      + 0.13692988092273580531) * r + 0.59983220655588793769) * r + 1);
  }
  return q < 0 ? -value : value;
}

export const chiSquareUpper = (x: number, df: number): number =>
  !(df > 0) || Number.isNaN(x) ? NaN : gammaQ(df / 2, x / 2);

const logBeta = (a: number, b: number) => logGamma(a) + logGamma(b) - logGamma(a + b);

/** Regularised incomplete beta I_x(a, b). */
export function incompleteBeta(x: number, a: number, b: number): number {
  if (Number.isNaN(x) || !(a > 0) || !(b > 0)) return NaN;
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - incompleteBeta(1 - x, b, a);
  const front = Math.exp(a * Math.log(x) + b * Math.log1p(-x) - logBeta(a, b)) / a;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < 1e-300) d = 1e-300;
  d = 1 / d;
  let h = d;
  for (let m = 1; m < 10000; m += 1) {
    const m2 = 2 * m;
    let numerator = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + numerator * d;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = 1 + numerator / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    h *= d * c;
    numerator = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + numerator * d;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = 1 + numerator / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-16) break;
  }
  return front * h;
}

/** Two-sided P for a t statistic. */
export const tTwoSided = (t: number, df: number): number =>
  df === Infinity ? normalTwoSided(t) : incompleteBeta(df / (df + t * t), df / 2, 0.5);

export const tCdf = (t: number, df: number): number => {
  const tail = tTwoSided(t, df) / 2;
  return t > 0 ? 1 - tail : tail;
};

export const tPdf = (t: number, df: number): number =>
  Math.exp(logGamma((df + 1) / 2) - logGamma(df / 2) - 0.5 * Math.log(df * Math.PI) - ((df + 1) / 2) * Math.log1p((t * t) / df));

export const fUpper = (f: number, df1: number, df2: number): number => {
  if (!(f > 0)) return Number.isNaN(f) ? NaN : 1;
  if (df2 === Infinity) return chiSquareUpper(f * df1, df1);
  return incompleteBeta(df2 / (df2 + df1 * f), df2 / 2, df1 / 2);
};

/** Root of an increasing or decreasing function between two bounds (Brent). */
export function findRoot(f: (x: number) => number, low: number, high: number, tolerance = 1e-12): number {
  let a = low;
  let b = high;
  let fa = f(a);
  let fb = f(b);
  if (fa === 0) return a;
  if (fb === 0) return b;
  if (fa * fb > 0 || Number.isNaN(fa * fb)) return NaN;
  let c = a;
  let fc = fa;
  let d = b - a;
  let e = d;
  for (let i = 0; i < 300; i += 1) {
    if (fb * fc > 0) { c = a; fc = fa; d = b - a; e = d; }
    if (Math.abs(fc) < Math.abs(fb)) { a = b; b = c; c = a; fa = fb; fb = fc; fc = fa; }
    const tol = 2 * Number.EPSILON * Math.abs(b) + tolerance / 2;
    const m = (c - b) / 2;
    if (Math.abs(m) <= tol || fb === 0) return b;
    if (Math.abs(e) >= tol && Math.abs(fa) > Math.abs(fb)) {
      let s = fb / fa;
      let p: number;
      let q: number;
      if (a === c) {
        p = 2 * m * s;
        q = 1 - s;
      } else {
        const r = fb / fc;
        const t = fa / fc;
        p = s * (2 * m * t * (t - r) - (b - a) * (r - 1));
        q = (t - 1) * (r - 1) * (s - 1);
      }
      if (p > 0) q = -q; else p = -p;
      s = e;
      e = d;
      if (2 * p < 3 * m * q - Math.abs(tol * q) && p < Math.abs((s * q) / 2)) d = p / q;
      else { d = m; e = m; }
    } else {
      d = m;
      e = m;
    }
    a = b;
    fa = fb;
    b += Math.abs(d) > tol ? d : m > 0 ? tol : -tol;
    fb = f(b);
  }
  return b;
}

export function tQuantile(p: number, df: number): number {
  if (df === Infinity) return normalQuantile(p);
  if (p === 0.5) return 0;
  if (p < 0.5) return -tQuantile(1 - p, df);
  if (df === 1) return Math.tan(Math.PI * (p - 0.5));
  if (df === 2) return (2 * p - 1) * Math.sqrt(2 / (4 * p * (1 - p)));
  const tail = 2 * (1 - p);
  let high = Math.max(2, normalQuantile(p) * 2);
  while (tTwoSided(high, df) > tail) high *= 2;
  return findRoot((t) => tTwoSided(t, df) - tail, 0, high, 1e-13);
}

export function chiSquareQuantile(p: number, df: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return Infinity;
  let high = Math.max(df * 2, 10);
  while (chiSquareUpper(high, df) > 1 - p) high *= 2;
  return findRoot((x) => chiSquareUpper(x, df) - (1 - p), 0, high, 1e-12);
}

export const betaQuantile = (p: number, a: number, b: number): number =>
  p <= 0 ? 0 : p >= 1 ? 1 : findRoot((x) => incompleteBeta(x, a, b) - p, 0, 1, 1e-15);

/** Gauss-Legendre nodes and weights on [-1, 1]. */
export function gaussLegendre(n: number): { x: number[]; w: number[] } {
  const x: number[] = [];
  const w: number[] = [];
  for (let i = 0; i < n; i += 1) {
    let z = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5));
    let derivative = 1;
    for (let iteration = 0; iteration < 100; iteration += 1) {
      let p0 = 1;
      let p1 = 0;
      for (let j = 0; j < n; j += 1) [p0, p1] = [((2 * j + 1) * z * p0 - j * p1) / (j + 1), p0];
      derivative = (n * (z * p0 - p1)) / (z * z - 1);
      const step = p0 / derivative;
      z -= step;
      if (Math.abs(step) < 1e-15) break;
    }
    x.push(z);
    w.push(2 / ((1 - z * z) * derivative * derivative));
  }
  return { x, w };
}

const GL32 = gaussLegendre(32);

/** Definite integral by composite Gauss-Legendre. */
export function integrate(f: (x: number) => number, low: number, high: number, panels = 8): number {
  const width = (high - low) / panels;
  let total = 0;
  for (let k = 0; k < panels; k += 1) {
    const mid = low + width * (k + 0.5);
    for (let i = 0; i < GL32.x.length; i += 1) total += GL32.w[i]! * f(mid + (GL32.x[i]! * width) / 2);
  }
  return (total * width) / 2;
}

/** Normal CDF by Hart's rational approximation: absolute error about 1e-15 and ten times faster, for use inside integrals. */
export function quickNormalCdf(z: number): number {
  const a = Math.abs(z);
  if (a > 37) return z > 0 ? 1 : 0;
  const e = Math.exp(-0.5 * a * a);
  const tail = a < 7.07106781186547
    ? (e * ((((((0.0352624965998911 * a + 0.700383064443688) * a + 6.37396220353165) * a + 33.912866078383) * a + 112.079291497871) * a
      + 221.213596169931) * a + 220.206867912376)) / (((((((0.0883883476483184 * a + 1.75566716318264) * a + 16.064177579207) * a
      + 86.7807322029461) * a + 296.564248779674) * a + 637.333633378831) * a + 793.826512519948) * a + 440.413735824752)
    : e / (a + 1 / (a + 2 / (a + 3 / (a + 4 / (a + 0.65))))) / 2.506628274631;
  return z > 0 ? 1 - tail : tail;
}

const NODES = 16;
const CHEBYSHEV = Array.from({ length: NODES }, (_, i) => Math.cos((Math.PI * (i + 0.5)) / NODES));
const BARYCENTRIC = CHEBYSHEV.map((_, i) => (i % 2 ? -1 : 1) * Math.sin((Math.PI * (i + 0.5)) / NODES));

/**
 * A smooth function on [0, high] that is costly to work out, replaced by
 * polynomials over panels of width 1. Panels are filled in when first needed.
 */
export function tabulate(f: (x: number) => number, high: number): (x: number) => number {
  const panels: (Float64Array | undefined)[] = [];
  return (x) => {
    const k = Math.min(Math.floor(x), high - 1);
    const values = (panels[k] ??= Float64Array.from(CHEBYSHEV, (c) => f(k + (c + 1) / 2)));
    const at = (x - k) * 2 - 1;
    let top = 0;
    let bottom = 0;
    for (let i = 0; i < NODES; i += 1) {
      const gap = at - CHEBYSHEV[i]!;
      if (gap === 0) return values[i]!;
      const w = BARYCENTRIC[i]! / gap;
      top += w * values[i]!;
      bottom += w;
    }
    return top / bottom;
  };
}

/**
 * Mean of f(s) where s is a pooled SD with `df` degrees of freedom, as a
 * fraction of the true one. Give the limits between which f is not 0, or a
 * narrow f can fall between the nodes.
 */
export function averageOverSd(f: (s: number) => number, df: number, from = 0, to = Infinity): number {
  if (df === Infinity || df > 25000) return f(1);
  const logConstant = (df / 2) * Math.log(df / 2) - logGamma(df / 2) + Math.log(2);
  const density = (s: number) => Math.exp(logConstant + (df - 1) * Math.log(s) - (df * s * s) / 2);
  const spread = 1 / Math.sqrt(2 * df);
  const low = Math.max(1e-10, 1 - 9 * spread, from);
  const high = Math.min(1 + 9 * spread + (df < 6 ? 4 : 0), to);
  return high > low ? integrate((s) => density(s) * f(s), low, high, 3) : 0;
}

const RANGE_END = 14;
const rangeTables = new Map<number, (q: number) => number>();

/** P(range of k standard normals < q). */
function normalRangeCdf(q: number, k: number): number {
  if (q <= 0) return 0;
  if (q >= RANGE_END) return 1;
  let table = rangeTables.get(k);
  if (!table) {
    table = tabulate((x) => k * integrate((z) => normalPdf(z) * (quickNormalCdf(z) - quickNormalCdf(z - x)) ** (k - 1), -8, 8 + x, 6), RANGE_END);
    rangeTables.set(k, table);
  }
  return Math.min(1, Math.max(0, table(q)));
}

/** Upper tail of the studentised range, for Tukey's test. */
export function tukeyUpper(q: number, k: number, df: number): number {
  if (!(q > 0)) return 1;
  return Math.min(1, Math.max(0, averageOverSd((s) => 1 - normalRangeCdf(q * s, k), df, 0, RANGE_END / q)));
}

/** The studentised range that is exceeded with probability 1 − p. */
export function tukeyQuantile(p: number, k: number, df: number): number {
  let high = 8;
  while (tukeyUpper(high, k, df) > 1 - p) high *= 2;
  return findRoot((q) => tukeyUpper(q, k, df) - (1 - p), 0, high, 1e-10);
}

/** Small, fast, seedable generator, so that resampling gives the same figure every time. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

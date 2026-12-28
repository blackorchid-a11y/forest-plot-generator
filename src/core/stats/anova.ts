import type { FTest, Moments } from './compare';
import { chiSquareUpper, fUpper } from './distributions';
import { invertSymmetric, type Matrix, multiply, quadratic } from './linear';
import { mean, sum } from './summary';

// Analysis of variance with two factors, with repeated measures, and with
// both. Checked against lm, aov, anova.mlm and mauchly.test in R.

/** One line of an ANOVA table. η² is partial: the share left after the other terms. */
export interface Term extends FTest {
  eta2: number;
}

const term = (ss: number, df1: number, sse: number, df2: number): Term => {
  const f = ss / df1 / (sse / df2);
  return { f, df1, df2, p: fUpper(f, df1, df2), eta2: ss / (ss + sse) };
};

/** Orthonormal contrasts between k levels: k − 1 rows that each add up to 0. */
export const contrasts = (k: number): Matrix => Array.from({ length: k - 1 }, (_, i) => {
  const size = Math.sqrt((i + 1) * (i + 2));
  return Array.from({ length: k }, (__, j) => (j <= i ? -1 : j === i + 1 ? i + 1 : 0) / size);
});

export interface TwoWay {
  /** Rows of the table of cells. */
  a: Term;
  /** Columns. */
  b: Term;
  interaction: Term;
  dfError: number;
  mse: number;
}

/**
 * Two-way ANOVA from the n, mean and SD of every cell. Type III compares
 * unweighted averages (SPSS's default); type II adjusts each factor for the
 * other but not for their interaction. They agree when all cells are equally
 * large. Null when a cell is empty or nothing is left to judge the error by.
 */
export function twoWayAnova(cells: readonly (readonly Moments[])[], type: 2 | 3 = 3): TwoWay | null {
  const rows = cells.length;
  const columns = cells[0]?.length ?? 0;
  const flat = cells.flat();
  if (rows < 2 || columns < 2 || flat.length !== rows * columns || flat.some((c) => !(c.n >= 1))) return null;
  const dfError = sum(flat.map((c) => c.n)) - flat.length;
  const sse = sum(flat.map((c) => (c.n > 1 ? (c.n - 1) * c.sd ** 2 : 0)));
  if (dfError < 1 || !(sse > 0)) return null;
  const means = flat.map((c) => c.mean);

  /** Sum of squares for contrasts L between the cell means being 0. */
  const hypothesis = (l: Matrix): number => {
    const covariance = l.map((p) => l.map((q) => sum(p.map((v, i) => (v * q[i]!) / flat[i]!.n))));
    const inverse = invertSymmetric(covariance);
    return inverse ? quadratic(inverse, multiply(l, means)) : NaN;
  };
  /** Weighted squares left over by a model for the cell means. */
  const leftover = (design: (row: number, column: number) => number[]): number => {
    const x = flat.map((_, i) => design(Math.floor(i / columns), i % columns));
    const size = x[0]!.length;
    const cross = Array.from({ length: size }, (_, p) => Array.from({ length: size }, (__, q) => sum(x.map((r, i) => flat[i]!.n * r[p]! * r[q]!))));
    const inverse = invertSymmetric(cross);
    if (!inverse) return NaN;
    const fit = multiply(inverse, Array.from({ length: size }, (_, p) => sum(x.map((r, i) => flat[i]!.n * r[p]! * means[i]!))));
    return sum(x.map((r, i) => flat[i]!.n * (means[i]! - sum(r.map((v, p) => v * fit[p]!))) ** 2));
  };

  const ca = contrasts(rows);
  const cb = contrasts(columns);
  const interaction = hypothesis(ca.flatMap((u) => cb.map((v) => u.flatMap((p) => v.map((q) => p * q)))));
  let a: number;
  let b: number;
  if (type === 3) {
    a = hypothesis(ca.map((u) => u.flatMap((p) => new Array<number>(columns).fill(p / columns))));
    b = hypothesis(cb.map((v) => Array.from({ length: rows }, () => v.map((q) => q / rows)).flat()));
  } else {
    const dummies = (at: number, count: number) => Array.from({ length: count - 1 }, (_, i) => (at === i + 1 ? 1 : 0));
    const both = leftover((r, c) => [1, ...dummies(r, rows), ...dummies(c, columns)]);
    a = leftover((_, c) => [1, ...dummies(c, columns)]) - both;
    b = leftover((r) => [1, ...dummies(r, rows)]) - both;
  }
  if (![a, b, interaction].every(Number.isFinite)) return null;
  return {
    a: term(a, rows - 1, sse, dfError), b: term(b, columns - 1, sse, dfError),
    interaction: term(interaction, (rows - 1) * (columns - 1), sse, dfError), dfError, mse: sse / dfError
  };
}

// -------------------------------------------------------- repeated measures

/** An effect measured within subjects, with corrections for unequal variances of the differences. */
export interface WithinTerm extends Term {
  /** Greenhouse–Geisser and Huynh–Feldt ε: 1 when sphericity holds. */
  gg: number;
  hf: number;
  pGG: number;
  pHF: number;
  mauchly: { w: number; p: number } | null;
}

const apply = (row: readonly number[], c: Matrix): number[] => c.map((weights) => sum(weights.map((w, j) => w * row[j]!)));

/** Test of `ss` against scatter matrix `error` of d orthonormal contrasts. */
function withinTerm(ss: number, dfNum: number, error: Matrix, dfErr: number): WithinTerm | null {
  const d = error.length;
  const sse = sum(error.map((row, i) => row[i]!));
  // Rounding leaves a trace of error even when every subject changes alike.
  if (!(sse > (ss + sse) * 1e-20) || dfErr < 1) return null;
  const base = term(ss, dfNum * d, sse, dfErr * d);
  const gg = Math.min(1, sse ** 2 / (d * sum(error.flat().map((v) => v * v))));
  const room = dfErr - d * gg;
  const hf = room > 0 ? Math.min(1, Math.max(gg, ((dfErr + 1) * d * gg - 2) / (d * room))) : 1;
  const corrected = (e: number) => fUpper(base.f, base.df1 * e, base.df2 * e);
  return { ...base, gg, hf, pGG: corrected(gg), pHF: corrected(hf), mauchly: mauchly(error, dfErr) };
}

/** Mauchly's test that the differences between levels all vary alike. */
function mauchly(error: Matrix, df: number): { w: number; p: number } | null {
  const d = error.length;
  if (d < 2 || df < d) return null;
  // Determinant by elimination; the matrix is symmetric and not negative.
  const m = error.map((row) => [...row]);
  let logDet = 0;
  for (let i = 0; i < d; i += 1) {
    if (!(m[i]![i]! > 0)) return null;
    logDet += Math.log(m[i]![i]!);
    for (let r = i + 1; r < d; r += 1) {
      const factor = m[r]![i]! / m[i]![i]!;
      for (let c = i; c < d; c += 1) m[r]![c]! -= factor * m[i]![c]!;
    }
  }
  const logW = logDet - d * Math.log(sum(error.map((row, i) => row[i]!)) / d);
  const rho = 1 - (2 * d * d + d + 2) / (6 * d * df);
  // R writes 3p (levels) where the formula has 3d (contrasts); the P value is matched to R.
  const w2 = ((d + 2) * (d - 1) * (d - 2) * (2 * d ** 3 + 6 * d * d + 3 * (d + 1) + 2)) / (288 * (df * d * rho) ** 2);
  const z = -df * rho * logW;
  const f = (d * (d + 1)) / 2 - 1;
  const first = chiSquareUpper(z, f);
  return { w: Math.exp(logW), p: Math.min(1, first + w2 * (chiSquareUpper(z, f + 4) - first)) };
}

/** Scatter of rows around the mean of their own part. */
function scatter(parts: readonly (readonly (readonly number[])[])[]): Matrix {
  const d = parts[0]![0]!.length;
  const out: Matrix = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  for (const rows of parts) {
    const centre = Array.from({ length: d }, (_, j) => mean(rows.map((r) => r[j]!)));
    for (const r of rows) for (let i = 0; i < d; i += 1) for (let j = 0; j < d; j += 1) out[i]![j]! += (r[i]! - centre[i]!) * (r[j]! - centre[j]!);
  }
  return out;
}

const oneSample = (z: Matrix): WithinTerm | null =>
  withinTerm(z.length * sum(z[0]!.map((_, j) => mean(z.map((r) => r[j]!)) ** 2)), 1, scatter([z]), z.length - 1);

/** One-way repeated-measures ANOVA; every row is a subject with a value for each level. */
export function repeatedAnova(rows: readonly (readonly number[])[]): WithinTerm | null {
  const k = rows[0]?.length ?? 0;
  if (rows.length < 2 || k < 2) return null;
  const c = contrasts(k);
  return oneSample(rows.map((r) => apply(r, c)));
}

/** Two factors that both vary within the subject. Columns run over b within a. */
export function crossedAnova(rows: readonly (readonly number[])[], a: number, b: number): { a: WithinTerm | null; b: WithinTerm | null; interaction: WithinTerm | null } | null {
  if (rows.length < 2 || a < 2 || b < 2 || rows.some((r) => r.length !== a * b)) return null;
  const level = (k: number): Matrix => [new Array<number>(k).fill(1 / Math.sqrt(k))];
  const effect = (u: Matrix, v: Matrix) => {
    const c = u.flatMap((p) => v.map((q) => p.flatMap((x) => q.map((y) => x * y))));
    return oneSample(rows.map((r) => apply(r, c)));
  };
  return { a: effect(contrasts(a), level(b)), b: effect(level(a), contrasts(b)), interaction: effect(contrasts(a), contrasts(b)) };
}

export interface MixedAnova {
  /** Between the groups of subjects. */
  group: Term;
  /** Between the repeated measurements, type III (every group counts the same). */
  time: WithinTerm;
  interaction: WithinTerm;
}

/** Groups of subjects (parts), each subject measured at the same k occasions. */
export function mixedAnova(parts: readonly (readonly (readonly number[])[])[]): MixedAnova | null {
  const k = parts[0]?.[0]?.length ?? 0;
  const groups = parts.length;
  if (groups < 2 || k < 2 || parts.some((p) => !p.length || p.some((r) => r.length !== k))) return null;
  const N = sum(parts.map((p) => p.length));
  const dfErr = N - groups;
  if (dfErr < 1) return null;

  const averages = parts.map((p) => p.map((r) => mean(r)));
  const overall = mean(averages.flat());
  const between = sum(averages.map((v) => v.length * (mean(v) - overall) ** 2));
  const within = sum(averages.map((v) => sum(v.map((x) => (x - mean(v)) ** 2))));
  if (!(within > 0)) return null;

  const c = contrasts(k);
  const z = parts.map((p) => p.map((r) => apply(r, c)));
  const error = scatter(z);
  const centres = z.map((p) => c.map((_, j) => mean(p.map((r) => r[j]!))));
  const shrink = groups ** 2 / sum(parts.map((p) => 1 / p.length));
  const time = withinTerm(shrink * sum(c.map((_, j) => mean(centres.map((m) => m[j]!)) ** 2)), 1, error, dfErr);
  const interaction = withinTerm(sum(c.map((_, j) => {
    const middle = sum(centres.map((m, g) => parts[g]!.length * m[j]!)) / N;
    return sum(centres.map((m, g) => parts[g]!.length * (m[j]! - middle) ** 2));
  })), groups - 1, error, dfErr);
  return time && interaction && { group: term(between, groups - 1, within, dfErr), time, interaction };
}

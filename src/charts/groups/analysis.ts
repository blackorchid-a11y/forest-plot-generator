import type { Issue } from '@core/chart/contract';
import { crossedAnova, mixedAnova, repeatedAnova, type Term, twoWayAnova, type WithinTerm } from '@core/stats/anova';
import {
  brownForsythe, cohenD, type FTest, type MeanDifference, type Moments, momentsOf, oneWayAnova, pairedD, pairedT, studentT, welchAnova, welchT
} from '@core/stats/compare';
import {
  type Adjustment, adjust as adjustP, againstControl, allPairs, conover, dunn, dunnett, gamesHowell, nemenyi, type Pair, pooledT, tukey
} from '@core/stats/posthoc';
import { friedman, kruskalWallis, mannWhitney, pairDifferences, type ShiftTest, signedRank } from '@core/stats/ranks';
import { shapiroWilk } from '@core/stats/normality';
import type { GroupsData } from './data';
import { completeRows, type Pairing } from './pairing';
import type { GroupsSpec } from './spec';

// Chooses and runs the tests. Every estimate is the second group minus the
// first (or their ratio, second over first, for geometric means).

export type OverallId = 'anova' | 'welchAnova' | 'kruskal' | 'rmAnova' | 'friedman' | 'twoWay' | 'mixed' | 'crossed';
export type MethodId = 'welch' | 'student' | 'mannWhitney' | 'pairedT' | 'signedRank' | 'tukey' | 'gamesHowell' | 'dunnett' | 'pooledT' | 'dunn'
  | 'nemenyi' | 'conover';
/** Which of the two factors an effect belongs to. */
export type TermId = 'groups' | 'subgroups' | 'interaction';

export interface OverallTerm {
  term: TermId;
  statistic: number;
  /** χ² has one number of degrees of freedom, F has two. */
  df1: number;
  df2: number | null;
  p: number;
  /** Partial η² for F tests, ε² or Kendall's W for rank tests. */
  effect: number | null;
  /** Correction for repeated measures, when it applies. */
  epsilon: { gg: number; hf: number; used: 'gg' | 'hf' | 'none'; mauchly: number | null } | null;
}

export interface Comparison {
  /** Places in the list of cells. */
  a: number;
  b: number;
  difference: number | null;
  low: number | null;
  high: number | null;
  statistic: number;
  df: number | null;
  /** Adjusted for the number of comparisons as `adjust` says. */
  p: number;
  /** Hedges' g, d of the differences for paired t tests, or the rank-biserial correlation. */
  effect: { value: number; low: number | null; high: number | null } | null;
  /** Number of pairs, for paired tests. */
  pairs: number | null;
  exact: boolean;
  /** Are the changes within pairs normally distributed? */
  normality: { w: number; p: number } | null;
}

export interface Analysis {
  overall: { id: OverallId; terms: OverallTerm[] } | null;
  method: MethodId | null;
  /** The test for pairs of different subjects, when other chosen pairs are of the same ones. */
  unpaired: MethodId | null;
  /** 'none' also when there was only one comparison to make. */
  adjust: 'joint' | Adjustment;
  comparisons: Comparison[];
  /** Whether all comparisons are of the same subjects. */
  paired: boolean;
  /** Subjects used in, and left out of, tests that need complete data. */
  complete: { used: number; dropped: number } | null;
  /** Do the groups differ in spread? */
  spread: FTest | null;
}

export const noAnalysis = (): Analysis =>
  ({ overall: null, method: null, unpaired: null, adjust: 'none', comparisons: [], paired: false, complete: null, spread: null });

/** Cells to compare, as asked for in the settings. */
function choosePairs(data: GroupsData, spec: GroupsSpec): Pair[] {
  const { groups, subgroups, cells } = data;
  const width = subgroups.length;
  if (spec.compare === 'chosen') {
    const place = (c: { group: string; subgroup: string }) => cells.findIndex((x) => x.group === c.group && (width === 1 || x.subgroup === c.subgroup));
    const found = spec.pairs.map((p): Pair => [place(p.a), place(p.b)]).filter(([a, b]) => a >= 0 && b >= 0 && a !== b);
    return found.filter(([a, b], i) => found.findIndex(([c, d]) => (a === c && b === d) || (a === d && b === c)) === i);
  }
  const among = (names: readonly string[]): Pair[] => (spec.compare === 'control'
    ? againstControl(names.length, Math.max(0, names.indexOf(spec.control))) : allPairs(names.length));
  if (width === 1) return among(groups);
  return spec.within === 'subgroups'
    ? groups.flatMap((_, g) => among(subgroups).map(([a, b]): Pair => [g * width + a, g * width + b]))
    : subgroups.flatMap((_, s) => among(groups).map(([a, b]): Pair => [a * width + s, b * width + s]));
}

const plain = (term: TermId, t: Term): OverallTerm =>
  ({ term, statistic: t.f, df1: t.df1, df2: t.df2, p: t.p, effect: t.eta2, epsilon: null });

function corrected(term: TermId, t: WithinTerm | null, used: GroupsSpec['sphericity']): OverallTerm[] {
  if (!t) return [];
  if (t.mauchly === null && t.gg > 0.9999) return [plain(term, t)];
  const e = used === 'gg' ? t.gg : used === 'hf' ? t.hf : 1;
  return [{
    ...plain(term, t), df1: t.df1 * e, df2: t.df2 * e, p: used === 'gg' ? t.pGG : used === 'hf' ? t.pHF : t.p,
    epsilon: { gg: t.gg, hf: t.hf, used, mauchly: t.mauchly?.p ?? null }
  }];
}

/** Leaves out groups and subgroups without any values: a heading alone is not a group. */
export function analyse(data: GroupsData, pairing: Pairing, spec: GroupsSpec, geometric: boolean, issues: Issue[]): Analysis {
  const used = data.cells.filter((c) => c.values.length || c.typed);
  const groups = data.groups.filter((g) => used.some((c) => c.group === g));
  const subgroups = data.subgroups.filter((s) => used.some((c) => c.subgroup === s));
  if (groups.length === data.groups.length && subgroups.length === data.subgroups.length) return analyseFilled(data, pairing, spec, geometric, issues);
  const kept = data.cells.map((_, i) => i).filter((i) => groups.includes(data.cells[i]!.group) && subgroups.includes(data.cells[i]!.subgroup));
  const analysis = analyseFilled(
    { ...data, groups, subgroups, cells: kept.map((i) => data.cells[i]!) },
    { ...pairing, subjects: pairing.subjects.map((s) => ({ ...s, values: kept.map((i) => s.values[i]!) })) }, spec, geometric, issues
  );
  return { ...analysis, comparisons: analysis.comparisons.map((c) => ({ ...c, a: kept[c.a]!, b: kept[c.b]! })) };
}

function analyseFilled(data: GroupsData, pairing: Pairing, spec: GroupsSpec, geometric: boolean, issues: Issue[]): Analysis {
  const { cells, groups, subgroups } = data;
  if (spec.test === 'none' || cells.filter((c) => c.values.length || c.typed).length < 2) return noAnalysis();
  const f = geometric ? Math.log : (v: number) => v;
  const back = geometric ? Math.exp : (v: number) => v;
  const raw = spec.input !== 'summary';
  const samples = cells.map((c) => c.values.map((v) => f(v.value)));
  const moments: Moments[] = cells.map((c, i) => c.typed ?? momentsOf(samples[i]!));
  const width = subgroups.length;
  const clustered = width > 1;
  let rank = spec.test === 'rank';
  if (rank && !raw) {
    rank = false;
    issues.push({ severity: 'info', message: 'Rank tests need the individual values, so means are compared instead.' });
  }
  const missing = cells.filter((c) => c.typed && !(c.typed.n > 1 && c.typed.sd >= 0));
  if (missing.length) {
    issues.push({ severity: 'info', message: 'Groups need N and a spread to be tested.' });
    return noAnalysis();
  }

  const pairs = choosePairs(data, spec).filter(([a, b]) => moments[a]!.n > 0 && moments[b]!.n > 0);
  // A comparison is paired when its two cells differ in a factor that varies within subjects.
  const pairedPair = ([a, b]: Pair) => (Math.floor(a / width) === Math.floor(b / width) || pairing.groups) && (a % width === b % width || pairing.subgroups);
  const paired = pairs.length > 0 && pairs.every(pairedPair);
  const everyone = cells.map((_, i) => i);
  const several = clustered ? cells.length > 2 : groups.length > 2;
  const out: Analysis = { ...noAnalysis(), paired };
  if (raw && !paired) out.spread = brownForsythe(samples.filter((s) => s.length > 1));

  // Tests of all groups together.
  const subjects = pairing.subjects.map((s) => ({ ...s, values: s.values.map((v) => (v === null ? null : f(v))) }));
  const repeated = pairing.groups || pairing.subgroups;
  let rows: number[][] = [];
  let mse = NaN;
  let dfError = NaN;
  const setOverall = (id: OverallId, terms: OverallTerm[]) => { if (terms.length) out.overall = { id, terms }; };
  if (repeated && (!clustered || (pairing.groups && pairing.subgroups))) {
    rows = completeRows(subjects, everyone);
    out.complete = { used: rows.length, dropped: subjects.length - rows.length };
  }
  if (!clustered && several) {
    if (repeated && rank) {
      const t = friedman(rows);
      if (t) setOverall('friedman', [{ term: 'groups', statistic: t.chi2, df1: t.df, df2: null, p: t.p, effect: t.effect, epsilon: null }]);
    } else if (repeated) setOverall('rmAnova', corrected('groups', repeatedAnova(rows), spec.sphericity));
    else if (rank) {
      const t = kruskalWallis(samples);
      if (t) setOverall('kruskal', [{ term: 'groups', statistic: t.chi2, df1: t.df, df2: null, p: t.p, effect: t.effect, epsilon: null }]);
    } else if (spec.test === 'welch') {
      const t = welchAnova(moments);
      if (t) setOverall('welchAnova', [{ term: 'groups', statistic: t.f, df1: t.df1, df2: t.df2, p: t.p, effect: null, epsilon: null }]);
    } else {
      const t = oneWayAnova(moments);
      if (t) {
        setOverall('anova', [{ term: 'groups', statistic: t.f, df1: t.df1, df2: t.df2, p: t.p, effect: t.eta2, epsilon: null }]);
        mse = t.mse;
        dfError = t.df2;
      }
    }
  }
  if (clustered && groups.length > 1 && !rank) {
    if (pairing.groups && pairing.subgroups) {
      const t = crossedAnova(rows, groups.length, width);
      if (t) setOverall('crossed', [...corrected('groups', t.a, spec.sphericity), ...corrected('subgroups', t.b, spec.sphericity), ...corrected('interaction', t.interaction, spec.sphericity)]);
    } else if (repeated) {
      // One factor varies within subjects and splits nobody; the other makes the parts.
      const parts = pairing.groups
        ? subgroups.map((_, s) => groups.map((__, g) => g * width + s))
        : groups.map((_, g) => subgroups.map((__, s) => g * width + s));
      const complete = parts.map((own) => completeRows(subjects, own));
      const used = complete.reduce((n, p) => n + p.length, 0);
      out.complete = { used, dropped: subjects.length - used };
      const t = mixedAnova(complete);
      const [between, within]: TermId[] = pairing.groups ? ['subgroups', 'groups'] : ['groups', 'subgroups'];
      if (t) {
        const terms = [plain(between!, t.group), ...corrected(within!, t.time, spec.sphericity), ...corrected('interaction', t.interaction, spec.sphericity)];
        setOverall('mixed', terms);
      }
    } else {
      const t = twoWayAnova(groups.map((_, g) => moments.slice(g * width, (g + 1) * width)), spec.sumOfSquares);
      if (t) {
        setOverall('twoWay', [plain('groups', t.a), plain('subgroups', t.b), plain('interaction', t.interaction)]);
        mse = t.mse;
        dfError = t.dfError;
      } else issues.push({ severity: 'info', message: 'A two-way analysis of variance needs values in every combination of group and subgroup.' });
    }
  } else if (clustered && !rank) {
    // One group cut into subgroups: the pooled error still comes from all of them.
    const t = oneWayAnova(moments);
    if (t) [mse, dfError] = [t.mse, t.df2];
  }

  if (!pairs.length) return out;

  // Which groups differ.
  const many = pairs.length > 1;
  const jointMethod: MethodId | null = clustered || !several ? null
    : repeated ? (rank ? 'nemenyi' : null)
      : rank ? null
        : spec.test === 'welch' ? (spec.compare === 'control' ? null : 'gamesHowell')
          : spec.compare === 'control' ? 'dunnett' : 'tukey';
  const joint = jointMethod !== null && (spec.adjust === 'joint' || (spec.adjust === 'auto' && spec.compare !== 'chosen'));
  const how: Adjustment = !many ? 'none' : spec.adjust === 'auto' || spec.adjust === 'joint' ? 'holm' : spec.adjust;
  out.adjust = joint ? 'joint' : how;
  const level = spec.level;
  // Bonferroni's intervals are widened to match; Holm's adjustment has none that is simple.
  const own = how === 'bonferroni' ? 1 - (1 - level) / pairs.length : level;

  const push = (pair: Pair, t: Partial<Comparison> & { p: number; statistic: number }, isDifference = true) => {
    const turn = (v: number | null | undefined) => (v === null || v === undefined ? null : isDifference ? back(v) : v);
    out.comparisons.push({
      a: pair[0], b: pair[1], df: null, effect: null, pairs: null, exact: false, normality: null, ...t, difference: turn(t.difference), low: turn(t.low), high: turn(t.high)
    });
  };
  const sizeOf = ([a, b]: Pair) => {
    const d = cohenD(moments[a]!, moments[b]!, many ? null : level);
    return d && { value: d.g, low: d.low === null ? null : d.low * d.unbias, high: d.high === null ? null : d.high * d.unbias };
  };

  const pairedTest = (pair: Pair): { n: number; test: Found | null; effect: Comparison['effect']; normality: Comparison['normality'] } => {
    // Three or more groups are all compared in the same, complete subjects.
    const both = several && !clustered ? rows.map((r) => [r[pair[0]]!, r[pair[1]]!]) : completeRows(subjects, pair);
    const d = pairDifferences(both.map((r) => r[1]!), both.map((r) => r[0]!));
    if (rank) {
      const test = rankResult(signedRank(d, own));
      const changed = d.filter((v) => v !== 0).length;
      return { n: d.length, test, normality: null, effect: test && { value: (4 * test.statistic) / (changed * (changed + 1)) - 1, low: null, high: null } };
    }
    const m = momentsOf(d);
    const e = pairedD(m, many ? null : level);
    return { n: d.length, test: meanResult(pairedT(m, own)), normality: shapiroWilk(d), effect: e && { value: e.d, low: e.low, high: e.high } };
  };
  const separate: MethodId = rank ? 'mannWhitney' : spec.test === 'pooled' ? 'student' : 'welch';
  const separateTest = ([a, b]: Pair): { test: Found | null; effect: Comparison['effect'] } => {
    const test = rank ? rankResult(mannWhitney(samples[b]!, samples[a]!, own)) : meanResult((separate === 'student' ? studentT : welchT)(moments[a]!, moments[b]!, own));
    // For ranks: how much more often a value of the second group is the larger one.
    const effect = test && (rank ? { value: (2 * test.statistic) / (samples[a]!.length * samples[b]!.length) - 1, low: null, high: null } : sizeOf([a, b]));
    return { test, effect };
  };

  // Chosen pairs can be of both kinds: before and after in one arm, and one arm against the other.
  if (!paired && pairs.some(pairedPair)) {
    out.method = rank ? 'signedRank' : 'pairedT';
    out.unpaired = separate;
    const tests = pairs.map((pair) => (pairedPair(pair) ? pairedTest(pair) : { ...separateTest(pair), n: null, normality: null }));
    const p = adjustP(tests.map((t) => t.test?.p ?? NaN), how);
    tests.forEach((t, i) => { if (t.test) push(pairs[i]!, { ...t.test, p: p[i]!, pairs: t.n, effect: t.effect, normality: t.normality }); });
    return out;
  }

  if (paired) {
    const usesRanksOfAll = several && !clustered && rank;
    if (usesRanksOfAll) {
      const t = friedman(rows);
      if (!t) return out;
      out.method = joint ? 'nemenyi' : 'conover';
      const tests = joint ? nemenyi(t, pairs) : conover(t, pairs, how);
      tests.forEach((c, i) => { if (c) push(pairs[i]!, { ...c, pairs: rows.length }); });
      return out;
    }
    out.method = rank ? 'signedRank' : 'pairedT';
    const tests = pairs.map(pairedTest);
    if (!out.complete && tests.length) out.complete = { used: tests[0]!.n, dropped: subjects.length - tests[0]!.n };
    const p = adjustP(tests.map((t) => t.test?.p ?? NaN), how);
    tests.forEach((t, i) => { if (t.test) push(pairs[i]!, { ...t.test, p: p[i]!, pairs: t.n, effect: t.effect, normality: t.normality }); });
    return out;
  }

  if (joint && jointMethod !== 'nemenyi') {
    out.method = jointMethod;
    const control = pairs[0]![0];
    const tests = jointMethod === 'dunnett' ? dunnett(moments, control, level)
      : jointMethod === 'gamesHowell' ? gamesHowell(moments, level, pairs) : tukey(moments, level, pairs);
    tests.forEach((t) => { if (t) push([t.a, t.b], { ...t, effect: sizeOf([t.a, t.b]) }); });
    return out;
  }
  if (rank && several && !clustered) {
    const t = kruskalWallis(samples);
    out.method = 'dunn';
    if (t) dunn(t, samples.map((s) => s.length), pairs, how).forEach((c, i) => push(pairs[i]!, c));
    return out;
  }
  if (!rank && spec.test !== 'welch' && several && !repeated) {
    out.method = 'pooledT';
    if (mse > 0) pooledT(moments, mse, dfError, pairs, how, level).forEach((c, i) => { if (c) push(pairs[i]!, { ...c, effect: sizeOf(pairs[i]!) }); });
    return out;
  }
  out.method = separate;
  const tests = pairs.map(separateTest);
  const p = adjustP(tests.map((t) => t.test?.p ?? NaN), how);
  tests.forEach((t, i) => { if (t.test) push(pairs[i]!, { ...t.test, p: p[i]!, effect: t.effect }); });
  return out;
}

type Found = { p: number; statistic: number } & Partial<Comparison>;

const meanResult = (t: MeanDifference | null): Found | null =>
  t && { p: t.p, statistic: t.t, df: t.df, difference: t.difference, low: t.low, high: t.high };

const rankResult = (t: ShiftTest | null): Found | null =>
  t && { p: t.p, statistic: t.statistic, difference: t.shift, low: t.low, high: t.high, exact: t.exact };

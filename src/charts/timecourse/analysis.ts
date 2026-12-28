import type { Issue } from '@core/chart/contract';
import { crossedAnova, mixedAnova, repeatedAnova, type Term, type WithinTerm } from '@core/stats/anova';
import { type MeanDifference, type Moments, momentsOf, oneWayAnova, pairedT, studentT, welchAnova, welchT } from '@core/stats/compare';
import { adjust } from '@core/stats/posthoc';
import { friedman, kruskalWallis, mannWhitney, pairDifferences, type RankAnova, type ShiftTest, signedRank } from '@core/stats/ranks';
import { sum } from '@core/stats/summary';
import { baselineOf, type TimeData } from './data';
import type { TimeSpec } from './spec';

// Tests along a time course. Differences are the later or second group minus
// the baseline, the control or the first group; ratios on a log axis.

export type TestId = 'welch' | 'student' | 'mannWhitney' | 'pairedT' | 'signedRank' | 'anova' | 'welchAnova' | 'kruskal' | 'rmAnova' | 'friedman';

export interface TestResult {
  id: TestId;
  statistic: number;
  df1: number | null;
  df2: number | null;
  /** Adjusted, when there are several tests. */
  p: number;
  raw: number;
  difference: number | null;
  low: number | null;
  high: number | null;
  exact: boolean;
}

export interface PointTest extends TestResult {
  time: number;
  /** The group it is about: the one compared with the control, or tested against its own baseline. Null for all groups together. */
  group: number | null;
  /** The group it is compared with. */
  against: number | null;
}

export type OverallId = 'mixed' | 'crossed' | 'oneGroup' | 'friedman';
export interface OverallTerm {
  term: 'group' | 'time' | 'interaction';
  statistic: number;
  df1: number;
  df2: number | null;
  p: number;
  effect: number;
  epsilon: { gg: number; hf: number; used: TimeSpec['sphericity']; mauchly: number | null } | null;
}

export interface Overall {
  id: OverallId;
  /** Empty when subjects with gaps stand in the way. */
  terms: OverallTerm[];
  used: number;
  incomplete: number;
}

export interface Area {
  /** One list per group. */
  values: number[][];
  moments: Moments[];
  /** Subjects without a first or last value. */
  dropped: number;
  /** Compared as ratios, as is usual for drug levels. */
  geometric: boolean;
  tests: (TestResult & { group: number | null; against: number | null })[];
}

export interface TimeAnalysis {
  between: PointTest[];
  within: PointTest[];
  overall: Overall | null;
  area: Area | null;
  paired: boolean;
}

export const noAnalysis = (): TimeAnalysis => ({ between: [], within: [], overall: null, area: null, paired: false });

/** What the values of some groups are compared with, at one time or for one number per subject. */
interface Samples {
  values: number[][];
  moments: Moments[];
  /** Subjects with a value in every group, for paired tests. */
  rows: number[][] | null;
}

type Raw = Omit<TestResult, 'raw'>;

const fromMeans = (id: TestId, t: MeanDifference | null): Raw | null =>
  t && { id, statistic: t.t, df1: t.df, df2: null, p: t.p, difference: t.difference, low: t.low, high: t.high, exact: false };
const fromRanks = (id: TestId, t: ShiftTest | null): Raw | null =>
  t && { id, statistic: t.statistic, df1: null, df2: null, p: t.p, difference: t.shift, low: t.low, high: t.high, exact: t.exact };
const fromF = (id: TestId, t: { f: number; df1: number; df2: number; p: number } | null): Raw | null =>
  t && { id, statistic: t.f, df1: t.df1, df2: t.df2, p: t.p, difference: null, low: null, high: null, exact: false };
const fromChi = (id: TestId, t: RankAnova | null): Raw | null =>
  t && { id, statistic: t.chi2, df1: t.df, df2: null, p: t.p, difference: null, low: null, high: null, exact: false };

const pairedTest = (d: readonly number[], rank: boolean, level: number): Raw | null =>
  (rank ? fromRanks('signedRank', signedRank(d, level)) : fromMeans('pairedT', pairedT(momentsOf(d), level)));

/** The second group against the first. */
function compareTwo({ values, moments, rows }: Samples, a: number, b: number, family: TimeSpec['test'], level: number): Raw | null {
  if (rows) return pairedTest(pairDifferences(rows.map((r) => r[b]!), rows.map((r) => r[a]!)), family === 'rank', level);
  if (family === 'rank') return fromRanks('mannWhitney', mannWhitney(values[b]!, values[a]!, level));
  return family === 'pooled' ? fromMeans('student', studentT(moments[a]!, moments[b]!, level)) : fromMeans('welch', welchT(moments[a]!, moments[b]!, level));
}

function compareAll({ values, moments, rows }: Samples, family: TimeSpec['test']): Raw | null {
  if (rows) {
    if (family === 'rank') return fromChi('friedman', friedman(rows));
    const t = repeatedAnova(rows);
    return t && fromF('rmAnova', { f: t.f, df1: t.df1 * t.gg, df2: t.df2 * t.gg, p: t.pGG });
  }
  if (family === 'rank') return fromChi('kruskal', kruskalWallis(values));
  return family === 'welch' ? fromF('welchAnova', welchAnova(moments)) : fromF('anova', oneWayAnova(moments));
}

/** Two groups, all groups together, or each group with the control. */
function compareGroups(samples: Samples, spec: TimeSpec, control: number): { group: number | null; against: number | null; test: Raw | null }[] {
  const count = samples.moments.length;
  if (count < 2) return [];
  if (count > 2 && spec.versus === 'all') return [{ group: null, against: null, test: compareAll(samples, spec.test) }];
  return samples.moments.flatMap((_, g) => (g === control ? [] : [{ group: g, against: control, test: compareTwo(samples, control, g, spec.test, spec.level) }]));
}

const withAdjustment = <T extends { test: Raw | null }>(found: readonly T[], how: TimeSpec['adjust'], back: (v: number) => number) => {
  const known = found.filter((f): f is T & { test: Raw } => f.test !== null && !Number.isNaN(f.test.p));
  const p = adjust(known.map((f) => f.test.p), how);
  const turn = (v: number | null) => (v === null ? null : back(v));
  return known.map(({ test, ...rest }, i) => ({
    ...rest, ...test, p: p[i]!, raw: test.p, difference: turn(test.difference), low: turn(test.low), high: turn(test.high)
  }));
};

export function analyseCourse(data: TimeData, original: TimeData, spec: TimeSpec, geometric: boolean, issues: Issue[]): TimeAnalysis {
  const out = noAnalysis();
  const { groups, course, subjects, typed } = data;
  const f = geometric ? Math.log : (v: number) => v;
  const back = geometric ? Math.exp : (v: number) => v;
  const base = baselineOf(data, spec);
  const times = course.times.map((_, t) => t);
  const changed = data !== original;
  if (spec.test === 'rank' && typed) {
    issues.push({ severity: 'info', message: 'Rank tests need the individual values, so means are compared instead.' });
    spec = { ...spec, test: 'welch' };
  }
  out.paired = data.crossover && spec.paired !== 'no' && groups.length > 1;
  const control = Math.max(0, groups.indexOf(spec.control));

  /** One number per subject, sorted into groups. */
  const collect = (pick: (s: TimeData['subjects'][number]) => number | null): Samples => {
    const values: number[][] = groups.map(() => []);
    const byId = new Map<string, (number | null)[]>();
    for (const s of subjects) {
      const v = pick(s);
      if (v === null) continue;
      values[s.group]!.push(v);
      if (!byId.has(s.id)) byId.set(s.id, groups.map(() => null));
      byId.get(s.id)![s.group] = v;
    }
    const rows = [...byId.values()].filter((r): r is number[] => r.every((v) => v !== null));
    return { values, moments: values.map(momentsOf), rows: out.paired ? rows : null };
  };

  if (spec.test !== 'none' && groups.length > 1) {
    const tested = times.filter((t) => t !== base || (spec.testBaseline && !changed));
    const found = tested.flatMap((time) => {
      const samples = typed ? { values: [], moments: typed.map((g) => g[time] ?? { n: 0, mean: NaN, sd: NaN }), rows: null }
        : collect((s) => (s.values[time] === null ? null : f(s.values[time]!)));
      return compareGroups(samples, spec, control).map((r) => ({ time, ...r }));
    });
    out.between = withAdjustment(found, spec.adjust, back);
  }

  if (spec.within && spec.test !== 'none' && times.length > 1) {
    if (!data.followed) issues.push({ severity: 'info', message: 'Comparing each time with the baseline needs to know who is who: choose the column with the subjects.' });
    else {
      // Every group is a family of its own.
      out.within = groups.flatMap((_, group) => {
        const own = subjects.filter((s) => s.group === group && s.values[base] !== null);
        const found = times.filter((t) => t !== base).map((time) => {
          const both = own.filter((s) => s.values[time] !== null);
          const d = pairDifferences(both.map((s) => f(s.values[time]!)), both.map((s) => f(s.values[base]!)));
          return { time, group, against: null, test: pairedTest(d, spec.test === 'rank', spec.level) };
        });
        return withAdjustment(found, spec.adjust, back);
      });
    }
  }
  if (spec.overall && data.followed) out.overall = wholeCourse(data, spec, changed ? times.filter((t) => t !== base) : times, out.paired, f);
  if (spec.auc !== 'none' && !typed) out.area = areas(data, spec, base, geometric, collect, control, issues);
  return out;
}

function wholeCourse(data: TimeData, spec: TimeSpec, times: readonly number[], crossover: boolean, f: (v: number) => number): Overall | null {
  const { groups, subjects } = data;
  if (times.length < 2 || !subjects.length) return null;
  const rowOf = (s: TimeData['subjects'][number]) => times.map((t) => (s.values[t] === null ? null : f(s.values[t]!)));
  const isFull = (row: readonly (number | null)[]): row is number[] => row.every((v) => v !== null);
  let rows: (number | null)[][];
  if (crossover) {
    const byId = new Map<string, (number | null)[]>();
    for (const s of subjects) {
      if (!byId.has(s.id)) byId.set(s.id, new Array<null>(groups.length * times.length).fill(null));
      rowOf(s).forEach((v, i) => { byId.get(s.id)![s.group * times.length + i] = v; });
    }
    rows = [...byId.values()];
  } else rows = subjects.map(rowOf);
  const full = rows.filter(isFull);
  const single = groups.length === 1;
  const rank = spec.test === 'rank';
  // There is no rank version for groups and times together.
  if (rank && !single) return null;
  const out: Overall = { id: single ? (rank ? 'friedman' : 'oneGroup') : crossover ? 'crossed' : 'mixed', terms: [], used: full.length, incomplete: rows.length - full.length };
  if (out.incomplete && spec.missing === 'stop') return out;

  const plain = (term: OverallTerm['term'], t: Term): OverallTerm => ({ term, statistic: t.f, df1: t.df1, df2: t.df2, p: t.p, effect: t.eta2, epsilon: null });
  const corrected = (term: OverallTerm['term'], t: WithinTerm | null): OverallTerm[] => {
    if (!t) return [];
    if (t.mauchly === null && t.gg > 0.9999) return [plain(term, t)];
    const { sphericity: used } = spec;
    const e = used === 'gg' ? t.gg : used === 'hf' ? t.hf : 1;
    return [{
      ...plain(term, t), df1: t.df1 * e, df2: t.df2 * e, p: used === 'gg' ? t.pGG : used === 'hf' ? t.pHF : t.p,
      epsilon: { gg: t.gg, hf: t.hf, used, mauchly: t.mauchly?.p ?? null }
    }];
  };
  if (out.id === 'friedman') {
    const t = friedman(full);
    if (t) out.terms = [{ term: 'time', statistic: t.chi2, df1: t.df, df2: null, p: t.p, effect: t.effect, epsilon: null }];
  } else if (out.id === 'oneGroup') out.terms = corrected('time', repeatedAnova(full));
  else if (out.id === 'crossed') {
    const t = crossedAnova(full, groups.length, times.length);
    if (t) out.terms = [...corrected('group', t.a), ...corrected('time', t.b), ...corrected('interaction', t.interaction)];
  } else {
    const t = mixedAnova(groups.map((_, g) => rows.filter((row, i): row is number[] => subjects[i]!.group === g && isFull(row))));
    if (t) out.terms = [plain('group', t.group), ...corrected('time', t.time), ...corrected('interaction', t.interaction)];
  }
  return out.terms.length ? out : null;
}

/** Trapezoid rule. Gaps between two measurements are bridged by a straight line. */
export function areaUnder(at: readonly number[], values: readonly (number | null)[]): number | null {
  const known = at.map((x, i) => [x, values[i]!] as const).filter((p): p is readonly [number, number] => p[1] !== null && p[1] !== undefined);
  if (known.length < 2 || known[0]![0] !== at[0] || known.at(-1)![0] !== at.at(-1)) return null;
  return sum(known.slice(1).map(([x, y], i) => ((x - known[i]![0]) * (y + known[i]![1])) / 2));
}

function areas(
  data: TimeData, spec: TimeSpec, base: number, geometric: boolean, collect: (pick: (s: TimeData['subjects'][number]) => number | null) => Samples,
  control: number, issues: Issue[]
): Area | null {
  const { course, subjects, followed } = data;
  if (!followed) {
    issues.push({ severity: 'info', message: 'The area under the curve is worked out for each subject, so choose the column with the subjects.' });
    return null;
  }
  if (!course.measurable || course.times.length < 2) {
    issues.push({ severity: 'info', message: 'The area under the curve needs two or more times that are numbers, or names such as “Week 4”.' });
    return null;
  }
  const at = course.times.map((t) => t.at!);
  const length = at.at(-1)! - at[0]!;
  const areaOf = (s: TimeData['subjects'][number]) => {
    const area = areaUnder(at, s.values);
    const own = s.values[base] ?? null;
    return spec.auc === 'total' || area === null ? area : own === null ? null : area - own * length;
  };
  // An area above the baseline can be negative, so it has no logarithm.
  const ratio = geometric && spec.auc === 'total';
  const samples = collect(areaOf);
  const tested = ratio ? collect((s) => { const area = areaOf(s); return area === null ? null : Math.log(area); }) : samples;
  const tests = spec.test === 'none' ? [] : withAdjustment(compareGroups(tested, spec, control), spec.adjust, ratio ? Math.exp : (v) => v);
  return { values: samples.values, moments: samples.moments, dropped: subjects.filter((s) => areaOf(s) === null).length, geometric: ratio, tests };
}

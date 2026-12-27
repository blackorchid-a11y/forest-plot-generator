import { describe, expect, it } from 'vitest';
import type { PointTest } from '@charts/timecourse/analysis';
import { timeCompute, type TimeResult } from '@charts/timecourse/compute';
import { type TimeSpec, timeSpec } from '@charts/timecourse/spec';
import reference from '../reference/timecourse.json';
import { expectClose } from '../stats/close';
import { type Cells, tableOf } from '../support/figures';

const spec = (changes: object = {}): TimeSpec => timeSpec.read({ ...timeSpec.default(), ...changes });
const run = (roles: string[], rows: Cells, changes: object = {}): TimeResult => timeCompute(tableOf(roles, rows), spec(changes));
const LONG = ['group', 'id', 'time', 'value'];

interface Course { times: number[]; arms: (number | null)[][][] }
/** Subjects by time, as a long table. */
const long = ({ times, arms }: Course) => arms.flatMap((arm, g) => arm.flatMap((row, i) => row.map((v, t) => [`Arm ${g + 1}`, `${g + 1}-${i + 1}`, times[t]!, v])));
const course = (data: Course, changes: object = {}) => run(LONG, long(data), changes);

interface Expected { statistic: number; df?: number | object; df1?: number; df2?: number | object; raw: number; p?: number; difference?: number; low?: number; high?: number }
function same(found: readonly Omit<PointTest, 'time'>[], wanted: readonly Expected[], label: string) {
  expect(found.length, label).toBe(wanted.length);
  wanted.forEach((w, i) => {
    const f = found[i]!;
    const known = { statistic: f.statistic, df: f.df1, df1: f.df1, df2: f.df2, raw: f.raw, p: f.p, difference: f.difference, low: f.low, high: f.high };
    for (const [key, value] of Object.entries(w)) if (typeof value === 'number') expectClose(known[key as keyof typeof known]!, value, 1e-6, `${label} ${i} ${key}`);
  });
}

describe('time course: tests against R', () => {
  const { two, three, conc } = reference;

  it('compares two groups at each time, with Holm’s or Bonferroni’s adjustment', () => {
    same(course(two).analysis.between, two.welch, 'Welch');
    same(course(two, { test: 'pooled' }).analysis.between, two.student, 'Student');
    same(course(two, { test: 'rank' }).analysis.between, two.rank, 'Mann–Whitney');
    same(course(two, { testBaseline: true, adjust: 'bonferroni' }).analysis.between, two.withBaseline, 'with baseline');
  });

  it('compares changes from baseline', () => {
    same(course(two, { change: 'difference' }).analysis.between, two.difference, 'difference');
    same(course(two, { change: 'percent' }).analysis.between, two.percent, 'percent');
  });

  it('compares each time with the baseline within groups', () => {
    const t = course(two, { within: true }).analysis.within;
    const w = course(two, { within: true, test: 'rank' }).analysis.within;
    [0, 1].forEach((g) => {
      same(t.filter((x) => x.group === g), two.within[g]!, `paired t, arm ${g + 1}`);
      same(w.filter((x) => x.group === g), two.withinRank[g]!, `signed rank, arm ${g + 1}`);
    });
    same(course(two, { within: true, change: 'difference' }).analysis.within.filter((x) => x.group === 0), two.within[0]!, 'as changes');
  });

  it('compares three groups at once or with a control', () => {
    same(course(three).analysis.between, three.anova, 'ANOVA');
    same(course(three, { test: 'welch' }).analysis.between, three.welchAnova, 'Welch’s ANOVA');
    same(course(three, { test: 'rank' }).analysis.between, three.kruskal, 'Kruskal–Wallis');
    same(course(three, { versus: 'control' }).analysis.between, three.control, 'control');
  });

  it('tests the whole course of complete subjects', () => {
    const check = (data: Course, changes: object, wanted: typeof two.mixed) => {
      const { overall } = course(data, changes).analysis;
      expect(overall!.used).toBe(wanted.n);
      for (const term of ['group', 'time', 'interaction'] as const) {
        const found = overall!.terms.find((t) => t.term === term)!;
        expectClose(found.statistic, wanted[term].f, 1e-6, term);
        expectClose(found.p, wanted[term].p, 1e-6, term);
      }
    };
    check(two, {}, two.mixed);
    check(two, { change: 'difference' }, two.mixedChange);
    check(three, { missing: 'complete' }, three.mixed);
  });

  it('refuses the whole course when values are missing, and says what to do', () => {
    const { analysis, issues } = course(three);
    expect(analysis.overall).toMatchObject({ terms: [], incomplete: 5, used: 22 });
    expect(issues.at(-1)!.message).toMatch(/^5 of 27 subjects were not measured every time.*Leave out incomplete subjects/);
  });

  it('works out areas under the curve and compares them', () => {
    const total = course(two, { auc: 'total' }).analysis.area!;
    total.values.forEach((v, g) => v.forEach((x, i) => expectClose(x, two.areas[g]![i]!)));
    same(total.tests, [two.total], 'total');
    same(course(two, { auc: 'incremental' }).analysis.area!.tests, [two.incremental], 'above baseline');
    const gaps = course(three, { auc: 'total' }).analysis.area!;
    gaps.values.forEach((v, g) => {
      const wanted = three.areas[g]!.filter((x): x is number => typeof x === 'number');
      expect(v.length).toBe(wanted.length);
      v.forEach((x, i) => expectClose(x, wanted[i]!));
    });
    expect(gaps.dropped).toBe(3);
    same(gaps.tests, [three.total], 'three groups');
  });

  it('compares ratios on a logarithmic axis', () => {
    const r = course(conc, { y: { scale: 'log' }, auc: 'total' });
    same(r.analysis.between, conc.ratio, 'ratio');
    same(r.analysis.area!.tests, [conc.total], 'area');
    expect(r.analysis.area!.geometric).toBe(true);
  });
});

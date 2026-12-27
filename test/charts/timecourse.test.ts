import { describe, expect, it } from 'vitest';
import type { PointTest } from '@charts/timecourse/analysis';
import { spread } from '@charts/shared/room';
import { timecourse } from '@charts/timecourse';
import { timeCompute, type TimeResult } from '@charts/timecourse/compute';
import { timeRoles, type TimeSpec, timeSpec } from '@charts/timecourse/spec';
import { axisPlace, parseTime, readTimes } from '@charts/timecourse/times';
import { matchColumns } from '@core/data/table';
import { DEFAULT_STYLE } from '@core/style';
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

describe('time course: times', () => {
  it('reads numbers, units and words for the start', () => {
    expect(parseTime('12')).toEqual({ value: 12, unit: null });
    expect(parseTime('-0,5')!.value).toBe(-0.5);
    expect(parseTime('Baseline')!.value).toBe(0);
    for (const text of ['Week 4', '4 weeks', 'wk4', 'W4', 'semana 4']) expect(parseTime(text), text).toEqual({ value: 4, unit: 4 });
    for (const text of ['After surgery', '', 'Visit 2', '4 to 6']) expect(parseTime(text), text).toBeNull();
  });

  it('sorts by time when it can and counts in the largest unit', () => {
    const course = readTimes(['Week 12', 'Baseline', 'Week 4']);
    expect(course.times.map((t) => t.name)).toEqual(['Baseline', 'Week 4', 'Week 12']);
    expect(course).toMatchObject({ unit: 'Weeks', numeric: false, measurable: true });
    expect(readTimes(['Day 7', 'Week 2']).times.map((t) => t.at)).toEqual([1, 2]);
    expect(readTimes(['24', '0', '4'])).toMatchObject({ numeric: true, times: [{ name: '0' }, { name: '4' }, { name: '24' }] });
  });

  it('keeps the order of the table for other names', () => {
    const course = readTimes(['Screening', 'After surgery', 'Baseline']);
    expect(course.times.map((t) => t.name)).toEqual(['Screening', 'After surgery', 'Baseline']);
    expect(course.measurable).toBe(false);
  });

  it('finds the place of a typed time, also between two others', () => {
    const course = readTimes(['Baseline', 'Week 4', 'Week 12']);
    expect(axisPlace('week 8', course, false)).toBe(8);
    expect(axisPlace('8', course, true)).toBe(1.5);
    expect(axisPlace('week 12', course, true)).toBe(2);
    expect(axisPlace('week 50', course, true)).toBe(2.5);
    expect(axisPlace('discharge', course, true)).toBeNull();
    expect(axisPlace('Week 4', readTimes(['Screening', 'Week 4']), true)).toBe(1);
  });
});

describe('time course: reading the table', () => {
  const SHORT: Cells = [['A', 'p1', 0, 1], ['A', 'p1', 4, 3], ['A', 'p2', 0, 3], ['A', 'p2', 4, 7], ['B', 'p3', 0, 2], ['B', 'p3', 4, 2], ['B', 'p4', 0, 4], ['B', 'p4', 4, 5]];

  it('reads rows, columns and published means into the same figure', () => {
    const a = run(LONG, SHORT);
    const b = run(['group', 'id', 'value', 'value'], [['A', 'p1', 1, 3], ['A', 'p2', 3, 7], ['B', 'p3', 2, 2], ['B', 'p4', 4, 5]], { input: 'wide' });
    const c = run(['time', 'group', 'mean', 'sd', 'n'], a.cells.flatMap((row, g) => row.map((x, t) => [t * 4, 'AB'[g]!, x.moments!.mean, x.moments!.sd, x.n])), { input: 'summary' });
    for (const r of [b, c]) {
      expect(r.cells.map((row) => row.map((x) => x.shown!.value))).toEqual([[2, 5], [3, 3.5]]);
      expectClose(r.analysis.between[0]!.p, a.analysis.between[0]!.p);
    }
    expect(b.course.times.map((t) => t.name)).toEqual(['value 2', 'value 3']);
  });

  it('never takes numbered patients for a time', () => {
    const roles = timeRoles(spec({ input: 'wide' }));
    for (const id of ['Pt', 'Patient no.', 'ID']) {
      expect(matchColumns(['Arm', id, 'Baseline', 'Week 2'], [['A', '1', '10', '12'], ['B', '2', '9', '8']], roles).roles, id).toEqual(['group', 'id', 'value', 'value']);
    }
  });

  it('treats a group or subject column that was left blank as absent', () => {
    const r = run(LONG, [['', '', 0, 1], ['', '', 4, 3], ['', '', 4, 5]]);
    expect(r).toMatchObject({ groups: [''], followed: false, issues: [] });
    expect(r.cells[0]!.map((c) => c.n)).toEqual([1, 2]);
  });

  it('says which rows cannot be used, and why', () => {
    const messages = (r: TimeResult) => r.issues.map((i) => i.message);
    expect(messages(run(LONG, [['A', 'p1', 0, 1], ['A', 'p1', '', 2], ['', 'p2', 0, 3], ['A', 'p2', 0, 'x'], ['A', 'p1', 0, 2]]))).toEqual([
      'Row 2: has no time, so it is left out.', 'Row 3: has no group, so it is left out.', 'Row 4: “x” is not a number.',
      '1 subject has several values at one time. Their average is used.'
    ]);
    expect(messages(run(['time', 'mean', 'sd', 'n'], [[0, 1, 1, 9], [0, 2, 1, 9], [4, 2, '', '']], { input: 'summary' }))).toEqual([
      'Row 2: 0 is already in the table, so this row is left out.', '4: N and SD are needed for error bars and tests.'
    ]);
    expect(messages(run(LONG, SHORT, { periods: [{ from: 'later', to: '', label: 'Drug' }, { from: '4', to: '0', label: '' }, { from: '', to: '', label: '' }] }))).toEqual([
      'The shaded period “Drug” is not drawn: “later” is not a time on this axis.', 'A shaded period is not drawn, because it ends before it starts.'
    ]);
  });

  it('counts changes from the chosen baseline and leaves out who has none', () => {
    const r = run(LONG, [...SHORT, ['A', 'p5', 4, 9]], { change: 'difference' });
    expect(r.subjects.map((s) => s.values)).toEqual([[0, 2], [0, 4], [0, 0], [0, 1]]);
    expect(r.issues[0]!.message).toBe('1 subject has no baseline to count a change from and is left out.');
    expect(run(LONG, SHORT, { change: 'percent', baseline: '4' }).subjects[0]!.values[0]).toBeCloseTo(-200 / 3, 10);
    const alone = run(['group', 'time', 'value'], [['A', 0, 1], ['A', 4, 3]], { change: 'difference' });
    expect(alone.change).toBe('none');
    expect(alone.issues[0]!.message).toMatch(/need a column with the subjects/);
  });

  it('pairs groups in a crossover trial unless told not to', () => {
    const rows: Cells = ['A', 'B'].flatMap((g, k) => [1, 2, 3, 4, 5].flatMap((i) => [0, 4, 8].map((t) => [g, `p${i}`, t, i * 2 + k * t * (1 + i / 10) + ((i * t) % 3)])));
    expect(run(LONG, rows).analysis).toMatchObject({ paired: true, overall: { id: 'crossed' }, between: [{ id: 'pairedT' }, { id: 'pairedT' }] });
    expect(run(LONG, rows, { paired: 'no' }).analysis).toMatchObject({ paired: false, overall: { id: 'mixed' }, between: [{ id: 'welch' }, { id: 'welch' }] });
  });

  it('explains an empty table, and a table in another shape', () => {
    expect(run(LONG, []).empty).toMatch(/^Type or paste/);
    expect(run(['value', 'value'], [[1, 2]]).empty).toMatch(/A column for each time/);
    expect(run(LONG, SHORT, { groups: { order: [], styles: { A: { hidden: true }, B: { hidden: true } } } }).empty).toMatch(/^All groups are hidden/);
  });
});

describe('time course: words', () => {
  const words = (data: Course, changes: object = {}) => timecourse.describe(course(data, changes), spec(changes), { style: DEFAULT_STYLE });

  it('name the exact tests, corrections and missing subjects', () => {
    const { methods, legend, tables } = words(reference.three, { missing: 'complete', versus: 'control', auc: 'total', within: true });
    for (const part of ['mixed analysis of variance', 'Greenhouse–Geisser', '22 subjects with complete data and left out 5', 'Each group was compared with Arm 1 at each time with Welch’s t test',
      'Holm’s method (each group on its own)', 'trapezoidal rule', 'P < 0.05']) expect(methods).toContain(part);
    expect(legend).toContain('standard error');
    expect(legend).toContain('Arm 3 vs baseline (paired t test, Holm-adjusted)');
    expect(words(reference.three, { versus: 'control', markAll: true }).legend).toMatch(/\* Arm 2 vs Arm 1; † Arm 3 vs Arm 1/);
    expect(tables.map((t) => t.title)).toEqual([
      'Values over time', 'Whole course: mixed ANOVA', 'Groups at each time', 'Compared with baseline: Arm 1', 'Compared with baseline: Arm 2', 'Compared with baseline: Arm 3',
      'Area under the curve', 'Areas compared'
    ]);
  });

  it('say what a change is counted from', () => {
    const { tables, methods } = words(reference.two, { change: 'percent' });
    expect(tables[0]!.title).toBe('Change from baseline, %');
    expect(methods).toContain('percentage changes from each subject’s own value at baseline');
  });
});

describe('spread', () => {
  it('moves things apart as little as possible and within the limits', () => {
    expect(spread([10, 50], [10, 10], 0, 100)).toEqual([10, 50]);
    expect(spread([48, 50], [10, 10], 0, 100)).toEqual([44, 54]);
    expect(spread([99, 98, 97], [10, 10, 10], 0, 100)).toEqual([95, 85, 75]);
    expect(spread([1, 2], [10, 10], 0, 15)).toBeNull();
  });
});

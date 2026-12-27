import { describe, expect, it } from 'vitest';
import { groups } from '@charts/groups';
import { type GroupsResult, groupsCompute } from '@charts/groups/compute';
import type { GroupsSpec } from '@charts/groups/spec';
import { DEFAULT_STYLE } from '@core/style';
import anova from '../reference/anova.json';
import compare from '../reference/compare.json';
import posthoc from '../reference/posthoc.json';
import { expectClose } from '../stats/close';
import { type Cells, drawChart, tableOf } from '../support/figures';

const spec = (changes: object = {}): GroupsSpec => groups.spec.read({ ...groups.spec.default(), ...changes });
const run = (roles: string[], rows: Cells, changes: object = {}): GroupsResult => groupsCompute(tableOf(roles, rows), spec(changes));
/** Lists of values as a long table. */
const long = (lists: readonly (readonly number[])[]) => lists.flatMap((values, g) => values.map((v) => [`G${g + 1}`, v]));
const text = (r: GroupsResult, changes: object = {}) => groups.describe(r, spec(changes), { style: DEFAULT_STYLE });
const LONG = ['group', 'value'];

describe('groups: reading the table', () => {
  it('reads values, one column per group, and published means into the same groups', () => {
    const a = run(LONG, [['A', 1], ['B', 4], ['A', 3], ['B', 6]]);
    const b = run(['value', 'value'], [[1, 4], [3, 6]], { input: 'wide' });
    expect(a.cells.map((c) => c.values.map((v) => v.value))).toEqual([[1, 3], [4, 6]]);
    expect(b.cells.map((c) => c.values.map((v) => v.value))).toEqual([[1, 3], [4, 6]]);
    expect(b.groups).toEqual(['value 0', 'value 1']);
    const c = run(['group', 'mean', 'sd', 'n'], [['A', 2, Math.SQRT2, 2], ['B', 5, Math.SQRT2, 2]], { input: 'summary' });
    expectClose(c.analysis.comparisons[0]!.p, a.analysis.comparisons[0]!.p);
    expectClose(c.analysis.comparisons[0]!.p, b.analysis.comparisons[0]!.p);
  });

  it('works SDs out from a standard error or a confidence interval', () => {
    const values = compare.two.small.x;
    const { mean, sd } = run(LONG, values.map((v) => ['A', v])).cells[0]!.moments!;
    const { low, high } = run(LONG, values.map((v) => ['A', v])).cells[0]!.interval!;
    const n = values.length;
    expectClose(run(['group', 'mean', 'sem', 'n'], [['A', mean, sd / Math.sqrt(n), n]], { input: 'summary', spread: 'sem' }).cells[0]!.moments!.sd, sd);
    expectClose(run(['group', 'mean', 'low', 'high', 'n'], [['A', mean, low, high, n]], { input: 'summary', spread: 'ci' }).cells[0]!.moments!.sd, sd);
  });

  it('says which rows cannot be used, and why', () => {
    expect(run(LONG, [['A', 1], ['A', 2], ['', 3], ['B', 'x'], ['B', '<5'], ['B', '']]).issues.map((i) => i.message)).toEqual([
      'Row 3: has no group, so it is left out.', 'Row 4: “x” is not a number.', 'Row 5: “<5” is a limit and not a value, so it is left out.'
    ]);
    expect(run(['group', 'mean', 'sd', 'n'], [['A', 1, -2, 4], ['A', 3, 1, 4], ['B', '', 1, 5], ['C', 2, 1, 2.5]], { input: 'summary' }).issues.map((i) => i.message))
      .toEqual([
        'Row 1: SD cannot be below 0.', 'Row 2: A is already in the table, so this row is left out.', 'Row 3: has no mean.',
        'Row 4: N has to be a whole number of 1 or more.', 'Groups need N and a spread to be tested.', 'A; C: N and SD are needed for error bars and tests.'
      ]);
    expect(run(LONG, [['A', 0], ['A', 5], ['A', 6]], { y: { scale: 'log' } }).issues[0]!.message)
      .toBe('Row 1: 0 cannot be shown on a logarithmic axis, so it is left out.');
  });

  it('explains an empty table, and a table in another shape', () => {
    expect(run(LONG, []).empty).toMatch(/^Type or paste/);
    expect(run(['value', 'value'], [[1, 2]]).empty).toMatch(/A column for each group/);
    expect(run(LONG, [['A', 'x']]).empty).toMatch(/^No row has/);
  });

  it('leaves hidden groups out of the tests and keeps the wanted order', () => {
    const rows = long(compare.many.a.groups);
    const r = run(LONG, rows, { groups: { order: ['G3', 'G1'], styles: { G2: { hidden: true }, G4: { hidden: true } } } });
    expect(r.groups).toEqual(['G3', 'G1']);
    expect(r.allGroups).toHaveLength(4);
    expect(r.analysis.method).toBe('welch');
  });

  it('falls back to what the data allow', () => {
    const r = run(['group', 'mean', 'sd', 'n'], [['A', 1, 1, 5], ['B', 2, 1, 5]], { input: 'summary', display: 'box', centre: 'medianIqr', test: 'rank' });
    expect([r.display, r.centre, r.analysis.method]).toEqual(['bar', 'meanSd', 'welch']);
    expect(run(LONG, [['A', 1], ['A', 2], ['B', 3]], { display: 'lines' }).display).toBe('dots');
  });
});

describe('groups: what is shown', () => {
  const values = [2, 4, 4, 5, 7, 9, 30];
  const cell = (changes: object) => run(LONG, values.map((v) => ['A', v]), changes).cells[0]!;
  it('gives the centre and error bars that were asked for', () => {
    const { mean, sd } = cell({}).moments!;
    const sem = sd / Math.sqrt(7);
    expect(cell({ centre: 'meanSd' }).shown).toEqual({ value: mean, low: mean - sd, high: mean + sd });
    expectClose(cell({ centre: 'meanSem' }).shown!.high!, mean + sem);
    expectClose(cell({ centre: 'meanCi' }).shown!.high!, mean + 2.446911851 * sem);
    expect(cell({ centre: 'medianIqr' }).shown).toEqual({ value: 5, low: 4, high: 8 });
    expect(cell({ centre: 'medianRange' }).shown).toEqual({ value: 5, low: 2, high: 30 });
    expect(cell({ centre: 'mean' }).shown).toEqual({ value: mean, low: null, high: null });
  });
  it('draws whiskers in three ways', () => {
    expect(cell({ display: 'box' }).box).toMatchObject({ low: 2, q1: 4, median: 5, q3: 8, high: 9, outliers: [30] });
    expect(cell({ display: 'box', whiskers: 'range' }).box).toMatchObject({ low: 2, high: 30, outliers: [] });
    // quantile(x, c(.05, .95)) in R.
    const p5 = cell({ display: 'box', whiskers: 'p5' }).box!;
    expectClose(p5.low, 2.6);
    expectClose(p5.high, 23.7);
    expect(p5.outliers).toEqual([2, 30]);
  });
  it('uses logarithms on a log axis, unless told not to', () => {
    const rows = [['A', 1], ['A', 10], ['A', 100]];
    const y = { scale: 'log' };
    expectClose(run(LONG, rows, { y, centre: 'mean' }).cells[0]!.shown!.value, 10);
    expectClose(run(LONG, rows, { y, centre: 'mean', geometric: false }).cells[0]!.shown!.value, 37);
  });
  it('cuts violins at the data or lets them taper off, and shows few values as dots', () => {
    const cut = cell({ display: 'violin' }).violin!;
    expect([cut.at[0], cut.at.at(-1)]).toEqual([2, 30]);
    expect(cell({ display: 'violin', trim: false }).violin!.at[0]).toBeCloseTo(2 - 3 * cut.bandwidth, 9);
    expect(cell({ display: 'violin', smoothing: 2 }).violin!.bandwidth).toBeCloseTo(2 * cut.bandwidth, 9);
    expect(run(LONG, [['A', 1], ['A', 2]], { display: 'violin' }).issues.map((i) => i.message).join()).toMatch(/too few different values/);
  });
});

describe('groups: choosing and running tests', () => {
  const two = compare.two.small;
  it('compares two groups with Welch, and the others on request', () => {
    // Reference is x − y; ours is the second group minus the first.
    const rows = long([two.x, two.y]);
    const ref = two.tests[0]!;
    const first = (changes: object = {}) => run(LONG, rows, changes).analysis.comparisons[0]!;
    expect(run(LONG, rows).analysis).toMatchObject({ method: 'welch', overall: null, adjust: 'none' });
    expectClose(first().p, ref.welch.p);
    expectClose(first().low!, -ref.welch.high);
    expectClose(first().effect!.value, -ref.g);
    expectClose(first({ test: 'pooled' }).p, ref.student.p);
    expectClose(first({ test: 'rank' }).p, ref.rank.p);
    expectClose(first({ test: 'rank' }).difference!, -ref.rank.shift);
    expect(first({ test: 'rank' }).exact).toBe(true);
    expect(run(LONG, rows, { test: 'none' }).analysis.comparisons).toEqual([]);
  });

  it('goes from ANOVA to Tukey, Dunnett, Games–Howell, Dunn or adjusted t tests', () => {
    const ref = posthoc.oneWay.unequal;
    const rows = long(Object.values(ref.groups));
    const p = (changes: object) => run(LONG, rows, changes).analysis.comparisons.map((c) => c.p);
    const close = (found: number[], wanted: number[], tolerance = 1e-6) => {
      expect(found).toHaveLength(wanted.length);
      found.forEach((v, i) => expectClose(v, wanted[i]!, tolerance, `pair ${i}`));
    };
    expect(run(LONG, rows).analysis).toMatchObject({ overall: { id: 'anova' }, method: 'tukey', adjust: 'joint' });
    close(p({}), ref.tukey.map((t) => t[3]!));
    close(p({ compare: 'control' }), ref.dunnett.p);
    close(p({ test: 'welch' }), ref.games.map((t) => t[3]!), 1e-4);
    close(p({ test: 'rank' }), ref.dunnHolm);
    close(p({ test: 'rank', adjust: 'bonferroni' }), ref.dunnBonferroni);
    close(p({ adjust: 'holm' }), ref.pooledHolm);
    close(p({ adjust: 'none' }), ref.pooled);
    close(p({ test: 'welch', adjust: 'bonferroni' }), ref.welchBonferroni);
  });

  it('compares only the chosen pairs, once each', () => {
    const cell = (group: string) => ({ group, subgroup: '' });
    const pairs = [{ a: cell('G1'), b: cell('G3') }, { a: cell('G3'), b: cell('G1') }, { a: cell('G2'), b: cell('gone') }, { a: cell('G2'), b: cell('G4') }];
    const { analysis } = run(LONG, long(compare.many.a.groups), { compare: 'chosen', pairs });
    expect(analysis.comparisons.map((c) => [c.a, c.b])).toEqual([[0, 2], [1, 3]]);
    expect(analysis).toMatchObject({ method: 'pooledT', adjust: 'holm' });
  });

  it('pairs values by subject, and notices pairs by itself', () => {
    const ref = compare.paired.plain;
    const rows = ref.x.flatMap((x, i) => [['Before', x, `P${i}`], ['After', ref.y[i]!, `P${i}`]]);
    const roles = [...LONG, 'id'];
    const r = run(roles, rows);
    expect(r.analysis).toMatchObject({ method: 'pairedT', paired: true });
    expectClose(r.analysis.comparisons[0]!.p, ref.t.p);
    expectClose(r.analysis.comparisons[0]!.effect!.value, -ref.dz);
    expectClose(run(roles, rows, { test: 'rank' }).analysis.comparisons[0]!.p, ref.rank.p);
    expect(run(roles, rows, { paired: 'no' }).analysis.method).toBe('welch');
    expect(run(roles, rows.map(([g, v], i) => [g!, v!, `other ${i}`])).analysis.method).toBe('welch');
    // Rows of a wide table are subjects only when the user says so, or draws lines.
    const wide = ref.x.map((x, i) => [x, ref.y[i]!]);
    expect(run(['value', 'value'], wide, { input: 'wide' }).analysis.method).toBe('welch');
    expect(run(['value', 'value'], wide, { input: 'wide', paired: 'yes' }).analysis.method).toBe('pairedT');
  });

  it('does not count a heading without values as a group', () => {
    const [control, a, b] = [[10, 12, 9, 14, 11, 13], [13, 15, 12, 17, 13, 16], [15, 14, 18, 17, 13, 19]];
    const rows = control!.map((v, i) => ['', v, a![i]!, b![i]!]);
    const four = run(['value', 'value', 'value', 'value'], rows, { input: 'wide' });
    const term = four.analysis.overall!.terms[0]!;
    expect([term.df1, term.df2]).toEqual([2, 15]);
    expect(term.statistic).toBeCloseTo(7.19, 2);
    expect(four.analysis.comparisons.map((c) => [c.a, c.b])).toEqual([[1, 2], [1, 3], [2, 3]]);
    expect(four.analysis.comparisons.map((c) => c.p)).toEqual([expect.closeTo(0.078, 3), expect.closeTo(0.005, 3), expect.closeTo(0.37, 2)]);
    expect(run(['value', 'value', 'value'], control!.map((v, i) => [v, a![i]!, '']), { input: 'wide' }).analysis.method).toBe('welch');
    expect(run(['value', 'value', 'value', 'value'], rows, { input: 'wide', test: 'rank' }).analysis.overall!.id).toBe('kruskal');
  });

  it('pairs each chosen pair on its own', () => {
    const drug = [[20, 18], [25, 22], [31, 29], [36, 33], [41, 38], [46, 44]];
    const placebo = [[21, 21], [26, 27], [30, 30], [35, 36], [42, 41], [47, 48]];
    const rows = [...drug, ...placebo].flatMap(([pre, post], i) => [[i < 6 ? 'Drug' : 'Placebo', pre!, i, 'Pre'], [i < 6 ? 'Drug' : 'Placebo', post!, i, 'Post']]);
    const cell = (group: string, subgroup: string) => ({ group, subgroup });
    const pairs = [{ a: cell('Drug', 'Pre'), b: cell('Drug', 'Post') }, { a: cell('Drug', 'Post'), b: cell('Placebo', 'Post') }];
    const r = run([...LONG, 'id', 'subgroup'], rows, { compare: 'chosen', pairs, adjust: 'none' });
    expect(r.analysis).toMatchObject({ method: 'pairedT', unpaired: 'welch' });
    expect(r.analysis.comparisons.map((c) => c.pairs)).toEqual([6, null]);
    expect(r.analysis.comparisons[0]!.p).toBeCloseTo(0.0001, 4);
    expect(text(r, { compare: 'chosen', pairs, adjust: 'none' }).methods).toContain('Pairs of different subjects were compared with Welch’s t test');
  });

  it('warns about several values per subject and about reused numbers', () => {
    const roles = [...LONG, 'id'];
    expect(run(roles, [['A', 1, 1], ['A', 2, 1], ['A', 4, 2], ['B', 3, 3], ['B', 4, 3], ['B', 6, 4]]).issues.map((i) => i.message).join()).toContain('several values in one group');
    expect(run(roles, [['A', 1, 1], ['A', 2, 2], ['B', 3, 1], ['B', 5, 2]]).issues.map((i) => i.message).join()).toContain('different people with the same number');
  });

  it('uses only complete subjects in repeated measures, and says how many were left out', () => {
    const ref = anova.repeated.three;
    const roles = ['id', ...ref.rows[0]!.map(() => 'value')];
    const rows = [...ref.rows.map((r, i) => [`P${i}`, ...r]), ['late', 12, 13, '']];
    const r = run(roles, rows, { input: 'wide' });
    const term = r.analysis.overall!.terms[0]!;
    expect(r.analysis.overall!.id).toBe('rmAnova');
    expectClose(term.p, ref.pGG);
    expectClose(run(roles, rows, { input: 'wide', sphericity: 'hf' }).analysis.overall!.terms[0]!.p, ref.pHF);
    expectClose(run(roles, rows, { input: 'wide', sphericity: 'none' }).analysis.overall!.terms[0]!.p, ref.p);
    expect(r.analysis.complete).toEqual({ used: ref.rows.length, dropped: 1 });
    expect(r.issues.map((i) => i.message)).toContain('1 subject was not measured every time and is left out of the paired tests.');
    const friedman = posthoc.friedman.plain;
    const ranks = run(friedman.rows[0]!.map(() => 'value'), friedman.rows, { input: 'wide', paired: 'yes', test: 'rank' });
    expectClose(ranks.analysis.overall!.terms[0]!.p, friedman.p);
    ranks.analysis.comparisons.forEach((c, i) => expectClose(c.p, friedman.nemenyi[i]!));
  });

  it('analyses two factors, between and within subjects', () => {
    const ref = anova.twoWay.unbalanced;
    const roles = [...LONG, 'subgroup'];
    const rows = ref.cells.flatMap((row, g) => row.flatMap((values, s) => values.map((v) => [`G${g}`, v, `S${s}`])));
    const p = (changes: object = {}) => run(roles, rows, changes).analysis.overall!.terms.map((t) => t.p);
    [ref.III.a.p, ref.III.b.p, ref.III.ab.p].forEach((v, i) => expectClose(p()[i]!, v));
    expectClose(p({ sumOfSquares: 2 })[0]!, ref.II.a.p);
    const inside = run(roles, rows).analysis;
    expect(inside.comparisons).toHaveLength(9);
    expect(inside.comparisons[0]).toMatchObject({ a: 0, b: 1, df: ref.dfError });
    expect(run(roles, rows, { within: 'groups' }).analysis.comparisons[0]).toMatchObject({ a: 0, b: 3 });

    const mixed = anova.mixed.unbalanced;
    const repeated = mixed.parts.flatMap((part, g) => part.flatMap((subject, i) => subject.map((v, t) => [`T${t}`, v, `Arm ${g}`, `P${g}-${i}`])));
    const m = run([...roles, 'id'], repeated.sort((a, b) => String(a[0]).localeCompare(String(b[0])))).analysis.overall!;
    expect(m.id).toBe('mixed');
    expect(m.terms.map((t) => t.term)).toEqual(['subgroups', 'groups', 'interaction']);
    [mixed.group.p, mixed.time.pGG, mixed.interaction.pGG].forEach((v, i) => expectClose(m.terms[i]!.p, v));
  });

  it('gives ratios of geometric means on a log axis', () => {
    const y = { scale: 'log' };
    const rows = [['A', 1], ['A', 10], ['A', 100], ['B', 10], ['B', 100], ['B', 1000]];
    const { comparisons } = run(LONG, rows, { y }).analysis;
    expectClose(comparisons[0]!.difference!, 10);
    expect(text(run(LONG, rows, { y }), { y }).tables[1]!.columns[1]).toBe('Ratio of geometric means (95% CI)');
  });
});

describe('groups: texts', () => {
  it('describes the example with every number and a complete legend', () => {
    const ref = posthoc.oneWay.equal;
    const d = text(run(LONG, long(Object.values(ref.groups)), { bracketLabel: 'stars' }), { bracketLabel: 'stars' });
    expect(d.tables.map((t) => t.title)).toEqual(['Groups', 'One-way ANOVA', 'Comparisons', 'Checks']);
    expect(d.methods).toContain('one-way analysis of variance (ANOVA)');
    expect(d.methods).toContain('Tukey’s test');
    expect(d.legend).toContain('Bars and error bars show the mean and standard deviation.');
    expect(d.legend).toContain('\\* P < 0.05; \\*\\* P < 0.01');
    expect(d.alt).toMatch(/^Bar chart/);
  });
  it('names box and whisker definitions, pairs and journal style', () => {
    const numbers = { ...DEFAULT_STYLE.numbers, decimalMark: ',' as const, leadingZeroP: true };
    const settings = spec({ display: 'box', whiskers: 'p5', bracketLabel: 'stars' });
    const r = groupsCompute(tableOf(LONG, long(compare.many.a.groups)), settings);
    const d = groups.describe(r, settings, { style: { ...DEFAULT_STYLE, numbers } });
    expect(d.legend).toContain('whiskers the 5th and 95th percentiles');
    expect(d.legend).toContain('* P < 0,05');
    expect(d.methods).toContain('P < 0,05');
  });
});

describe('groups: editing in the figure', () => {
  it('renames groups and subgroups, and a blank or original name resets them', () => {
    const named = groups.editText!(spec(), 'series:A', 'Control');
    expect(named.groups.styles.A!.label).toBe('Control');
    const sub = groups.editText!(spec(), 'sub:Men', 'Male');
    expect(sub.subgroups.styles.Men!.label).toBe('Male');
    expect(groups.editText!(sub, 'sub:Men', 'Men').subgroups.styles.Men?.label ?? '').toBe('');
  });
  it('keeps the analysis when another gallery entry takes over', () => {
    const adopted = groups.adopt!({ type: 'groups', spec: spec({ display: 'box', test: 'rank', input: 'wide' }) } as never);
    expect(adopted).toMatchObject({ test: 'rank', input: 'wide' });
    expect(adopted).not.toHaveProperty('display');
  });
});

describe('groups: warnings in the figure', () => {
  const rows = long([[10, 11, 12], [13, 14, 12]]);
  it('warns when bars are cut off below', () => {
    expect(drawChart('groups', { y: { min: 8 } }, LONG, rows).warnings.join()).toMatch(/does not start at 0/);
    expect(drawChart('groups', { y: { scale: 'log' } }, LONG, rows).warnings.join()).toMatch(/logarithmic axis/);
    expect(drawChart('groups', {}, LONG, rows).warnings).toEqual([]);
  });
});

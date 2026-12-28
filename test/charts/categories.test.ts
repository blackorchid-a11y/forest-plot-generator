import { describe, expect, it } from 'vitest';
import { categories } from '@charts/categories';
import { stackStart } from '@charts/categories/bars';
import { diverging, ramp } from '@charts/categories/colours';
import { categoriesCompute, type CategoriesResult } from '@charts/categories/compute';
import type { CategoriesSpec } from '@charts/categories/spec';
import { collectText } from '@core/scene/bounds';
import { contrast, DEFAULT_STYLE, inkOn } from '@core/style';
import { plainText } from '@core/text/rich';
import reference from '../reference/contingency.json';
import { expectClose } from '../stats/close';
import { drawChart, expectClean, random, tableOf } from '../support/figures';

const spec = (changes: object = {}): CategoriesSpec => categories.spec.read({ ...categories.spec.default(), ...changes });
const compute = (roles: string[], rows: (string | number)[][], changes: object = {}) => categoriesCompute(tableOf(roles, rows), spec(changes));
const texts = (scene: ReturnType<typeof drawChart>['scene']) => collectText(scene.nodes, 'arimo').map((t) => plainText(t.node.text));

/** Improved/not improved in two arms, once in every way it can be typed. */
const TRIAL = reference.tables.trial.table;
const NAMES = ['Improved', 'Not improved'];
const ARMS = ['Drug', 'Placebo'];
const long = NAMES.flatMap((c, i) => ARMS.map((g, j) => [c, g, TRIAL[i]![j]!] as [string, string, number]));
const raw = long.flatMap(([c, g, n]) => Array.from({ length: n }, () => [c, g]));

describe('categories: reading the table', () => {
  it('gives the same result for every way of writing the data down', () => {
    const results = [
      compute(['category', 'group'], raw, { input: 'raw' }),
      compute(['category', 'group', 'count'], long, { input: 'counts' }),
      categoriesCompute(tableOf(['label', 'count', 'count'], NAMES.map((c, i) => [c, ...TRIAL[i]!])), spec({ input: 'table' }))
    ];
    for (const r of results) {
      expect(r.cells.map((row) => row.map((c) => c.count))).toEqual(TRIAL);
      expect(r.groupTotals).toEqual([100, 100]);
      expectClose(r.tests[0]!.outcome!.p, reference.tables.trial.chi.p);
      expect(r.event).toBe('Improved');
    }
    const events = compute(['label', 'group', 'events', 'n'], [['', 'Drug', TRIAL[0]![0]!, 100], ['', 'Placebo', TRIAL[0]![1]!, 100]], { input: 'events' });
    expectClose(events.tests[0]!.outcome!.p, reference.tables.trial.chi.p);
    const [difference, low, high] = reference.tables.trial.rd as [number, number, number];
    // The first group is the reference here, so the sign turns round.
    expectClose(events.effects[0]!.difference.value, -difference);
    expectClose(events.effects[0]!.difference.low, -high);
    expectClose(events.effects[0]!.difference.high, -low);
  });

  it('turns a table on its side when the columns are categories', () => {
    const r = categoriesCompute(tableOf(['label', 'count', 'count', 'count'], [['A', 1, 2, 3], ['B', 4, 5, 6]]), spec({ input: 'table', transposed: true }));
    expect(r.groups).toEqual(['A', 'B']);
    expect(r.cells.map((row) => row.map((c) => c.count))).toEqual([[1, 4], [2, 5], [3, 6]]);
  });

  it('follows patients through two and three occasions', () => {
    const square = reference.tables.trial;
    const pairs = square.table.flatMap((row, i) => row.flatMap((n, j) => Array.from({ length: n }, () => [NAMES[i]!, NAMES[j]!] as const)));
    const rows = pairs.flatMap(([before, after], i) => [[before, 'Before', `P${i}`], [after, 'After', `P${i}`]]);
    const r = compute(['category', 'group', 'id'], rows, { input: 'raw' });
    expect(r.paired).toBe(true);
    expect(r.effects).toEqual([]);
    expectClose(r.tests[0]!.outcome!.p, square.mcnemar.p);
    expectClose(compute(['category', 'group', 'id'], rows, { input: 'raw', test: 'mcnemarExact' }).tests[0]!.outcome!.p, square.mcnemarExact);
    const table = categoriesCompute(tableOf(['label', 'count', 'count'], [['yes', 40, 7], ['no', 19, 30]]), spec({ input: 'table', paired: true }));
    expect(table.groups).toEqual(['Before', 'After']);
    expect(table.issues[0]!.message).toMatch(/same names/);

    const visits = reference.cochranQ.data.flatMap((row, i) => row.map((v, j) => [v ? 'Seizure' : 'None', `Visit ${j + 1}`, `P${i}`]));
    const q = compute(['category', 'group', 'id'], visits, { input: 'raw' }).tests[0]!.outcome!;
    expect(q.kind).toBe('cochranQ');
    expectClose(q.p, reference.cochranQ.p);
    // With one visit hidden, the other two are compared by McNemar's test.
    const two = compute(['category', 'group', 'id'], visits, { input: 'raw', groups: { order: [], styles: { 'Visit 3': { label: '', color: null, hidden: true } } } });
    expect(two.tests[0]!.outcome!.kind).toBe('mcnemarExact');
  });

  it('treats identifiers that never repeat as names', () => {
    expect(compute(['category', 'group', 'id'], raw.map((row, i) => [...row, `P${i}`]), { input: 'raw' }).paired).toBe(false);
  });

  it('adjusts for strata', () => {
    const rows = reference.cmh.tables.flatMap((t, s) => t.flatMap((row, i) => row.map((n, j) => [NAMES[i]!, ARMS[j]!, n, `Centre ${s}`])));
    const o = compute(['category', 'group', 'count', 'stratum'], rows, { input: 'counts', test: 'cmh' }).tests[0]!.outcome!;
    expectClose(o.p, reference.cmh.plain.p);
    // Of the second group against the first, as in the table of ratios.
    expectClose(1 / o.odds!.or, reference.cmh.plain.or);
    const other = compute(['category', 'group', 'count', 'stratum'], rows, { input: 'counts', reference: ARMS[1]! });
    expect(other.tests[0]!.outcome!.kind).toBe('cmh');
    expectClose(other.tests[0]!.outcome!.odds!.or, reference.cmh.plain.or);
  });

  it('reports what cannot be used and says what to do with an empty table', () => {
    const r = compute(['label', 'group', 'events', 'n'], [['Nausea', 'A', 5, 10], ['Nausea', 'B', 12, 10], ['Rash', 'A', 'x', 10], ['Rash', 'B', 2.5, 10]], { input: 'events' });
    expect(r.issues.map((i) => i.message)).toEqual([
      'Row 2: more patients with the event than in total.', 'Row 3: “x” is not a number of patients.', 'Row 4: “2.5” is not a number of patients.'
    ]);
    // In a table, only the wrong cell is marked: the grid does that by itself, the issue is about the row.
    const wide = categoriesCompute(tableOf(['label', 'count', 'count'], [['a', 'x', 3], ['b', 4, 5]]), spec({ input: 'table' }));
    expect(wide.issues).toMatchObject([{ message: 'Row 1: “x” is not a number of patients, so “count 1” is left out.' }]);
    expect(wide.groups).toEqual(['count 2']);
    expect(wide.issues[0]!.role).toBeUndefined();
    for (const input of ['raw', 'counts', 'table', 'events']) expect(compute(['category'], [], { input }).empty).toBeTruthy();
  });
});

describe('categories: choosing and running tests', () => {
  it('uses Fisher’s test when expected numbers are small, unless told otherwise', () => {
    const t = reference.tables.sparse;
    const rows = t.table.flatMap((row, i) => row.map((n, j) => [NAMES[i]!, ARMS[j]!, n]));
    const run = (test: string) => compute(['category', 'group', 'count'], rows, { input: 'counts', test }).tests[0]!.outcome!;
    expect(run('auto').kind).toBe('fisher');
    expectClose(run('auto').p, t.fisher);
    expectClose(run('chi').p, t.chi.p);
    expectClose(run('yates').p, t.yates.p);
  });

  it('runs the tests for ordered categories and groups', () => {
    const { ordinal, dose, four } = reference.tables;
    const rows = (t: number[][]) => t.flatMap((row, i) => row.map((n, j) => [`${i + 1}`, `${j + 1}`, n]));
    const run = (t: number[][], test: string) => compute(['category', 'group', 'count'], rows(t), { input: 'counts', test });
    expectClose(run(ordinal.table, 'ordered').tests[0]!.outcome!.p, ordinal.kruskal.p);
    expectClose(run(ordinal.table, 'linear').tests[0]!.outcome!.p, ordinal.linear.p);
    expectClose(run(dose.table, 'trend').tests[0]!.outcome!.p, dose.trend.p);
    run(four.table, 'ordered').tests[0]!.pairs.forEach((p, i) => expectClose(p.adjusted, four.pairs.ordered[i]!));
    const wrong = run(ordinal.table, 'trend');
    expect(wrong.tests[0]!.outcome!.kind).toBe('chi');
    expect(wrong.issues[0]!.message).toMatch(/does not suit/);
  });

  it('tests every outcome on its own, and adjusts for their number when asked', () => {
    const rows = [['Nausea', 31, 62], ['Rash', 12, 25], ['Cough', 20, 22]].flatMap(([o, a, b]) => [[o!, 'A', a!, 200], [o!, 'B', b!, 200]]);
    const plain = compute(['label', 'group', 'events', 'n'], rows, { input: 'events' });
    const adjusted = compute(['label', 'group', 'events', 'n'], rows, { input: 'events', adjust: true });
    const p = plain.tests.map((t) => t.p!);
    expect(adjusted.tests[0]!.p).toBeCloseTo(p[0]! * 3, 12);
    expect(adjusted.tests[1]!.p).toBeCloseTo(p[1]! * 2, 12);
    expect(adjusted.tests[2]!.p).toBeCloseTo(p[2]!, 12);
  });

  it('keeps hidden categories in the percentages, and leaves hidden groups out', () => {
    const hide = (name: string) => ({ order: [], styles: { [name]: { label: '', color: null, hidden: true } } });
    const r = compute(['category', 'group', 'count'], long, { input: 'counts', categories: hide('Not improved') });
    expect(r.categories).toEqual(['Improved']);
    expect(r.cells[0]![0]!.of).toBe(100);
    expect(r.alongGroups).toBe(true);
    expectClose(r.tests[0]!.outcome!.p, reference.tables.trial.chi.p);
    const one = compute(['category', 'group', 'count'], long, { input: 'counts', groups: hide('Placebo') });
    expect(one.groups).toEqual(['Drug']);
    expect(one.tests[0]!.outcome).toBeNull();
  });
});

describe('categories: drawing', () => {
  it('sorts by size, by name, or as the list says', () => {
    const rows = [['Grade 10', 5], ['Grade 2', 9], ['Grade 1', 7]];
    const order = (changes: object) => compute(['category', 'count'], rows, { input: 'counts', ...changes }).categories;
    expect(order({ sort: 'size' })).toEqual(['Grade 2', 'Grade 1', 'Grade 10']);
    expect(order({ sort: 'name' })).toEqual(['Grade 1', 'Grade 2', 'Grade 10']);
    expect(order({ categories: { order: ['Grade 1'], styles: {} } })).toEqual(['Grade 1', 'Grade 10', 'Grade 2']);
  });

  it('has no ticks at half a patient', () => {
    const { scene } = drawChart('categories', { input: 'counts', measure: 'count' }, ['category', 'count'], [['a', 1], ['b', 2]]);
    expect(texts(scene).filter((t) => /^\d/.test(t))).toEqual(expect.arrayContaining(['0', '1', '2']));
    expect(texts(scene).some((t) => t.includes('.'))).toBe(false);
  });

  it('starts every axis at 0, whatever limits are asked for', () => {
    const { scene } = drawChart('categories', { input: 'counts', measure: 'count', valueAxis: { title: '', scale: 'log', min: 4, max: null, ticks: [], grid: false } }, ['category', 'count'], [['a', 5], ['b', 9]]);
    expect(texts(scene)).toContain('0');
  });

  it('centres an odd number of answers on the middle one', () => {
    expect(stackStart([10, 20, 30, 25, 15], true)).toBe(-45);
    expect(stackStart([10, 20, 30, 40], true)).toBe(-30);
    expect(stackStart([10, 20], false)).toBe(0);
  });

  it('makes shades that run from light to dark, with readable numbers on them', () => {
    for (const count of [2, 5, 7, 11]) {
      for (const base of ['#1B5FA8', '#1A1A1A', '#E69F00']) {
        const shades = ramp(base, count);
        const light = shades.map((s) => contrast(s, '#FFFFFF'));
        expect(light).toEqual([...light].sort((a, b) => a - b));
        for (const s of shades) expect(contrast(s, inkOn(s))).toBeGreaterThan(4);
      }
      expect(diverging('#D1491F', '#1B5FA8', count)).toHaveLength(count);
    }
  });

  it('leaves rows without a group out, and says so', () => {
    const r = categoriesCompute(tableOf(['category', 'group'], [['Yes', 'A'], ['No', 'A'], ['Yes', ''], ['No', 'B']]), spec({ input: 'raw' }));
    expect(r.allGroups).toEqual(['A', 'B']);
    expect(r.issues.map((i) => i.message)).toContain('1 row has no group and is left out.');
  });

  it('writes numbers where they fit, and says when asked-for numbers do not', () => {
    const rows = [['Common', 'A', 96], ['Rare', 'A', 1], ['Middle', 'A', 40]];
    const draw = (values: string) => drawChart('categories', { input: 'counts', display: 'full', values }, ['category', 'group', 'count'], rows, { widthMm: 84 });
    expect(draw('auto').warnings.join()).toMatch(/^1 part is too small/);
    expect(draw('none').warnings).toEqual([]);
    expect(draw('both').warnings.join()).toMatch(/too small/);
    expect(texts(draw('both').scene)).toContain('96 (70%)');
  });

  it('puts brackets between groups, and P for every outcome', () => {
    const rows = ['Placebo', '10 mg', '20 mg'].flatMap((g, j) => [['Response', g, 20 + 15 * j, 100], ['Remission', g, 10 + 6 * j, 100]]);
    const draw = (changes: object) => texts(drawChart('categories', { input: 'events', ...changes }, ['label', 'group', 'events', 'n'], rows).scene);
    expect(draw({}).filter((t) => t.startsWith('Overall P '))).toHaveLength(2);
    expect(draw({ showP: 'pairs' }).filter((t) => t.startsWith('P '))).toHaveLength(6);
    expect(draw({ showP: 'pairs', significantOnly: true }).filter((t) => t.startsWith('P ')).length).toBeLessThan(6);
    expect(draw({ showP: 'none' }).filter((t) => t.startsWith('P '))).toHaveLength(0);
  });

  it('does not take a blank cell for a zero', () => {
    const r = categoriesCompute(tableOf(['label', 'count', 'count'], [['Mild', 10, 12], ['Moderate', 20, 18], ['Severe', '', 9]]), spec({ input: 'table' }));
    expect(r.groups).toEqual(['count 2']);
    expect(r.issues[0]!.message).toMatch(/“count 1” has no number for “Severe”/);
  });

  it('pairs patients only when most of them are in every group', () => {
    const rows = [...Array.from({ length: 30 }, (_, i) => [i < 5 ? 'Yes' : 'No', 'Drug', i + 1]), ...Array.from({ length: 30 }, (_, i) => [i < 15 ? 'Yes' : 'No', 'Placebo', i + 30])];
    const r = compute(['category', 'group', 'id'], rows, { input: 'raw' });
    expect(r.paired).toBe(false);
    expect(r.tests[0]!.p).toBeCloseTo(0.0062, 3);
    const same = compute(['category', 'group', 'id'], rows.map(([c, g, id]) => [c!, g!, ((id as number) - 1) % 30]), { input: 'raw' });
    expect(same.issues.some((i) => i.message.includes('compared with themselves'))).toBe(true);
  });

  it('gives ratios for “Yes”, and says what they are about', () => {
    const rows = [['No', 'A', 20], ['Yes', 'A', 10], ['No', 'B', 10], ['Yes', 'B', 20]];
    const drawn = drawChart('categories', { input: 'counts', effect: 'riskRatio', test: 'ordered', showStatistic: true }, ['category', 'group', 'count'], rows);
    expect(texts(drawn.scene).join(' ')).toMatch(/Risk ratio 2\.00 .*for Yes, B vs A/);
    expect(categories.describe(drawn.result as CategoriesResult, drawn.spec as CategoriesSpec, { style: DEFAULT_STYLE }).legend).toContain('The risk ratio is for “Yes”, B against A');
  });

  it('gives z for the Mann–Whitney test', () => {
    const rows = [['Mild', 'A', 20], ['Fair', 'A', 10], ['Bad', 'A', 5], ['Mild', 'B', 10], ['Fair', 'B', 12], ['Bad', 'B', 15]];
    const d = categories.describe(compute(['category', 'group', 'count'], rows, { input: 'counts', test: 'ordered' }), spec({ test: 'ordered' }), { style: DEFAULT_STYLE });
    expect(d.tables[1]!.rows[0]![1]).toMatch(/^z = \d\.\d\d$/);
  });

  it('changes the name of a category or group typed into the figure', () => {
    const s = spec();
    expect(categories.editText!(s, 'category:Yes', 'Improved').categories.styles['Yes']!.label).toBe('Improved');
    expect(categories.editText!(s, 'series:A', 'Drug').groups.styles['A']!.label).toBe('Drug');
  });

  it('describes every kind of graph without gaps', () => {
    for (const entry of categories.gallery) {
      for (const change of [{}, { display: 'full' }, { showP: 'pairs', stars: true }, { test: 'fisher', adjust: true }, { measure: 'total', interval: 'exact' }]) {
        const s = spec({ ...entry.sample.spec, ...entry.sample.wording, ...change });
        const r = categoriesCompute(tableOf(entry.sample.columns.map((c) => c.role), entry.sample.rows), s);
        const d = categories.describe(r, s, { style: DEFAULT_STYLE });
        for (const t of d.tables) for (const row of t.rows) expect(row, t.title).toHaveLength(t.columns.length);
        expect(`${JSON.stringify(d.tables)}${d.methods}${d.legend}${d.alt}`).not.toMatch(/undefined|NaN/);
      }
    }
  });

  it('never overlaps or cuts off text, over many generated figures', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const r = random(seed);
      const input = r.pick(['raw', 'counts', 'events'] as const);
      const groups = r.pick([0, 1, 2, 2, 3, 5]);
      const count = r.pick([1, 2, 3, 5, 8, 16]);
      const names = Array.from({ length: count }, (_, i) => (r.next() < 0.5 ? `Grade ${i + 1}` : `${r.label(6)} ${i + 1}`));
      const arms = groups ? Array.from({ length: groups }, (_, j) => (r.next() < 0.7 ? `Arm ${j + 1}` : `${r.label(3)} ${j + 1}`)) : [''];
      const large = r.pick([1, 1, 40, 4000]);
      const cells = names.flatMap((c) => arms.map((g) => [c, g, Math.round(r.next() * r.next() * 40 * large)] as [string, string, number]));
      const rows = input === 'raw' ? cells.flatMap(([c, g, n]) => Array.from({ length: Math.ceil(n / large) }, () => [c, g]))
        : input === 'counts' ? cells : cells.map(([c, g, n]) => [c, g, n, 41 * large]);
      if (!rows.length) continue;
      const roles = { raw: ['category', 'group'], counts: ['category', 'group', 'count'], events: ['label', 'group', 'events', 'n'] }[input];
      const title = () => r.pick(['', 'Patients (%)', 'A very long axis title that explains the measurement in great detail']);
      const settings = {
        input, display: r.pick(['grouped', 'grouped', 'stacked', 'full', 'diverging']), measure: r.pick(['percent', 'percent', 'count', 'category', 'total']), along: r.pick(['auto', 'auto', 'categories', 'groups']),
        direction: r.pick(['vertical', 'horizontal']), sort: r.pick(['data', 'size', 'name']), interval: r.pick(['none', 'wilson', 'exact']), showP: r.pick(['none', 'overall', 'pairs']), stars: r.next() < 0.3,
        showStatistic: r.next() < 0.3, effect: r.pick(['none', 'difference', 'riskRatio', 'oddsRatio']), values: r.pick(['auto', 'none', 'n', 'percent', 'both', 'fraction']), valueDecimals: r.pick([0, 1, 2]),
        showN: r.next() < 0.7, connect: r.next() < 0.4, shades: r.pick(['distinct', 'ordered', 'diverging']), barWidth: r.pick([0.3, 0.78, 1]), groupTitle: r.pick(['', '', 'Dose']),
        textPlace: r.pick(['auto', 'auto', 'top-left', 'above']), legend: r.pick(['top', 'bottom', 'bottom', 'right', 'inside-top-right', 'none']),
        valueAxis: { title: title(), scale: 'linear', min: null, max: null, ticks: [], grid: r.next() < 0.3 }, categoryTitle: r.pick(['', '', 'Severity of the event', title()])
      };
      const options = {
        ...r.pick([{ widthMm: 40 }, { widthMm: 60 }, { widthMm: 84 }, { widthMm: 174 }, { widthMm: 260 }, { widthMm: 130, heightMm: 110 }]),
        style: { font: r.pick(['arimo', 'tinos', 'carlito', 'sourcesans3'] as const), fontSize: r.pick([6, 8, 8, 10]), palette: r.pick(['clinical', 'grey'] as const) }
      };
      const drawn = drawChart<CategoriesResult>('categories', settings, roles, rows, options);
      expectClean(drawn.scene, `seed ${seed} ${JSON.stringify({ ...settings, ...options, groups, count })}`);
    }
  });
});

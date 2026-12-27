import { describe, expect, it } from 'vitest';
import { survival } from '@charts/survival';
import { referenceGroup, survivalCompute, type SurvivalResult } from '@charts/survival/compute';
import { spread } from '@charts/survival/lineLabels';
import { convertTimes, unitFactor, unitInHeading } from '@charts/survival/spec';
import { timeTicks } from '@charts/survival/timeAxis';
import { datasetFromRoles, viewTable } from '@core/data/dataset';
import { collectText } from '@core/scene/bounds';
import type { SceneNode } from '@core/scene/types';
import { DEFAULT_STYLE } from '@core/style';
import reference from '../reference/survival.json';
import competing from '../reference/competing.json';
import { type Cells, drawChart, expectClean, random, tableOf } from '../support/figures';

const spec = (changes: object = {}) => survival.spec.read({ ...survival.spec.default(), ...changes });
const ROLES = ['group', 'time', 'event'];
const compute = (rows: Cells, changes: object = {}, roles = ROLES) => survivalCompute(tableOf(roles, rows), spec(changes));
const headed = (names: string[], rows: Cells, changes: object = {}) => survivalCompute(viewTable(...(() => {
  const { dataset, mapping } = datasetFromRoles('t', ROLES.map((role, i) => ({ role, name: names[i]! })), rows.map((r) => r.map(String)));
  return [dataset, mapping] as const;
})()), spec(changes));
const placed = (nodes: SceneNode[]) => collectText(nodes, DEFAULT_STYLE.font);
const texts = (nodes: SceneNode[]) => placed(nodes).map((t) => t.node.text.replaceAll('\u00A0', ' '));

const two = reference.two.data;
const twoRows = two.time.map((t, i) => [two.group[i] === 1 ? 'Placebo' : 'Drug', t, two.status[i]!, two.stratum[i]!]);

describe('survival: reading rows', () => {
  it('leaves unusable rows out and says why', () => {
    const r = compute([
      ['A', 5, 1], ['A', 'x', 1], ['A', '', 0], ['A', -2, 1], ['A', 4, ''], ['', 6, 1], ['B', 3, 0], ['B', 8, 'maybe'], ['B', '>5', 1]
    ]);
    expect(r.groups.map((g) => [g.name, g.n])).toEqual([['A', 1], ['B', 1]]);
    expect(r.issues.filter((i) => i.rowId).map((i) => [i.message, i.role, i.severity])).toEqual([
      ['“maybe” could mean an event or not, so its row is left out. Say what it means under “Data”, or use “Competing risks” if there are several kinds of event.', 'event', 'error'],
      ['Row 2: “x” is not a time.', 'time', 'warning'], ['Row 3: has no time and is left out.', 'time', 'warning'],
      ['Row 4: has a time below 0 and is left out.', 'time', 'warning'], ['Row 5: does not say whether the event happened, so it is left out.', 'event', 'warning'],
      ['Row 6: has no group and is left out.', 'group', 'warning'], ['Row 9: “>5” is not a time.', 'time', 'warning']
    ]);
  });

  it('understands the usual codes, and lets the user decide about others', () => {
    const events = (rows: Cells, changes = {}) => compute(rows, changes).groups[0]!.events;
    expect(events([['A', 1, 'Yes'], ['A', 2, 'no'], ['A', 3, 'YES'], ['A', 4, 'Censored']])).toBe(2);
    expect(events([['A', 1, '1.0'], ['A', 2, '0'], ['A', 3, '1']])).toBe(2);
    expect(events([['A', 1, 'progressed'], ['A', 2, 0]], { codes: { progressed: 'event' } })).toBe(1);
    expect(events([['A', 1, 1], ['A', 2, 0]], { codes: { 1: 'censored', 0: 'event' } })).toBe(1);
  });

  it('reads 1 and 2 as R does, and says so', () => {
    const r = compute([['A', 1, 1], ['A', 2, 2], ['A', 3, 2]]);
    expect(r.groups[0]!.events).toBe(2);
    expect(r.issues.some((i) => i.message.includes('1 = censored and 2 = event'))).toBe(true);
    expect(compute([['A', 1, 1], ['A', 2, 2]], { codes: { 1: 'event', 2: 'censored' } }).issues.some((i) => i.message.includes('1 = censored'))).toBe(false);
  });

  it('sums up hundreds of similar problems in one message', () => {
    const r = compute([['A', 1, 1], ...Array.from({ length: 300 }, () => ['A', '', 1])]);
    expect(r.issues.length).toBeLessThan(65);
    expect(r.issues.some((i) => i.message.startsWith('240 more rows'))).toBe(true);
  });

  it('gives no interval and no test where a group has no events', () => {
    const rows = [...[3, 5, 8, 12, 18].map((t) => ['A', t, 1]), ...[6, 9, 14, 18, 20].map((t) => ['B', t, 0])];
    const r = compute(rows);
    expect(r.groups[1]!.mean!.low).toBeNaN();
    expect(r.meanDifferences[0]!.p).toBeNaN();
    const all = JSON.stringify(survival.describe(r, spec({ times: [10] }), { style: DEFAULT_STYLE }).tables);
    expect(all).toContain('"100.0"');
    expect(all).not.toContain('100.0–100.0');
  });

  it('explains what to do with an empty or incomplete table', () => {
    expect(compute([]).empty).toMatch(/one row per patient/);
    expect(compute([['A', 1]], {}, ['group', 'time']).empty).toMatch(/Choose which columns/);
    expect(compute([['A', '', '']]).empty).toMatch(/No row has/);
    expect(compute(Array.from({ length: 30 }, (_, i) => [`P${i}`, i + 1, 1])).empty).toMatch(/30 different values/);
    expect(survival.describe(compute([]), spec(), { style: DEFAULT_STYLE })).toEqual({ tables: [], methods: '', legend: '', alt: '' });
  });

  it('reads the unit from the heading and converts times', () => {
    expect(unitInHeading('Follow-up (months)')).toBe('months');
    expect(unitInHeading('os_days')).toBe('days');
    expect(unitInHeading('Tiempo (años)')).toBe('years');
    expect(unitInHeading('Hour of admission time')).toBe('hours');
    expect(unitInHeading('Time')).toBeNull();
    const r = headed(['Arm', 'Time (days)', 'Death'], [['A', 365.25, 1], ['A', 730.5, 0]], { showIn: 'years' });
    expect(r.unit).toBe('years');
    expect(r.groups[0]!.patients.map((p) => p.time)).toEqual([1, 2]);
    expect(unitFactor('years', 'months')).toBe(12);
    expect(convertTimes(spec({ times: [12, 24], interval: 6, meanUntil: 60 }), unitFactor('months', 'years'))).toMatchObject({ times: [1, 2], interval: 0.5, meanUntil: 5 });
  });

  it('counts late entry, and refuses entry after the end', () => {
    const r = compute([['A', 5, 1, 2], ['A', 6, 0, ''], ['A', 4, 1, 4], ['A', 7, 1, 0]], {}, [...ROLES, 'start']);
    expect(r.lateEntry).toBe(true);
    expect(r.groups[0]!.patients.map((p) => p.start)).toEqual([2, -Infinity, -Infinity]);
    expect(r.issues.some((i) => i.role === 'start' && i.message.startsWith('Row 3'))).toBe(true);
  });
});

describe('survival: analysis', () => {
  const r = compute(twoRows);
  it('passes on what R gives for the reference data', () => {
    expect(r.outcomes[0]!.test!.chi2).toBeCloseTo(reference.two.tests.logrank.plain.chi2, 6);
    expect(r.groups.map((g) => g.name)).toEqual([twoRows[0]![0], twoRows.find((x) => x[0] !== twoRows[0]![0])![0]]);
    const ratio = r.outcomes[0]!.cox!.ratios[0]!;
    const [coef] = [reference.two.cox.efron.coef].flat();
    // The reference group here is the one called "Placebo", which is group 1 in R.
    expect(r.groups[r.reference]!.name).toBe('Placebo');
    expect(ratio.coef).toBeCloseTo(coef!, 6);
  });

  it('uses strata when they are given, unless told not to', () => {
    const roles = [...ROLES, 'stratum'];
    expect(compute(twoRows, {}, roles).strata).toBeGreaterThan(1);
    expect(compute(twoRows, { stratify: false }, roles).outcomes[0]!.test!.chi2).toBeCloseTo(r.outcomes[0]!.test!.chi2, 10);
  });

  it('picks a control group to compare with', () => {
    expect(referenceGroup(['Drug', 'Placebo'], '')).toBe(1);
    expect(referenceGroup(['Surgery', 'Usual care', 'Drug'], '')).toBe(1);
    expect(referenceGroup(['Stage I', 'Stage II'], '')).toBe(0);
    expect(referenceGroup(['Drug', 'Placebo'], 'Drug')).toBe(0);
    expect(referenceGroup(['Novel', 'Nothing'], '')).toBe(0);
  });

  it('leaves hidden groups out of every calculation', () => {
    const four = reference.four.data;
    const rows = four.time.map((t, i) => [`G${four.group[i]}`, t, four.status[i]!]);
    const all = compute(rows);
    const fewer = compute(rows, { groups: { order: [], styles: { [all.allGroups[0]!]: { label: '', color: null, hidden: true } } } });
    expect(all.groups).toHaveLength(4);
    expect(all.outcomes[0]!.pairs).toHaveLength(6);
    expect(fewer.groups).toHaveLength(3);
    expect(fewer.allGroups).toHaveLength(4);
    expect(fewer.outcomes[0]!.test!.df).toBe(2);
    expect(fewer.outcomes[0]!.pairs.map((p) => p.p)).toEqual(all.outcomes[0]!.pairs.filter((p) => p.a > 0).map((p) => p.p));
  });

  it('says why there is no hazard ratio', () => {
    const none = compute([...Array.from({ length: 12 }, (_, i) => ['A', i + 1, 0]), ...Array.from({ length: 12 }, (_, i) => ['B', i + 1, 1])]);
    expect(none.outcomes[0]!.cox!.missing).toHaveLength(1);
    expect(none.issues.some((i) => i.message.includes('a group without events'))).toBe(true);
    expect(compute([['A', 3, 0], ['B', 4, 0]]).issues.some((i) => i.message.startsWith('No patient had the event'))).toBe(true);
  });

  it('warns when hazards are not proportional', () => {
    const { next } = random(4);
    const rows = Array.from({ length: 400 }, (_, i) => (i % 2 ? ['A', (1 + 20 * next()).toFixed(2), 1] : ['B', (next() < 0.5 ? 4 * next() : 20 + 20 * next()).toFixed(2), 1]));
    expect(compute(rows).issues.some((i) => i.message.includes('proportional hazards'))).toBe(true);
  });

  it('takes the first kind of event unless another is chosen', () => {
    const d = competing.ties.data as { time: number[]; status: number[]; group: number[] };
    const rows = d.time.map((t, i) => [`G${d.group[i]}`, t, ['Censored', 'Relapse', 'Death'][d.status[i]!]!]);
    const first = compute(rows, { kind: 'competing', cause: 'Relapse' });
    const second = compute(rows, { kind: 'competing', cause: 'Death' });
    expect(first.outcomes.map((o) => o.name)).toEqual(['Relapse', 'Death']);
    expect(second.outcomes.map((o) => o.name)).toEqual(['Death', 'Relapse']);
    expect(second.outcomes[1]!.test!.p).toBeCloseTo(first.outcomes[0]!.test!.p, 12);
    expect(first.test).toBe('gray');
    // Every curve ends no higher than all of them together may.
    first.groups.forEach((_, g) => expect(first.outcomes.reduce((a, o) => a + o.curves[g]!.at(-1)!.value, 0)).toBeLessThanOrEqual(1 + 1e-12));
  });

  it('does not use Gray’s test or Fine and Gray’s model with late entry', () => {
    const rows = Array.from({ length: 40 }, (_, i) => [i % 2 ? 'A' : 'B', 5 + i, i % 3, i % 4 ? '' : 2]);
    const late = compute(rows, { kind: 'competing' }, [...ROLES, 'start']);
    expect([late.test, late.hazard, late.outcomes[0]!.subdistribution]).toEqual(['logrank', 'cause', null]);
  });

  it('handles 5,000 patients quickly', () => {
    const { next, int } = random(9);
    const table = tableOf(ROLES, Array.from({ length: 5000 }, () => [`Group ${int(1, 4)}`, (next() * 2000).toFixed(0), int(0, 2)]));
    const start = performance.now();
    survivalCompute(table, spec());
    const middle = performance.now();
    survivalCompute(table, spec({ kind: 'competing' }));
    expect(middle - start).toBeLessThan(400);
    expect(performance.now() - middle).toBeLessThan(1500);
  });
});

describe('survival: the figure', () => {
  it('has the numbers at risk under every tick of the axis', () => {
    const { scene } = drawChart<SurvivalResult>('survival', { interval: 5 }, ROLES, twoRows);
    const all = placed(scene.nodes).map(({ node: { text, anchor }, box }) => ({ text, anchor, x: box.x + box.width / 2, y: box.y }));
    const title = all.find((t) => t.text === 'Number at risk')!;
    const ticks = all.filter((t) => /^\d+$/.test(t.text) && t.y < title.y && t.anchor === 'middle');
    expect(ticks.length).toBeGreaterThan(3);
    for (const tick of ticks) expect(all.filter((t) => t.y > title.y && Math.abs(t.x - tick.x) < 0.1), tick.text).toHaveLength(2);
  });

  it('shows the results that are asked for', () => {
    const shown = (changes: object, rows: Cells = twoRows) => texts(drawChart('survival', changes, ROLES, rows).scene.nodes).join(' | ');
    expect(shown({})).toMatch(/HR 1\.58 \(95% CI 1\.00–2\.51\).*Log-rank \*P\* = 0\.053/);
    expect(shown({ showHazard: false, showTest: false })).not.toMatch(/HR|Log-rank/);
    expect(shown({ showMedian: true, level: 0.9 })).toMatch(/90% CI/);
    expect(shown({ test: 'peto', position: 'below' })).toMatch(/Peto–Peto/);
    expect(shown({ table: 'none' })).not.toMatch(/Number at risk/);
    expect(shown({ table: 'events' })).toMatch(/\d+ \(0\)/);
  });

  it('marks and mentions an axis that does not start at 0', () => {
    const { warnings } = drawChart('survival', { y: { title: '', scale: 'linear', min: 50, max: null, ticks: [], grid: false } }, ROLES, twoRows);
    expect(warnings.some((w) => w.includes('starts at 50%'))).toBe(true);
  });

  it('chooses ticks that suit the unit', () => {
    expect(timeTicks(59.7, 'months', 8).ticks).toEqual([0, 12, 24, 36, 48, 60]);
    expect(timeTicks(9.8, 'years', 8).ticks).toEqual([0, 2, 4, 6, 8, 10]);
    expect(timeTicks(1810, 'days', 7).ticks).toEqual([0, 365, 730, 1095, 1460, 1825]);
    expect(timeTicks(70, 'hours', 7).ticks).toEqual([0, 12, 24, 36, 48, 60, 72]);
    expect(timeTicks(0, null, 7).ticks).toEqual([0, 1]);
    for (let i = 0; i < 400; i += 1) {
      const last = 10 ** (i / 80 - 1);
      for (const most of [2, 3, 5, 9]) {
        const { end, ticks } = timeTicks(last, i % 3 ? 'months' : null, most);
        expect(end, String(last)).toBeGreaterThanOrEqual(last);
        expect(ticks.length, `${last} ${most}`).toBeLessThanOrEqual(most);
        expect(ticks.length, `${last} ${most}`).toBeGreaterThan(1);
      }
    }
  });

  it('keeps names at the ends of curves apart and inside', () => {
    const at = spread([{ centre: 10, height: 10 }, { centre: 12, height: 10 }, { centre: 50, height: 10 }], 0, 60);
    expect(at).toEqual([6, 16, 50]);
    const tight = spread([{ centre: 99, height: 10 }, { centre: 99, height: 10 }], 0, 100);
    expect(tight).toEqual([85, 95]);
  });

  it('puts text typed into the figure in the right setting', () => {
    const next = survival.editText!(spec(), 'series:Drug', 'Active');
    expect(next.groups.styles.Drug!.label).toBe('Active');
    expect(survival.editText!(spec(), 'cause:1', 'Relapse').causes.styles['1']!.label).toBe('Relapse');
  });

  it('explains every analysis in the tables, and spells out what was not reached', () => {
    const words = (id: string) => {
      const { sample } = survival.gallery.find((g) => g.id === id)!;
      const { result, spec: used } = drawChart<SurvivalResult>('survival', { ...sample.spec, ...sample.wording }, sample.columns.map((c) => c.role), sample.rows);
      return survival.describe(result, used as ReturnType<typeof spec>, { style: DEFAULT_STYLE });
    };
    expect(words('competing-risks').methods).toMatch(/Gray’s test\. .*Fine–Gray model\. Cause-specific hazard ratios .* Cox .* Schoenfeld/);
    expect(words('kaplan-meier').methods).toContain('Restricted mean survival time');
    expect(words('survival-groups').alt).toContain('Stage I not reached');
  });

  it('draws every example cleanly at every width', () => {
    for (const entry of survival.gallery) for (const widthMm of [60, 84, 120, 174, 260]) {
      const { scene, result } = drawChart('survival', { ...entry.sample.spec, ...entry.sample.wording }, entry.sample.columns.map((c) => c.role), entry.sample.rows, { widthMm });
      expect(result.empty).toBeUndefined();
      expectClean(scene, `${entry.id} ${widthMm}`);
    }
  });

  it('moves a legend above the curves when it does not fit among or beside them', () => {
    const groups = Array.from({ length: 8 }, (_, i) => `Postoperative radiotherapy group ${i + 1}`);
    const rows = groups.flatMap((g, i) => [1, 2, 3, 4, 5, 6].map((t) => [g, t * (i + 1), 1]));
    const draw = (legend: string, widthMm: number, heightMm: number | null) =>
      drawChart<SurvivalResult>('survival', { labels: 'legend', legend, table: 'standard' }, ROLES, rows, { widthMm, heightMm, style: { fontSize: 10 } });
    for (const [legend, widthMm, heightMm] of [['inside-top-left', 60, null], ['right', 120, 80]] as const) {
      const { scene, warnings } = draw(legend, widthMm, heightMm);
      expect(warnings.join(), legend).toContain('There is no room for the legend');
      if (heightMm === null) expectClean(scene, legend);
    }
    expect(draw('right', 174, null).warnings.join()).not.toContain('legend');
  });

  it('stays clean whatever the data and settings', () => {
    const fixed = { fits: 0, tooLow: 0 };
    // Seed 618 once had results text push the plot below the names beside it.
    for (const seed of [...Array.from({ length: 260 }, (_, i) => i + 1), 618]) {
      const r = random(seed);
      const kind = r.pick(['survival', 'survival', 'competing']);
      const groups = Array.from({ length: r.pick([1, 2, 2, 3, 4, 6, 8]) }, (_, i) => `${r.label(r.pick([1, 1, 2, 6]))} ${i}`);
      const span = 10 ** (r.next() * 5 - 1);
      const n = r.pick([1, 3, 12, 40, 120]);
      const rows = groups.flatMap((g) => Array.from({ length: n }, () => [g, (-span * Math.log(1 - r.next()) * 0.4).toPrecision(3), r.next() < r.next() ? 0 : r.int(1, kind === 'competing' ? 3 : 1)]));
      const changes = {
        kind, direction: r.pick(['survival', 'events']), allCauses: r.next() < 0.4, ci: r.pick(['auto', 'band', 'lines', 'none']), marks: r.pick(['tick', 'plus', 'none']),
        table: r.pick(['none', 'standard', 'events', 'censored', 'full']), tableLabels: r.pick(['name', 'color', 'key', 'both']), labels: r.pick(['auto', 'direct', 'legend']),
        legend: r.pick(['top', 'bottom', 'right', 'none']), position: r.pick(['auto', 'auto', 'below', 'top-right']), showMedian: r.next() < 0.4, showMean: r.next() < 0.3,
        showTimes: r.next() < 0.3, showCounts: r.next() < 0.3, medianLines: r.next() < 0.4, times: r.next() < 0.4 ? [Number((span / 4).toPrecision(2)), Number((span / 2).toPrecision(2))] : [],
        minAtRisk: r.pick([null, null, 5]), percent: r.next() < 0.7, trend: r.next() < 0.3, level: r.pick([0.9, 0.95, 0.99])
      };
      const style = { font: r.pick(['arimo', 'tinos'] as const), fontSize: r.pick([6, 7, 8, 10]), patterns: r.next() < 0.3 };
      const heightMm = r.pick([null, null, 90, 130]);
      const context = `seed ${seed}: ${JSON.stringify({ groups, n, heightMm, ...changes, ...style })}`;
      const { scene, result, warnings, spec: used } = drawChart<SurvivalResult>('survival', changes, ROLES, rows, { widthMm: r.pick([60, 84, 120, 174, 260]), heightMm, style });
      expect(result.empty, context).toBeUndefined();
      // Results in a corner that the user insists on may lie over text of the legend or names.
      // A height too small even without the table has to be reported instead.
      const tooLow = heightMm !== null && warnings.some((w) => w.includes('hardly any room'));
      if (tooLow) expect(texts(scene.nodes).join(), context).not.toContain('Number at risk');
      if (heightMm !== null) fixed[tooLow ? 'tooLow' : 'fits'] += 1;
      if (changes.position !== 'top-right' && !tooLow) expectClean(scene, context);
      const words = survival.describe(result, used as ReturnType<typeof spec>, { style: DEFAULT_STYLE });
      for (const t of words.tables) for (const row of t.rows) expect(row, `${context} ${t.title}`).toHaveLength(t.columns.length);
      expect(JSON.stringify(words), context).not.toMatch(/undefined|NaN|null|Infinity/);
    }
    expect(fixed.fits, JSON.stringify(fixed)).toBeGreaterThan(fixed.tooLow * 3);
  }, 60_000);
});

describe('survival: in words', () => {
  const words = (changes: object = {}, rows: Cells = twoRows, roles = ROLES) => {
    const table = tableOf(roles, rows);
    const s = spec(changes);
    return survival.describe(survivalCompute(table, s), s, { style: DEFAULT_STYLE });
  };
  it('names every method that was used', () => {
    const { methods } = words();
    for (const part of ['Kaplan–Meier', 'Greenwood', 'log–log', 'Brookmeyer', 'log-rank test', 'Cox proportional hazards model (Efron', 'Schoenfeld', 'reverse Kaplan–Meier']) expect(methods).toContain(part);
    expect(words({ test: 'gehan', ties: 'breslow' }, twoRows, [...ROLES, 'stratum']).methods).toMatch(/stratified Gehan–Breslow.*stratified Cox.*Breslow method for ties/);
    expect(words({ direction: 'events' }).methods).toContain('1 − survival');
  });
  it('describes competing risks', () => {
    const rows = Array.from({ length: 60 }, (_, i) => [i % 2 ? 'Drug' : 'Placebo', 1 + ((i * 7) % 40), ['Censored', 'Relapse', 'Death'][i % 3]!]);
    const w = words({ kind: 'competing', cause: 'Relapse' }, rows);
    expect(w.methods).toMatch(/Aalen–Johansen.*Gray’s test.*Fine–Gray/);
    expect(w.legend).toContain('Cumulative incidence of relapse in 2 groups');
    expect(w.legend).toContain('sHR, subdistribution hazard ratio');
    expect(w.tables.map((t) => t.title)).toEqual(expect.arrayContaining(['Cumulative incidence, %: Death', 'Subdistribution hazard ratio: Relapse', 'Cause-specific hazard ratio: Death']));
  });
  it('gives the numbers of the figure', () => {
    const w = words({ showMedian: true });
    expect(w.tables.map((t) => t.title)).toEqual(['Patients and follow-up', 'Survival, %', 'Comparison of the groups', 'Observed and expected events', 'Hazard ratio',
      expect.stringContaining('Restricted mean'), 'Time by which a percentage of patients had the event', 'Number at risk']);
    expect(w.legend).toMatch(/Hazard ratio \d\.\d\d \(95% CI .*\) for Drug against Placebo; log-rank test P [=<]/);
    expect(w.alt).toMatch(/^Kaplan–Meier survival curves for/);
  });
});

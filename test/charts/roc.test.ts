import { describe, expect, it } from 'vitest';
import type { RocResult } from '@charts/roc/compute';
import { rocCompute } from '@charts/roc/compute';
import { rocDescribe } from '@charts/roc/describe';
import { interrupted, placeLabels } from '@charts/roc/labels';
import { rocGallery } from '@charts/roc/samples';
import { COMPARISONS, CUTOFF_LABELS, CUTOFFS, INTERVALS, rocSpec } from '@charts/roc/spec';
import { readableCutoff } from '@charts/roc/text';
import { viewTable } from '@core/data/dataset';
import { LEGEND_POSITIONS } from '@core/legend';
import type { SceneNode } from '@core/scene/types';
import { DEFAULT_STYLE } from '@core/style';
import { plainText } from '@core/text/rich';
import reference from '../reference/roc.json';
import { type Cells, drawChart, expectClean, makeData, random, tableOf } from '../support/figures';

const draw = (spec: object, roles: string[], rows: Cells, options = {}) => drawChart<RocResult>('roc', spec, roles, rows, options);

const allText = (nodes: readonly SceneNode[]): string[] => nodes.flatMap((n) => (n.kind === 'text' ? [plainText(n.text).replaceAll('\u00A0', ' ')] : n.kind === 'group' ? allText(n.children) : []));

/** pROC's data on haemorrhages, as in the reference values. */
const asah: Cells = reference.sah.map((r) => [r.outcome ? 'Poor' : 'Good', r.s100b, r.ndka, r.wfns, r.female ? 'Female' : 'Male']);
const THREE = ['outcome', 'value', 'value', 'value', 'group'];
const spec = (patch: object = {}) => rocSpec.read({ ...rocSpec.default(), ...patch });
const messages = (r: RocResult) => r.issues.map((i) => i.message).join('\n');

describe('what is worked out', () => {
  it('draws a curve for each test, and says which class is disease', () => {
    const r = rocCompute(tableOf(THREE, asah), spec());
    expect(r.names).toEqual(['value 1', 'value 2', 'value 3']);
    expect(r.positive).toBe('Poor');
    expect(r.curves.map((c) => c.auc.toFixed(4))).toEqual(['0.7314', '0.6120', '0.8237']);
    expect(r.curves[0]!.roc).toMatchObject({ cases: 41, controls: 72 });
    expect(r.comparisons).toMatchObject({ method: 'delong', used: 113, leftOut: 0 });
  });

  it('splits patients by group, and tests in groups', () => {
    const roles = ['outcome', 'value', 'group'];
    const rows = asah.map((row) => [row[0]!, row[1]!, row[4]!]);
    const byGroup = rocCompute(tableOf(roles, rows), spec());
    expect(byGroup.by).toBe('groups');
    expect(byGroup.names.sort()).toEqual(['Female', 'Male']);
    expect(byGroup.comparisons!.pairs[0]!.paired).toBe(false);
    const both = rocCompute(tableOf(THREE, asah), spec({ curvesBy: 'both', comparison: 'pairs' }));
    expect(both.curves).toHaveLength(6);
    expect(both.comparisons!.pairs.filter((p) => p.paired)).toHaveLength(6);
    expect(both.comparisons!.pairs).toHaveLength(15);
    expect(both.comparisons!.overall!.df).toBe(5);
  });

  it('leaves hidden curves out of the comparison', () => {
    const r = rocCompute(tableOf(THREE, asah), spec({ groups: { styles: { 'value 3': { hidden: true } } } }));
    expect(r.names).toHaveLength(3);
    expect(r.curves).toHaveLength(2);
    expect(r.comparisons!.overall!.chi2).toBeNull();
  });

  it('compares pairs on the patients who had both tests', () => {
    const rows = asah.map((row, i) => (i % 9 === 0 ? [row[0]!, row[1]!, '', row[3]!] : i % 14 === 5 ? [row[0]!, row[1]!, row[2]!, 'n/a'] : row.slice(0, 4)));
    const roles = THREE.slice(0, 4);
    const r = rocCompute(tableOf(roles, rows), spec({ comparison: 'pairs' }));
    expect(r.comparisons!.leftOut).toBeGreaterThan(0);
    expect(messages(r)).toContain('have no value and are left out');
    // The pair (1, 3) must not lose the patients who only lack test 2.
    const alone = rocCompute(tableOf(['outcome', 'value', 'value'], rows.map((row) => [row[0]!, row[1]!, row[3]!])), spec());
    expect(r.comparisons!.pairs[1]!.test.p).toBeCloseTo(alone.comparisons!.pairs[0]!.test.p, 12);
    const complete = rocCompute(tableOf(roles, rows), spec({ completeOnly: true }));
    expect(new Set(complete.curves.map((c) => c.roc.cases + c.roc.controls)).size).toBe(1);
  });

  it('reads the direction from the medians, and obeys a typed one', () => {
    const flipped = asah.map((row) => [row[0]!, -Number(row[1])]);
    const r = rocCompute(tableOf(['outcome', 'value'], flipped), spec());
    expect(r.directions).toEqual([{ marker: 'value 1', direction: 'lower', automatic: true }]);
    expect(r.curves[0]!.auc).toBeCloseTo(0.7314, 4);
    expect(messages(r)).toContain('lower in patients with the disease');
    const forced = rocCompute(tableOf(['outcome', 'value'], flipped), spec({ directions: { 'value 1': 'higher' } }));
    expect(forced.curves[0]!.auc).toBeCloseTo(1 - 0.7314, 4);
    expect(messages(forced)).toContain('below 0.5');
  });

  it('flags cells it cannot read and rows without an outcome', () => {
    const r = rocCompute(tableOf(['outcome', 'value'], [...asah.map((row) => [row[0]!, row[1]!]), ['Good', 'abc'], ['', 0.4]]), spec());
    expect(r.issues.find((i) => i.role === 'value')?.message).toContain('“abc” is not a number');
    expect(messages(r)).toContain('1 row does not say');
    expect(r.curves[0]!.roc.controls).toBe(72);
  });

  it('keeps cut-offs short without moving a patient to the other side', () => {
    const rng = random(5);
    for (let i = 0; i < 40; i += 1) {
      const scale = 10 ** rng.int(-4, 4);
      const rows = Array.from({ length: 60 }, (_, n) => [n % 2, Number(((n % 2) * 0.8 + rng.normal() + 5).toPrecision(9)) * scale]);
      const r = rocCompute(tableOf(['outcome', 'value'], rows), spec({ cutoff: 'youden', directions: { 'value 1': rng.pick(['higher', 'lower']) } }));
      const [curve] = r.curves;
      if (!curve?.cutoff) continue;
      const { value } = readableCutoff(curve);
      const positive = rows.filter(([, v]) => (curve.data.direction === 'higher' ? v! >= value : v! <= value));
      expect(positive.filter(([d]) => d).length).toBe(curve.cutoff.tp);
      expect(positive.filter(([d]) => !d).length).toBe(curve.cutoff.fp);
    }
  });

  it('gives a perfect test no interval, and says why', () => {
    const r = rocCompute(tableOf(['outcome', 'value'], Array.from({ length: 30 }, (_, i) => [i < 12 ? 1 : 0, i < 12 ? 50 + i : i])), spec({ cutoff: 'youden' }));
    expect(r.curves[0]!.auc).toBe(1);
    expect(r.curves[0]!.area.low).toBeNaN();
    expect(messages(r)).toContain('no confidence interval');
  });

  it('says what to do when there is nothing to draw', () => {
    expect(rocCompute(tableOf(['outcome', 'value'], []), spec()).empty).toContain('one row per patient');
    expect(rocCompute(tableOf(['outcome'], [[1], [0]]), spec()).empty).toContain('test results');
    expect(rocCompute(tableOf(['outcome', 'value'], [[1, 3], [1, 4]]), spec()).empty).toBeTruthy();
    expect(rocCompute(tableOf(['outcome', 'value'], [[1, ''], [0, 4]]), spec()).empty).toBeTruthy();
  });

  it('ignores a part of the area that ends before it starts', () => {
    const r = rocCompute(tableOf(THREE, asah), spec({ area: 'partial', partialFrom: 0.9, partialTo: 0.5 }));
    expect(messages(r)).toContain('has to end above where it starts');
    expect(r.curves[0]!.area.value).toBeCloseTo(0.7314, 4);
  });

  it('is quick enough for two thousand patients, and quicker the second time', () => {
    const rng = random(3);
    const rows = Array.from({ length: 2000 }, (_, i) => [i % 3 ? 0 : 1, rng.normal() + (i % 3 ? 0 : 1), rng.normal() + (i % 3 ? 0 : 0.7)]);
    const table = tableOf(['outcome', 'value', 'value'], rows);
    rocCompute(table, spec({ band: true }));
    const start = performance.now();
    rocCompute(table, spec({ band: true, cutoff: 'youden' }));
    expect(performance.now() - start).toBeLessThan(150);
  });
});

describe('what the figure says', () => {
  it('writes the area, the interval and the cut-off', () => {
    const { scene } = draw({ cutoff: 'youden', cutoffLabel: 'short' }, ['outcome', 'value'], asah.map((r) => [r[0]!, r[1]!]));
    const words = allText(scene.nodes);
    expect(words).toContain('AUC 0.73 (95% CI 0.63–0.83)');
    expect(words.some((w) => /^≥0\.22 \(0\.81, 0\.63\)$/.test(w))).toBe(true);
    expect(words).toContain('1 − specificity');
  });

  it('writes comparisons', () => {
    const roles = THREE.slice(0, 4);
    const rows = asah.map((r) => r.slice(0, 4));
    const seen = (patch: object) => allText(draw(patch, roles, rows).scene.nodes).join('|');
    expect(seen({})).toMatch(/Overall DeLong test: P [=<]/);
    expect(seen({ comparison: 'pairs' })).toMatch(/value 1 vs value 2: P = /);
    expect(seen({ comparison: 'reference' })).toContain('P vs reference');
    expect(seen({ comparison: 'none' })).not.toContain('P ');
  });

  it('puts specificity from 1 to 0 when asked', () => {
    const { scene } = draw({ axis: 'specificity' }, ['outcome', 'value'], asah.map((r) => [r[0]!, r[1]!]));
    const at: Record<string, number> = {};
    const walk = (nodes: readonly SceneNode[], dx = 0) => nodes.forEach((n) => {
      if (n.kind === 'group') walk(n.children, dx + (n.dx ?? 0));
      else if (n.kind === 'text' && n.anchor === 'middle' && !n.rotate) at[n.text] = n.x + dx;
    });
    walk(scene.nodes);
    expect(at['0.8']).toBeLessThan(at['0.2']!);
  });

  it('tells everything in the results', () => {
    const chosen = spec({ cutoff: 'youden', comparison: 'pairs', prevalence: 0.1 });
    const result = rocCompute(tableOf(THREE.slice(0, 4), asah.map((r) => r.slice(0, 4))), chosen);
    const told = rocDescribe(result, chosen, { style: DEFAULT_STYLE });
    expect(told.tables.map((t) => t.title)).toEqual(['Area under the curve', 'Comparison of curves', 'At the cut-off',
      'All cut-offs: value 1', 'All cut-offs: value 2', 'All cut-offs: value 3']);
    expect(told.methods).toMatch(/DeLong.*Holm.*Youden.*Bayes/s);
    expect(told.legend).toContain('41 patients classed as Poor and 72 as Good');
    expect(told.alt).toContain('0.73 (0.63–0.83)');
    expect(JSON.stringify(told)).not.toMatch(/NaN|undefined|\*|\bInfinity/);
    for (const table of told.tables) for (const row of table.rows) expect(row).toHaveLength(table.columns.length);
  });

  it('draws its own examples without a warning', () => {
    for (const { sample } of rocGallery) {
      const { dataset, mapping } = makeData(sample.columns.map((c) => c.role), sample.rows);
      const r = rocCompute(viewTable(dataset, mapping), spec({ ...sample.spec }));
      expect(r.empty).toBeUndefined();
      expect(r.issues).toEqual([]);
    }
  });
});

describe('labels', () => {
  it('leaves gaps in a line where words stand', () => {
    const box = (x: number) => ({ x, y: -1, width: 2, height: 2 });
    expect(interrupted([0, 0], [10, 0], [box(2), box(3), box(20)])).toEqual([[[0, 0], [2, 0]], [[5, 0], [10, 0]]]);
    expect(interrupted([0, 0], [10, 0], [{ x: -1, y: -1, width: 12, height: 2 }])).toEqual([]);
  });

  it('gives up when there is no room', () => {
    const plot = { x: 0, y: 0, width: 100, height: 100 };
    const ask = (width: number) => placeLabels([{ at: [50, 50], width, height: 10 }], { plot, blocked: [], lines: [], gap: 5 })[0];
    expect(ask(30)).toMatchObject({ leader: null });
    expect(ask(300)).toBeNull();
  });
});

describe('any figure', () => {
  it('stays clean whatever the data and settings', () => {
    const rng = random(2024);
    const legends = LEGEND_POSITIONS.map((p) => p.value);
    for (let i = 0; i < 260; i += 1) {
      const curves = rng.int(1, 5);
      const grouped = rng.next() < 0.25;
      const n = rng.int(12, 70);
      const quality = rng.next() * 2.4 - 0.2;
      const magnitude = 10 ** rng.int(-5, 6);
      const ties = rng.next() < 0.3;
      const rows = Array.from({ length: n }, (_, r) => {
        const sick = r % 5 < 2;
        const values = Array.from({ length: curves }, () => {
          const v = (rng.normal() + (sick ? quality * rng.next() * 1.4 : 0) + 3) * magnitude;
          return rng.next() < 0.04 ? '' : ties ? Math.round(v / magnitude) * magnitude : Number(v.toPrecision(5));
        });
        return [sick ? 'yes' : 'no', ...values, ...(grouped ? [`G${r % 3}`] : [])];
      });
      const roles = ['outcome', ...Array.from({ length: curves }, () => 'value'), ...(grouped ? ['group'] : [])];
      const chosen = {
        curvesBy: rng.pick(['auto', 'both', 'groups', 'markers']), comparison: rng.pick(COMPARISONS), cutoff: rng.pick(CUTOFFS), cutoffLabel: rng.pick(CUTOFF_LABELS),
        crosshair: rng.next() < 0.3, cutoffTarget: rng.pick([0.5, 0.8, 0.9, 1]), interval: i % 6 ? rng.pick(['delong', 'logit', 'hanley']) : rng.pick(INTERVALS),
        curve: i % 9 ? 'empirical' : 'smooth', area: i % 11 ? 'full' : 'partial', partialFrom: rng.pick([0, 0.5, 0.8]), partialAxis: rng.pick(['specificity', 'sensitivity']),
        partialCorrected: rng.next() < 0.7, band: i % 13 === 0, shade: rng.next() < 0.3, axis: rng.pick(['falsePositive', 'specificity']), percent: rng.next() < 0.4,
        legend: rng.pick(legends), showAreaP: rng.next() < 0.3, showInterval: rng.next() < 0.8, decimals: rng.pick([null, 1, 3, 4]), diagonal: rng.next() < 0.85,
        x: { title: rng.next() < 0.2 ? rng.label(8) : '', min: rng.next() < 0.1 ? 0.2 : null, grid: rng.next() < 0.2 }, y: { max: rng.next() < 0.1 ? 0.7 : null },
        groups: { styles: Object.fromEntries(roles.map((_, c) => [`value ${c}`, { label: rng.next() < 0.6 ? rng.label(6) : '' }])) }
      };
      const { scene, result } = draw(chosen, roles, rows, {
        widthMm: rng.pick([40, 60, 84, 120, 174, 260]), heightMm: rng.pick([null, null, null, 60, 120]),
        style: { fontSize: rng.pick([6, 8, 8, 10]), font: rng.pick(['arimo', 'tinos'] as const) }
      });
      expectClean(scene, `figure ${i}: ${JSON.stringify(chosen)} ${messages(result)}`);
      expect(allText(scene.nodes).join(' ')).not.toMatch(/NaN|undefined|Infinity/);
    }
  }, 120_000);
});

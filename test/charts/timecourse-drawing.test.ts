import { describe, expect, it } from 'vitest';
import { timecourse } from '@charts/timecourse';
import type { TimeResult } from '@charts/timecourse/compute';
import type { TimeSpec } from '@charts/timecourse/spec';
import { collectText } from '@core/scene/bounds';
import type { Scene, SceneNode } from '@core/scene/types';
import { DEFAULT_STYLE } from '@core/style';
import { type Cells, drawChart, expectClean, random } from '../support/figures';
import { makeCourse } from '../support/timecourse';

const ROLES = ['time', 'value', 'group', 'id'];
/** Two or more arms of ten, the later ones falling further. */
const rows = (arms: readonly string[], times: readonly (string | number)[], n = 10): Cells => {
  const r = random(4);
  return arms.flatMap((arm, g) => Array.from({ length: n }, (_, i) => {
    const own = r.normal() * 2;
    return times.map((t, k) => [t, (60 + own + r.normal() - g * k * 3).toFixed(1), arm, `${g}-${i}`]);
  }).flat());
};
const draw = (settings: object, table: Cells, widthMm = 84) => drawChart<TimeResult>('timecourse', settings, ROLES, table, { widthMm });
const all = (scene: Scene): SceneNode[] => {
  const walk = (nodes: readonly SceneNode[]): SceneNode[] => nodes.flatMap((n) => (n.kind === 'group' ? [n, ...walk(n.children)] : [n]));
  return walk(scene.nodes);
};
const texts = (scene: Scene) => collectText(scene.nodes, scene.family);
const has = (scene: Scene, target: string) => all(scene).filter((n) => n.target === target);

describe('time course: drawing', () => {
  it('never overlaps or cuts off text, over many generated figures', () => {
    for (let seed = 1; seed <= 320; seed += 1) {
      const { roles, rows: table, settings, options } = makeCourse(random(seed));
      const context = `seed ${seed} ${JSON.stringify(settings)} ${options.widthMm} mm`;
      const { scene, result, spec } = drawChart<TimeResult>('timecourse', settings, roles, table, options);
      expect(texts(scene).some((t) => t.node.text.includes('could not be drawn')), context).toBe(false);
      expectClean(scene, context);
      const d = timecourse.describe(result, spec as TimeSpec, { style: { ...DEFAULT_STYLE, ...options.style } });
      for (const t of d.tables) for (const row of t.rows) expect(row, context).toHaveLength(t.columns.length);
      expect(JSON.stringify(d), context).not.toMatch(/NaN|undefined|Infinity|\*[A-Za-zP]/);
    }
  });

  it('sets error bars side by side, and joins them again without', () => {
    const table = rows(['A', 'B', 'C'], [0, 4, 8]);
    const places = (settings: object) => new Set(has(draw(settings, table).scene, 'time.errors').flatMap((n) => (n.kind === 'line' && n.x1 === n.x2 ? [n.x1.toFixed(2)] : [])));
    expect(places({}).size).toBe(9);
    expect(places({ dodge: false }).size).toBe(3);
  });

  it('spaces numbers true to scale and names evenly, unless told otherwise', () => {
    const at = (times: (string | number)[], settings: object = {}) => {
      const { scene } = draw({ ...settings, legend: 'none' }, rows(['A'], times));
      const x = times.map((t) => texts(scene).find((n) => n.node.text === String(t).replace('Week ', settings && 'spacing' in settings && settings.spacing === 'scale' ? '' : 'Week '))!.node.x);
      return (x[2]! - x[1]!) / (x[1]! - x[0]!);
    };
    expect(at([0, 4, 12])).toBeCloseTo(2, 6);
    expect(at([0, 4, 12], { spacing: 'even' })).toBeCloseTo(1, 6);
    expect(at(['Week 1', 'Week 2', 'Week 4'])).toBeCloseTo(1, 6);
    expect(at(['Week 1', 'Week 2', 'Week 4'], { spacing: 'scale' })).toBeCloseTo(2, 6);
  });

  it('writes the names beside the lines, or in a legend when they do not fit', () => {
    const arms = ['Placebo', 'Low dose', 'High dose'];
    const { scene, warnings } = draw({ direct: true }, rows(arms, [0, 4, 8]));
    const heights = arms.map((a) => texts(scene).find((t) => t.node.text === a)!.node.y);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
    expect(warnings).toEqual([]);
    const many = Array.from({ length: 24 }, (_, i) => `Arm ${i + 1}`);
    const crowded = draw({ direct: true }, rows(many, [0, 4], 3));
    expect(crowded.warnings.join()).toContain('in a legend');
    expectClean(crowded.scene);
  });

  it('keeps names in the order of their lines when these run off the axis', () => {
    const arms = ['Placebo', 'Low dose', 'High dose'];
    const { scene, warnings } = draw({ direct: true, marks: 'none', y: { max: 30, min: 20 } }, rows(arms, [0, 4, 8]));
    const heights = arms.map((a) => texts(scene).find((t) => t.node.text === a)!.node.y);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
    expect(arms.flatMap((a) => has(scene, `series:${a}`)).filter((n) => n.kind === 'line')).toEqual([]);
    expect(warnings.join()).toContain('outside the limits');
  });

  it('shades a period, names it above the plot, and lists the number measured', () => {
    const { scene } = draw({ periods: [{ from: '4', to: '8', label: 'Infusion', color: null }], showN: true, reference: 50, referenceLabel: 'Target' }, rows(['A', 'B'], [0, 4, 8, 12]));
    const [shade] = has(scene, 'time.periods').filter((n) => n.kind === 'rect') as { x: number; width: number }[];
    const tick = (label: string) => texts(scene).find((t) => t.node.text === label && t.node.target === 'axis.x')!.node.x;
    expect(shade!.x).toBeCloseTo(tick('4'), 3);
    expect(shade!.x + shade!.width).toBeCloseTo(tick('8'), 3);
    expect(texts(scene).map((t) => t.node.text)).toEqual(expect.arrayContaining(['Infusion', 'Number measured', 'Target']));
    expect(has(scene, 'time.counts').filter((n) => n.kind === 'text' && n.text === '10')).toHaveLength(8);
  });

  it('puts signs above the points they are about', () => {
    const table = rows(['A', 'B'], [0, 4, 8]);
    const { scene, result } = draw({}, table);
    expect(result.analysis.between.every((t) => t.p < 0.05)).toBe(true);
    const signs = has(scene, 'time.signs') as { x: number; y: number }[];
    expect(signs).toHaveLength(2);
    for (const s of signs) {
      const near = has(scene, 'series:A').flatMap((n) => (n.kind === 'circle' && Math.abs(n.cx - s.x) < 12 ? [n.cy] : []));
      expect(s.y).toBeLessThan(Math.min(...near));
    }
  });
});

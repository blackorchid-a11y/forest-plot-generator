import { describe, expect, it } from 'vitest';
import { categorySize, fittingTicks, rowsSize, xAxisOverhang } from '@core/axis/draw';
import { makeScale, resolveDomain, tickLabels } from '@core/axis/scale';
import type { LayoutContext } from '@core/chart/contract';
import { layoutFrame } from '@core/chart/frame';
import { layoutLegend, type LegendEntry } from '@core/legend';
import { nodeBounds } from '@core/scene/bounds';
import { corners, hatch } from '@core/scene/hatch';
import type { SceneNode, TextNode } from '@core/scene/types';
import { DEFAULT_STYLE, textSizes } from '@core/style';
import { axisField } from '@core/spec';

const ctx: LayoutContext = { style: DEFAULT_STYLE, sizes: textSizes(DEFAULT_STYLE), width: 240, height: null };
const texts = (nodes: readonly SceneNode[]): TextNode[] => nodes.flatMap((n) => (n.kind === 'group' ? texts(n.children) : n.kind === 'text' ? [n] : []));
const options = axisField().default();
const number = (values: number[], title = 'Value') => ({ kind: 'number' as const, title, request: { values, options, includeZero: true } });
const names = (labels: string[], sublabels?: string[]) => ({ kind: 'category' as const, title: '', labels, sublabels });

describe('names on a category axis', () => {
  it('wrap, then slant, then stand up and shrink as room runs out', () => {
    const labels = ['Drug 10 mg', 'Placebo', 'Usual care'];
    expect(categorySize(labels, 80, '', 240, ctx)).toMatchObject({ turn: 0, lines: [['Drug 10 mg'], ['Placebo'], ['Usual care']] });
    expect(categorySize(labels, 36, '', 240, ctx).lines[0]).toEqual(['Drug 10', 'mg']);
    expect(categorySize(labels, 20, '', 240, ctx)).toMatchObject({ turn: 45, size: 8 });
    expect(categorySize(labels, 10, '', 240, ctx)).toMatchObject({ turn: 90, size: 8, overhang: 0 });
    expect(categorySize(labels, 6, '', 240, ctx).size).toBeLessThan(6);
  });
  it('take a second line, and stop being editable when it has to join the name', () => {
    const flat = categorySize(['A', 'B'], 80, '', 160, ctx, ['*n* = 4', '*n* = 5']);
    expect(flat).toMatchObject({ sublines: [['*n* = 4'], ['*n* = 5']], editable: true });
    expect(flat.height).toBeGreaterThan(categorySize(['A', 'B'], 80, '', 160, ctx).height);
    expect(categorySize(['Pneumonia'], 14, '', 160, ctx, ['*n* = 4'])).toMatchObject({ lines: [['Pneumonia, *n* = 4']], editable: false });
  });
  it('stand left of a graph that lies on its side', () => {
    const rows = rowsSize(['Supervised exercise and diet', 'Diet'], 40, '', 80, 60, ctx, ['*n* = 4', '*n* = 5']);
    expect(rows.lines[0]!.length).toBeGreaterThan(1);
    expect(rows.sublines).toEqual([['*n* = 4'], ['*n* = 5']]);
    const frame = layoutFrame({ x: number([0, 30]), y: names(['First', 'Second']) }, { ...ctx, height: 120 });
    expect(frame.centres[0]).toBeLessThan(frame.centres[1]!);
    expect(frame.band * 2).toBeCloseTo(frame.plot.height, 9);
    const first = texts(frame.front).find((t) => t.text === 'First')!;
    expect(first.x).toBeLessThan(frame.plot.x);
    expect(first.y).toBeCloseTo(frame.centres[0]!, -1);
  });
});

describe('ticks at chosen places', () => {
  const visits = (plain: boolean) => resolveDomain({ values: [0, 24], plain, padding: 0, toTicks: false, options: { ...options, ticks: [0, 0.5, 1, 2, 4, 8, 24] } });

  it('are written as they are when asked', () => {
    expect(tickLabels(visits(true))).toEqual(['0', '0.5', '1', '2', '4', '8', '24']);
    expect(tickLabels(visits(false))[1]).toBe('0.5');
    expect(tickLabels(visits(false))[2]).toBe('1.0');
  });

  it('keep both ends and whatever fits between when they are crowded and uneven', () => {
    const shown = (width: number) => fittingTicks(makeScale(visits(true), 0, width), ctx).map((t) => t.value);
    expect(shown(1000)).toEqual([0, 0.5, 1, 2, 4, 8, 24]);
    expect(shown(120)).toEqual([0, 2, 4, 8, 24]);
    expect(shown(30)).toEqual([0, 8, 24]);
  });
});

describe('room at the edges of a figure', () => {
  it('is left for the last tick label of a horizontal axis', () => {
    const domain = resolveDomain({ values: [0, 5e8], options: { ...options, max: 5e8 }, count: 3 });
    expect(xAxisOverhang(domain, 200, ctx).right).toBeGreaterThan(10);
    const frame = layoutFrame({ x: { ...number([0, 5e8]), request: { values: [0, 5e8], options: { ...options, max: 5e8 } } }, y: names(['A']) }, { ...ctx, height: 80 });
    for (const node of texts(frame.front)) expect(nodeBounds(node, 'arimo')!.x + nodeBounds(node, 'arimo')!.width).toBeLessThanOrEqual(240);
  });
  it('makes a figure taller when the height asked for does not hold the texts', () => {
    const frame = layoutFrame({ x: names(['A', 'B']), y: number([1, 2]), notes: Array.from({ length: 8 }, (_, i) => `Note ${i}`) }, { ...ctx, height: 60 });
    expect(frame.height).toBeGreaterThan(100);
    expect(frame.plot.height).toBeGreaterThanOrEqual(24);
  });
});

describe('legend', () => {
  const entry = (label: string, more: Partial<LegendEntry> = {}): LegendEntry => ({ label, color: '#1B5FAA', key: 'swatch', edit: 'x', ...more });
  it('continues labels that are too long on the next line', () => {
    const long = layoutLegend([entry('Glomerulonephritis and other kidney disease'), entry('None')], 90, ctx);
    expect(long.width).toBeLessThanOrEqual(90);
    const found = texts(long.nodes);
    expect(found.length).toBeGreaterThan(2);
    // The next entry starts below the last line, and only whole labels can be edited in place.
    expect(found.at(-1)!.y).toBeGreaterThan(found.at(-2)!.y + 5);
    expect(found.map((t) => t.edit)).toEqual([...found.slice(1).map(() => undefined), 'x']);
  });
  it('goes above the plot when it does not fit inside', () => {
    const entries = Array.from({ length: 9 }, (_, i) => entry(`Group ${i}`));
    const frame = layoutFrame({ x: names(['A']), y: number([1]), legend: { entries, position: 'inside-top-left' } }, { ...ctx, height: 100 });
    const lowest = Math.max(...texts(frame.front).filter((t) => t.text.startsWith('Group')).map((t) => t.y));
    expect(lowest).toBeLessThan(frame.plot.y);
  });
  it('shows line patterns on its swatches', () => {
    const children = (e: LegendEntry) => (layoutLegend([e], 200, ctx).nodes[0] as { children: SceneNode[] }).children.length;
    expect(children(entry('A', { hatch: { pattern: 1, stroke: '#FFFFFF' } }))).toBeGreaterThan(children(entry('A')));
  });
});

describe('line patterns', () => {
  const box = corners(10, 20, 40, 30);
  it('stay inside the shape, whatever the pattern', () => {
    expect(hatch(box, 0, { spacing: 4, stroke: '#000000', strokeWidth: 0.5 })).toEqual([]);
    for (let index = 1; index <= 6; index += 1) {
      const bounds = hatch(box, index, { spacing: 4, stroke: '#000000', strokeWidth: 0 }).map((n) => nodeBounds(n, 'arimo')!);
      expect(bounds.length).toBeGreaterThan(0);
      for (const b of bounds) {
        expect(b.x).toBeGreaterThanOrEqual(10 - 1e-6);
        expect(b.x + b.width).toBeLessThanOrEqual(50 + 1e-6);
        expect(b.y).toBeGreaterThanOrEqual(20 - 1e-6);
        expect(b.y + b.height).toBeLessThanOrEqual(50 + 1e-6);
      }
    }
  });
});

describe('automatic limits', () => {
  it('always end on ticks, also when reaching for a tick makes the step larger', () => {
    expect(resolveDomain({ values: [45.2, 58.6], options })).toMatchObject({ min: 40, max: 60 });
    const low = [0, 3.1, 44.7, 45.2, 812, -7.3];
    for (const count of [3, 4, 5, 6, 8]) {
      for (const start of low) {
        for (let width = 0.07; width < 3000; width *= 1.37) {
          const { min, max, ticks } = resolveDomain({ values: [start, start + width], options, count });
          expect([ticks[0], ticks.at(-1)], `${start} + ${width}, ${count}`).toEqual([min, max]);
          expect(min).toBeLessThanOrEqual(start);
          expect(max).toBeGreaterThanOrEqual(start + width);
        }
      }
    }
  });
});

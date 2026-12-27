import { describe, expect, it } from 'vitest';
import { tickLabels } from '@core/axis/scale';
import type { LayoutContext } from '@core/chart/contract';
import { type CategoricalAxis, layoutFrame, type NumericAxis } from '@core/chart/frame';
import { layoutFrameWithText } from '@core/chart/statText';
import { layoutLegend, type LegendEntry } from '@core/legend';
import { collectText } from '@core/scene/bounds';
import { hatch } from '@core/scene/hatch';
import { DEFAULT_STYLE, textSizes } from '@core/style';

// The parts that graphs share: the frame, the key, patterns and written results.

const ctx: LayoutContext = { width: 240, height: null, style: DEFAULT_STYLE, sizes: textSizes(DEFAULT_STYLE) };
const number = (values: number[], rest: Partial<NumericAxis> = {}): NumericAxis => ({
  kind: 'number', title: '', request: { values, options: { scale: 'linear', min: null, max: null, ticks: [] } }, ...rest
});
const names = (labels: string[], rest: Partial<CategoricalAxis> = {}): CategoricalAxis => ({ kind: 'category', labels, title: '', ...rest });
const words = (nodes: Parameters<typeof collectText>[0]) => collectText(nodes, 'arimo').map((t) => t.node.text);

describe('the frame of a graph', () => {
  it('puts the first name of a sideways graph at the top, with its number beneath', () => {
    const frame = layoutFrame({ x: number([0, 10]), y: names(['First', 'Second'], { small: ['(n = 4)', ''], rowHeight: 30 }) }, ctx);
    expect(frame.centres[0]).toBeLessThan(frame.centres[1]!);
    expect(frame.plot.height).toBeCloseTo(60, 6);
    expect(words(frame.front)).toEqual(expect.arrayContaining(['First', '(n = 4)', 'Second']));
  });

  it('turns the y axis round, and leaves the minus sign out, when asked', () => {
    const turned = layoutFrame({ x: number([0, 1]), y: number([0, 1], { reverse: true }) }, ctx);
    expect(turned.y.at(0)).toBeLessThan(turned.y.at(1));
    const both = layoutFrame({ x: number([-50, 50], { absolute: true }), y: names(['A']) }, ctx);
    expect(words(both.front).some((w) => w.includes('−'))).toBe(false);
    expect(words(both.front).filter((w) => w === '50')).toHaveLength(2);
  });

  it('keeps the last tick label on the page and separates thousands as in the rest of the figure', () => {
    const frame = layoutFrame({ x: number([0, 150000]), y: names(['A']) }, ctx);
    expect(tickLabels(frame.x).at(-1)).toMatch(/^\d{3}\u2009000$/);
    for (const { box } of collectText(frame.front, 'arimo')) expect(box.x + box.width).toBeLessThanOrEqual(ctx.width);
  });

  it('says when names had to be cut', () => {
    const labels = Array.from({ length: 30 }, (_, i) => `A rather long name ${i}`);
    expect(layoutFrame({ x: names(labels), y: number([0, 1]) }, ctx).namesCut).toBe(true);
    expect(layoutFrame({ x: names(['A', 'B']), y: number([0, 1]) }, ctx).namesCut).toBe(false);
  });

  it('moves a key that is too large for its place below the graph', () => {
    const entries = Array.from({ length: 4 }, (_, i): LegendEntry => ({ key: 'swatch', label: `Quite a long name for group ${i}`, color: '#000000' }));
    const frame = layoutFrame({ x: number([0, 1]), y: number([0, 1]), legend: { entries, position: 'inside-top-right' } }, { ...ctx, width: 130 });
    expect(frame.legendBox).toBeNull();
    expect(frame.legendMoved).toBe(true);
    expect(frame.insets.bottom).toBeGreaterThan(40);
  });
});

describe('the key', () => {
  const entry = (label: string, rest: Partial<LegendEntry> = {}): LegendEntry => ({ key: 'swatch', label, color: '#1B5FA8', ...rest });

  it('writes small print apart, so that only the name is edited', () => {
    const texts = collectText(layoutLegend([entry('Drug', { small: '(n = 40)', edit: 'series:Drug' })], 200, ctx).nodes, 'arimo').map((t) => t.node);
    expect(texts.map((t) => [t.text, t.edit])).toEqual([['Drug', 'series:Drug'], ['(n = 40)', undefined]]);
  });

  it('gives the title a line of its own when the rest does not fit beside it', () => {
    const entries = [entry('Dose', { key: 'title' }), entry('Placebo'), entry('Low dose'), entry('High dose')];
    const rows = (width: number) => new Set(collectText(layoutLegend(entries, width, ctx).nodes, 'arimo').map((t) => Math.round(t.box.y))).size;
    expect(rows(400)).toBe(1);
    expect(rows(130)).toBeGreaterThan(2);
  });
});

describe('patterns and results in the graph', () => {
  it('keeps the lines of a pattern inside the bar', () => {
    const box = { x: 10, y: 20, width: 33, height: 7 };
    expect(hatch(box, 0, '#000000')).toBeNull();
    for (const kind of [1, 2, 3, 4]) {
      const d = hatch(box, kind, '#000000')!.d;
      expect(d.length).toBeGreaterThan(2);
      for (const [, x, y] of d as [string, number, number][]) {
        expect(x).toBeGreaterThanOrEqual(box.x - 1e-9);
        expect(x).toBeLessThanOrEqual(box.x + box.width + 1e-9);
        expect(y).toBeGreaterThanOrEqual(box.y - 1e-9);
        expect(y).toBeLessThanOrEqual(box.y + box.height + 1e-9);
      }
    }
  });

  it('writes results in a free corner, or above the graph when none is free', () => {
    const spec = { x: number([0, 1]), y: number([0, 1]) };
    const place = (marks: { x: number; y: number; r: number }[]) =>
      layoutFrameWithText(spec, ctx, { lines: ['P = 0.03'], place: 'auto', target: 'stats', marks: () => marks });
    expect(place([]).box).not.toBeNull();
    const crowd = Array.from({ length: 3000 }, (_, i) => ({ x: (i % 60) * 4, y: Math.floor(i / 60) * 4, r: 2 }));
    const above = place(crowd);
    expect(above.box).toBeNull();
    expect(collectText(above.nodes, 'arimo')[0]!.box.y).toBeLessThan(above.frame.plot.y);
  });
});

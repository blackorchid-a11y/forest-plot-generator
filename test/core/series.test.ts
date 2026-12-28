import { describe, expect, it } from 'vitest';
import { resolveSeries, shareSlots } from '@core/chart/series';
import { path, polyline } from '@core/scene/build';
import { inkIn } from '@core/scene/ink';
import { DEFAULT_STYLE, seriesColor } from '@core/style';

const none = { order: [], styles: {} };

describe('colours of a figure', () => {
  it('stay with a name in every graph', () => {
    const slots = shareSlots([['Placebo', 'Drug'], ['Drug', 'Placebo', 'Other'], ['Male', 'Female']]);
    expect([...slots]).toEqual([['Placebo', 0], ['Drug', 1], ['Other', 2], ['Male', 0], ['Female', 1]]);
    const colours = resolveSeries(['Drug', 'Placebo'], none, { ...DEFAULT_STYLE, slots }).map((s) => s.color);
    expect(colours).toEqual([seriesColor(DEFAULT_STYLE, 1), seriesColor(DEFAULT_STYLE, 0)]);
  });
});

describe('data under a legend', () => {
  const plot = { x: 0, y: 0, width: 100, height: 100 };
  const box = { x: 60, y: 10, width: 30, height: 20 };
  const black = { stroke: '#000000' };
  it('is a curve, a mark or a solid area, wherever its corners are', () => {
    expect(inkIn([path(polyline([[0, 100], [100, 0]]), black)], box, plot)).toBe(true);
    expect(inkIn([path(polyline([[0, 100], [50, 50], [100, 50]]), black)], box, plot)).toBe(false);
    expect(inkIn([{ kind: 'circle', cx: 75, cy: 20, r: 1, fill: '#000000' }], box, plot)).toBe(true);
    expect(inkIn([{ kind: 'group', dx: 40, children: [{ kind: 'circle', cx: 35, cy: 20, r: 1, fill: '#000000' }] }], box, plot)).toBe(true);
    const around = path([['M', 50, 0], ['L', 100, 0], ['L', 100, 50], ['L', 50, 50], ['Z']], { fill: '#000000' });
    expect(inkIn([around], box, plot)).toBe(true);
    expect(inkIn([{ ...around, fillOpacity: 0.15 }], box, plot)).toBe(false);
  });
  it('is not a line right across the graph', () => {
    expect(inkIn([{ kind: 'line', x1: 0, y1: 20, x2: 100, y2: 20, ...black }], box, plot)).toBe(false);
    expect(inkIn([{ kind: 'line', x1: 70, y1: 20, x2: 80, y2: 20, ...black }], box, plot)).toBe(true);
  });
});

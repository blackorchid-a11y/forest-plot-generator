import { describe, expect, it } from 'vitest';
import { axisOptions } from '@core/axis/scale';
import type { LayoutContext } from '@core/chart/contract';
import { type FrameSpec, layoutFrame } from '@core/chart/frame';
import { layoutLegend } from '@core/legend';
import { collectText } from '@core/scene/bounds';
import { DEFAULT_STYLE, textSizes } from '@core/style';

const ctx = (width: number, height: number | null = null): LayoutContext => ({ width, height, style: DEFAULT_STYLE, sizes: textSizes(DEFAULT_STYLE) });
const axis = (values: number[], title = 'Title') => ({ kind: 'number' as const, request: { values, options: axisOptions() }, title });
const frame = (spec: Partial<FrameSpec>, width = 240, height: number | null = null) => layoutFrame({ x: axis([0, 1]), y: axis([0, 1]), ...spec }, ctx(width, height));

describe('the frame around a plot', () => {
  it('can run its horizontal axis from high to low', () => {
    const { x, plot } = frame({ x: { ...axis([0, 1]), reversed: true } });
    // The axis itself may reach a little beyond the data.
    expect(x.at(x.max)).toBeCloseTo(plot.x, 6);
    expect(x.at(x.min)).toBeCloseTo(plot.x + plot.width, 6);
    expect(x.at(1)).toBeLessThan(x.at(0));
  });

  it('gives a square plot the height that its side needs', () => {
    const narrow = frame({ square: true }, 200);
    expect(narrow.plot.height).toBeCloseTo(narrow.plot.width, 6);
    expect(narrow.plot.x + narrow.plot.width).toBeGreaterThan(190);
    expect(frame({ square: true, maxSide: 150 }, 500).plot.width).toBeCloseTo(150, 6);
  });

  it('keeps the last tick label and a wide title on the page', () => {
    for (const width of [70, 100, 160]) {
      const { finish } = frame({ x: axis([0, 0.00015], 'Concentration of the drug in plasma') }, width);
      for (const { box } of collectText(finish([]).nodes, DEFAULT_STYLE.font)) {
        expect(box.x).toBeGreaterThanOrEqual(-0.5);
        expect(box.x + box.width).toBeLessThanOrEqual(width + 0.5);
      }
    }
  });
});

describe('a legend', () => {
  const entries = ['Short', 'A rather long name of a group of patients'].map((label) => ({ key: 'marker' as const, label, color: '#000000', edit: `series:${label}` }));

  it('wraps a label that is wider than its room', () => {
    const wide = layoutLegend(entries, 400, ctx(400));
    const tight = layoutLegend(entries, 90, ctx(90));
    expect(wide.width).toBeGreaterThan(90);
    expect(tight.width).toBeLessThanOrEqual(90);
    expect(tight.height).toBeGreaterThan(wide.height * 2);
  });
});

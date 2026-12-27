import { describe, expect, it } from 'vitest';
import { layoutFrame, type FrameSpec } from '@core/chart/frame';
import { type LegendEntry, layoutLegend } from '@core/legend';
import { collectText } from '@core/scene/bounds';
import { axisField } from '@core/spec';
import { DEFAULT_STYLE, textSizes } from '@core/style';
import { measureText } from '@core/text/measure';

const ctx = { style: DEFAULT_STYLE, sizes: textSizes(DEFAULT_STYLE) };
const entry = (label: string): LegendEntry => ({ label, color: '#000000', key: 'line', edit: 'series:a' });

describe('legend', () => {
  it('keeps short names on one line, which can be edited', () => {
    const { nodes, width } = layoutLegend([entry('Drug'), entry('Placebo')], 300, ctx);
    const words = collectText(nodes, DEFAULT_STYLE.font);
    expect(words.map((t) => [t.node.text, t.node.edit])).toEqual([['Drug', 'series:a'], ['Placebo', 'series:a']]);
    expect(width).toBeLessThan(300);
  });

  it('breaks a name that is wider than the space', () => {
    const name = 'Laparoscopic resection with extended lymphadenectomy';
    const legend = layoutLegend([entry(name), entry('Drug')], 120, ctx);
    const words = collectText(legend.nodes, DEFAULT_STYLE.font);
    expect(words.length).toBeGreaterThan(2);
    expect(words.slice(0, -1).map((t) => t.node.text).join(' ')).toBe(name);
    expect(legend.width).toBeLessThanOrEqual(120);
    for (const { box } of words) expect(box.y + box.height).toBeLessThanOrEqual(legend.height + 0.5);
    // The next entry starts below the last line of the one before it.
    expect(words.at(-1)!.box.y).toBeGreaterThan(words.at(-2)!.box.y + 5);
  });
});

describe('frame', () => {
  it('can keep the vertical title beside its axis when something widens the margin', () => {
    const frame = (titleBesideAxis: boolean) => {
      const spec: FrameSpec = {
        x: { kind: 'category', labels: ['a'], title: '' }, y: { kind: 'number', title: 'Survival', request: { values: [0, 100], options: axisField().default() } },
        below: { height: 20, left: 90, draw: () => [] }, titleBesideAxis
      };
      const { front, plot } = layoutFrame(spec, { ...ctx, width: 300, height: null });
      return plot.x - collectText(front, DEFAULT_STYLE.font).find((t) => t.node.text === 'Survival')!.box.x;
    };
    expect(frame(false)).toBeGreaterThan(80);
    expect(frame(true)).toBeLessThan(measureText('100', { family: DEFAULT_STYLE.font, size: 8 }) + 30);
  });
});

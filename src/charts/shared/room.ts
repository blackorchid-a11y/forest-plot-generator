import type { LayoutContext } from '@core/chart/contract';
import type { Frame } from '@core/chart/frame';
import { layoutLegend, type LegendEntry } from '@core/legend';

// Finding room for texts beside and above the data.

/** Something that signs of significance have to stay above: places along the axis and a height in points. */
export interface Obstacle {
  from: number;
  to: number;
  height: number;
}

/** The legend inside the plot is one more thing that brackets have to clear. */
export function insideLegend(frame: Frame, entries: LegendEntry[], ctx: LayoutContext, position: string, upright = true): Obstacle {
  // The same two steps as in the frame: a legend wider than the plot wraps.
  const wide = layoutLegend(entries, frame.width * 0.6, ctx, { column: true });
  const most = frame.plot.width - ctx.sizes.body;
  const size = wide.width > most ? layoutLegend(entries, most, ctx, { column: true }) : wide;
  if (!size.height) return { from: -1, to: -1, height: 0 };
  const pad = ctx.sizes.body;
  const { plot } = frame;
  const span = upright ? size.width + pad : size.height + pad;
  const [first, last] = upright ? [plot.x, plot.x + plot.width] : [plot.y, plot.y + plot.height];
  const atStart = upright ? position.endsWith('left') : position.includes('top');
  const highSide = upright ? position.includes('top') : position.endsWith('right');
  return { from: atStart ? first : last - span, to: atStart ? first + span : last, height: highSide ? (upright ? plot.height : plot.width) : upright ? size.height + pad : size.width + pad };
}

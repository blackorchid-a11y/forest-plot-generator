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

/**
 * Moves things apart that want to stand at `wanted` (their middles), each as
 * little as possible, within the limits. Null when they do not all fit.
 */
export function spread(wanted: readonly number[], sizes: readonly number[], low: number, high: number): number[] | null {
  if (sizes.reduce((a, b) => a + b, 0) > high - low + 1e-6) return null;
  const order = wanted.map((_, i) => i).sort((a, b) => wanted[a]! - wanted[b]!);
  // Blocks of touching things; each stands where its members want to be on average.
  const blocks: { members: number[]; size: number; start: number }[] = [];
  const settle = (members: number[]) => {
    let size = 0;
    let sum = 0;
    for (const i of members) {
      sum += wanted[i]! - (size + sizes[i]! / 2);
      size += sizes[i]!;
    }
    return { members, size, start: Math.max(low, Math.min(high - size, sum / members.length)) };
  };
  for (const i of order) {
    let block = settle([i]);
    while (blocks.length && blocks.at(-1)!.start + blocks.at(-1)!.size > block.start + 1e-9) block = settle([...blocks.pop()!.members, ...block.members]);
    blocks.push(block);
  }
  const out = [...wanted];
  for (const { members, start } of blocks) {
    let at = start;
    for (const i of members) {
      out[i] = at + sizes[i]! / 2;
      at += sizes[i]!;
    }
  }
  return out;
}
